package com.wt.hrentSystem.api.v2;

import com.wt.hrentSystem.api.dao.PicAuditDao;
import org.apache.commons.lang.StringUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import javax.annotation.PostConstruct;
import javax.annotation.PreDestroy;
import javax.annotation.Resource;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * [CMP-02] 图片内容安全审核服务。
 *
 * 设计（fail-open，绝不阻塞上传）：
 *   1) FileService 落盘成功后调用 enqueue：先写 pic_audit(PENDING)，再投递有界队列；
 *      写库或入队失败只记 WARN，不影响上传结果。
 *   2) 单线程 worker 从队列取任务，经本地令牌桶（1800/min、18 万/day，按 90% 上限）
 *      限流后调用微信 mediaCheckAsync，拿到 traceId 回写。
 *   3) 队列满 / 限流 / 微信/网络失败：记录保持 PENDING，由定时补偿（每分钟）重新投递，
 *      retry_count 达到上限后不再自动提交，但依然保持 PENDING（展示侧继续用占位图）。
 *   4) 未配置微信凭证：同样保持 PENDING，只打一次 WARN。
 */
@Service
public class PicAuditService {

    private static final Logger log = LoggerFactory.getLogger(PicAuditService.class);

    /** 有界队列：按 5 条/秒的稳态吞吐，1 万条足够吸收突发 */
    private static final int QUEUE_CAPACITY = 10_000;
    /** 补偿重试上限：超过后不再自动提交，避免无意义调用打满配额 */
    private static final int MAX_RETRY = 5;
    /** 本地令牌桶：1800/min、18 万/day 的 90%，留 10% 余量给人工/补偿 */
    private static final int RATE_PER_MINUTE = 1_620;
    private static final int RATE_PER_DAY = 162_000;

    private static final String PLACEHOLDER = "audit-pending.png";

    @Resource
    private PicAuditDao picAuditDao;

    @Resource
    private WxMediaCheckClient wxMediaCheckClient;

    @Value("${file.visitLocal:}")
    private String visitLocal;

    @Value("${ip:127.0.0.1}")
    private String publicHost;

    @Value("${server.port:8888}")
    private int serverPort;

    @Value("${file.media-scheme:http}")
    private String mediaScheme;

    private final BlockingQueue<String> queue = new LinkedBlockingQueue<>(QUEUE_CAPACITY);
    private final RateLimiter rateLimiter = new RateLimiter();
    private final AtomicBoolean noCredentialWarned = new AtomicBoolean(false);

    private ExecutorService worker;

    @PostConstruct
    public void start() {
        worker = Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "pic-audit-worker");
            t.setDaemon(true);
            return t;
        });
        worker.submit(this::loop);
        log.info("图片内容安全审核 worker 已启动，队列容量=" + QUEUE_CAPACITY);
    }

    @PreDestroy
    public void stop() {
        if (worker != null) {
            worker.shutdownNow();
        }
    }

    /**
     * 上传成功后登记审核任务。任何异常都只记日志，不影响上传主流程。
     */
    public void enqueue(String fileName, String picUrl, Integer scene, String refId) {
        if (StringUtils.isBlank(fileName)) {
            return;
        }
        try {
            PicAudit audit = new PicAudit();
            audit.setId(UUID.randomUUID().toString().replace("-", ""));
            audit.setFileName(fileName);
            audit.setPicUrl(picUrl);
            audit.setScene(scene == null ? 2 : scene);
            audit.setRefId(refId);
            audit.setStatus(PicAudit.STATUS_PENDING);
            audit.setRetryCount(0);
            audit.setCreateDate(new Date());
            audit.setUpdateDate(audit.getCreateDate());
            audit.setDelFlag(0);
            picAuditDao.insert(audit);
        } catch (DuplicateKeyException e) {
            // 同一文件重复登记：幂等，继续投递即可
            log.debug("图片审核记录已存在 fileName=" + fileName);
        } catch (Exception e) {
            log.warn("写图片审核记录失败（fail-open，不影响上传）fileName=" + fileName + " : " + e.getMessage());
        }

        if (!wxMediaCheckClient.configured() && noCredentialWarned.compareAndSet(false, true)) {
            log.warn("未配置 wechat.app-id/app-secret：图片审核任务保持 PENDING（fail-open），配置后由定时补偿自动补交");
        }
        if (!queue.offer(fileName)) {
            log.warn("图片审核队列已满，任务保持 PENDING 等待定时补偿 fileName=" + fileName);
        }
    }

    /**
     * 列表展示用：按文件名批量取审核状态（不存在于 map 的视为历史图片，调用方放行）。
     */
    public Map<String, PicAudit> findMapByFileNames(Collection<String> fileNames) {
        if (fileNames == null || fileNames.isEmpty()) {
            return Collections.emptyMap();
        }
        Set<String> distinct = new LinkedHashSet<>();
        for (String name : fileNames) {
            if (StringUtils.isNotBlank(name)) {
                distinct.add(name);
            }
        }
        if (distinct.isEmpty()) {
            return Collections.emptyMap();
        }
        List<PicAudit> list;
        try {
            list = picAuditDao.findByFileNames(new ArrayList<>(distinct));
        } catch (Exception e) {
            // 审核表异常不能拖垮房源列表：降级为「无审核记录」，历史图照常展示
            log.warn("批量查询图片审核状态失败，本次按无记录放行: " + e.getMessage());
            return Collections.emptyMap();
        }
        Map<String, PicAudit> map = new HashMap<>(list.size() * 2);
        for (PicAudit audit : list) {
            map.put(audit.getFileName(), audit);
        }
        return map;
    }

    /** 管理端只读：按 trace_id 查当前状态与最近 50 条流转日志 */
    public Map<String, Object> queryByTraceId(String traceId) {
        Map<String, Object> map = new HashMap<>(4);
        if (StringUtils.isBlank(traceId)) {
            return map;
        }
        map.put("audit", picAuditDao.findByTraceId(traceId));
        map.put("logs", picAuditDao.findLogsByTraceId(traceId, 50));
        return map;
    }

    /**
     * [CMP-02] 回调统一入口：幂等事件 + 单向状态机 + 失败落 FAILED（供定时重放）。
     *
     * @return APPLIED / DUPLICATE / IGNORED / FAILED
     */
    public String handleCallback(String traceId, String status, String suggest, Integer label,
                                 Integer errcode, String eventId, String payload, String source) {
        if (StringUtils.isBlank(traceId)) {
            return "IGNORED";
        }
        String toStatus = StringUtils.isBlank(status) ? PicAudit.STATUS_REVIEW : status;
        String eid = StringUtils.isBlank(eventId)
                ? digestEvent(traceId, toStatus, suggest, label, errcode)
                : eventId;
        PicAuditEvent event = picAuditDao.findEventByEventId(eid);
        if (event != null && !PicAuditEvent.STATE_FAILED.equals(event.getState())) {
            log.info("图片审核回调重复，忽略 eventId=" + eid + " state=" + event.getState());
            return "DUPLICATE";
        }
        if (event == null) {
            event = new PicAuditEvent();
            event.setId(UUID.randomUUID().toString().replace("-", ""));
            event.setEventId(eid);
            event.setTraceId(traceId);
            event.setToStatus(toStatus);
            event.setSuggest(suggest);
            event.setLabel(label);
            event.setErrcode(errcode);
            event.setPayload(abbreviate(payload, 60000));
            event.setSource(StringUtils.isBlank(source) ? "WECHAT" : source);
            event.setState(PicAuditEvent.STATE_NEW);
            event.setRetryCount(0);
            event.setCreateDate(new Date());
            event.setUpdateDate(event.getCreateDate());
            try {
                picAuditDao.insertEvent(event);
            } catch (DuplicateKeyException e) {
                log.info("图片审核回调并发重复 eventId=" + eid);
                return "DUPLICATE";
            }
        }
        try {
            return applyEvent(event);
        } catch (Exception e) {
            String error = abbreviate(e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage(), 500);
            int retry = (event.getRetryCount() == null ? 0 : event.getRetryCount()) + 1;
            picAuditDao.markEventFailed(eid, error, retry);
            picAuditDao.markCallbackFailed(traceId, error);
            log.warn("图片审核回调处理失败，已置 FAILED 待重试 eventId=" + eid + " : " + error);
            return "FAILED";
        }
    }

    /** 应用单条回调事件；状态只允许向前走，重复/回退记为 IGNORED，不覆盖终态 */
    private String applyEvent(PicAuditEvent event) {
        PicAudit audit = picAuditDao.findByTraceId(event.getTraceId());
        if (audit == null) {
            picAuditDao.markEventIgnored(event.getEventId(), "trace_id 未匹配到 pic_audit");
            writeLog(event, null, event.getToStatus(), "IGNORED", "trace_id 未匹配到 pic_audit");
            log.warn("图片审核回调未匹配到记录 traceId=" + event.getTraceId());
            return "IGNORED";
        }
        String from = StringUtils.isBlank(audit.getStatus()) ? PicAudit.STATUS_PENDING : audit.getStatus();
        String to = event.getToStatus();
        if (StringUtils.isBlank(event.getFileName())) {
            event.setFileName(audit.getFileName());
        }
        if (!canTransit(from, to)) {
            picAuditDao.markEventIgnored(event.getEventId(), "非法状态迁移 " + from + " -> " + to);
            writeLog(event, from, to, "IGNORED", "非法状态迁移 " + from + " -> " + to);
            log.warn("图片审核回调状态迁移被拒 traceId=" + event.getTraceId() + " " + from + " -> " + to);
            return "IGNORED";
        }
        if (to.equals(from)) {
            picAuditDao.markEventApplied(event.getEventId(), to, audit.getFileName());
            writeLog(event, from, to, "DUPLICATE", "状态未变化");
            return "DUPLICATE";
        }
        int updated = picAuditDao.updateResultIfAllowed(event.getTraceId(), allowedFrom(to), to,
                event.getSuggest(), event.getLabel(), event.getErrcode(), event.getEventId());
        if (updated > 0) {
            picAuditDao.markEventApplied(event.getEventId(), to, audit.getFileName());
            String detail = "suggest=" + event.getSuggest() + " label=" + event.getLabel()
                    + " errcode=" + event.getErrcode();
            writeLog(event, from, to, "APPLIED", detail);
            if (PicAudit.STATUS_REJECT.equals(to)) {
                // 管理端通知占位：日志表 + WARN 标记，C 线可据此做红点/消息中心
                writeLog(event, from, to, "ADMIN_NOTIFY", "图片违规已标记，展示层将自动剔除该图");
                log.warn("[CMP-02][ADMIN-NOTIFY] 图片审核命中违规 traceId=" + event.getTraceId()
                        + " file=" + audit.getFileName() + " label=" + event.getLabel());
            }
            return "APPLIED";
        }
        // 并发回调：可能已被另一条事件更新为终态
        PicAudit latest = picAuditDao.findByTraceId(event.getTraceId());
        if (latest != null && to.equals(latest.getStatus())) {
            picAuditDao.markEventApplied(event.getEventId(), to, latest.getFileName());
            writeLog(event, from, to, "DUPLICATE", "并发重复回调");
            return "DUPLICATE";
        }
        picAuditDao.markEventIgnored(event.getEventId(), "状态已被其他回调占用");
        writeLog(event, from, to, "IGNORED", "状态已被其他回调占用");
        return "IGNORED";
    }

    /** 状态机：PENDING/FAILED/ERROR -> PASS|REVIEW|REJECT；REVIEW 只能再升级为 REJECT */
    private boolean canTransit(String from, String to) {
        if (to == null) {
            return false;
        }
        if (to.equals(from)) {
            return true;
        }
        return allowedFrom(to).contains(from);
    }

    private List<String> allowedFrom(String to) {
        if (PicAudit.STATUS_PASS.equals(to) || PicAudit.STATUS_REVIEW.equals(to)) {
            return Arrays.asList(PicAudit.STATUS_PENDING, PicAudit.STATUS_FAILED, PicAudit.STATUS_ERROR);
        }
        if (PicAudit.STATUS_REJECT.equals(to)) {
            return Arrays.asList(PicAudit.STATUS_PENDING, PicAudit.STATUS_FAILED,
                    PicAudit.STATUS_ERROR, PicAudit.STATUS_REVIEW);
        }
        return Collections.emptyList();
    }

    private void writeLog(PicAuditEvent event, String from, String to, String action, String detail) {
        try {
            PicAuditLog row = new PicAuditLog();
            row.setId(UUID.randomUUID().toString().replace("-", ""));
            row.setEventId(event.getEventId());
            row.setTraceId(event.getTraceId());
            row.setFileName(event.getFileName());
            row.setFromStatus(from);
            row.setToStatus(to);
            row.setAction(action);
            row.setDetail(abbreviate(detail, 1000));
            row.setCreateDate(new Date());
            picAuditDao.insertLog(row);
        } catch (Exception e) {
            log.warn("写图片审核日志失败（不影响状态）: " + e.getMessage());
        }
    }

    /** 无外部 event_id 时，用 trace + 结果生成稳定摘要，保证微信重试同一报文只处理一次 */
    private String digestEvent(String traceId, String status, String suggest, Integer label, Integer errcode) {
        String raw = traceId + "|" + status + "|" + suggest + "|" + label + "|" + errcode;
        try {
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(raw.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format("%02x", b & 0xff));
            }
            return "auto-" + sb;
        } catch (Exception e) {
            return "auto-" + UUID.randomUUID().toString().replace("-", "");
        }
    }

    private String abbreviate(String value, int max) {
        if (value == null) {
            return null;
        }
        return value.length() <= max ? value : value.substring(0, max);
    }

    /** 每分钟重放处理失败的回调事件（最多 MAX_RETRY 次），队列满/DB 抖动均可自愈 */
    @Scheduled(fixedDelay = 60_000L, initialDelay = 90_000L)
    public void retryFailedCallbacks() {
        List<PicAuditEvent> events;
        try {
            events = picAuditDao.findRetryEvents(20, MAX_RETRY);
        } catch (Exception e) {
            log.warn("图片审核回调补偿扫描失败: " + e.getMessage());
            return;
        }
        for (PicAuditEvent event : events) {
            try {
                applyEvent(event);
            } catch (Exception e) {
                String error = abbreviate(e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage(), 500);
                int retry = (event.getRetryCount() == null ? 0 : event.getRetryCount()) + 1;
                picAuditDao.markEventFailed(event.getEventId(), error, retry);
                picAuditDao.markCallbackFailed(event.getTraceId(), error);
                log.warn("图片审核回调重放失败 eventId=" + event.getEventId() + " retry=" + retry);
            }
        }
        if (!events.isEmpty()) {
            log.info("图片审核回调补偿扫描：待重放 " + events.size() + " 条");
        }
    }

    /** 每分钟补偿：队列满/限流/网络失败而滞留在 PENDING 的任务重新投递 */
    @Scheduled(fixedDelay = 60_000L, initialDelay = 60_000L)
    public void retryPending() {
        if (!wxMediaCheckClient.configured()) {
            return;
        }
        try {
            List<PicAudit> candidates = picAuditDao.findRetryCandidates(50, MAX_RETRY);
            for (PicAudit audit : candidates) {
                if (!queue.offer(audit.getFileName())) {
                    break;
                }
            }
            if (!candidates.isEmpty()) {
                log.info("图片审核补偿扫描：待重投 " + candidates.size() + " 条");
            }
        } catch (Exception e) {
            log.warn("图片审核补偿扫描失败: " + e.getMessage());
        }
    }

    private void loop() {
        while (!Thread.currentThread().isInterrupted()) {
            try {
                String fileName = queue.take();
                submitOne(fileName);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            } catch (Throwable t) {
                // worker 不能死：单条异常只影响本条
                log.warn("图片审核 worker 处理异常: " + t.getMessage());
            }
        }
    }

    private void submitOne(String fileName) {
        PicAudit audit = picAuditDao.findByFileName(fileName);
        if (audit == null || !PicAudit.STATUS_PENDING.equals(audit.getStatus())
                || StringUtils.isNotBlank(audit.getTraceId())) {
            return;
        }
        if (!wxMediaCheckClient.configured()) {
            return;
        }
        if (!rateLimiter.tryAcquire()) {
            log.info("图片审核触发本地限流，保持 PENDING 等待补偿 fileName=" + fileName);
            return;
        }
        String mediaUrl = buildMediaUrl(fileName);
        WxMediaCheckClient.SubmitResult result = wxMediaCheckClient.submit(mediaUrl, audit.getScene());
        if (result.isOk()) {
            picAuditDao.updateSubmit(fileName, result.traceId);
            log.debug("图片审核已提交 fileName=" + fileName + " traceId=" + result.traceId);
        } else {
            int retry = (audit.getRetryCount() == null ? 0 : audit.getRetryCount()) + 1;
            picAuditDao.markRetry(fileName, retry, result.errcode);
            log.warn("图片审核提交失败（第 " + retry + " 次）fileName=" + fileName
                    + " errcode=" + result.errcode + " errmsg=" + result.errmsg);
        }
    }

    /**
     * 拼微信可访问的公网图片地址：
     *   优先 file.visitLocal（如 cdn.example.com/hrent/images），否则 ip:port/hrent/images。
     *   注意：微信要求该地址能从公网访问；本机 127.0.0.1 只适合联调占位。
     */
    private String buildMediaUrl(String fileName) {
        String base = StringUtils.trimToEmpty(visitLocal);
        if (StringUtils.isBlank(base)) {
            base = publicHost + ":" + serverPort + "/hrent/images";
        }
        base = StringUtils.removeEnd(base, "/");
        if (base.startsWith("http://") || base.startsWith("https://")) {
            return base + "/" + fileName;
        }
        return mediaScheme + "://" + base + "/" + fileName;
    }

    /** 从任意图片 URL 中取落盘文件名（去 query、取最后一段） */
    public static String fileNameOf(String url) {
        if (StringUtils.isBlank(url)) {
            return null;
        }
        String value = url.trim();
        int query = value.indexOf('?');
        if (query >= 0) {
            value = value.substring(0, query);
        }
        int slash = value.lastIndexOf('/');
        if (slash >= 0) {
            value = value.substring(slash + 1);
        }
        return value;
    }

    public static String placeholderName() {
        return PLACEHOLDER;
    }

    /** 极简本地令牌桶：分钟 + 自然日双窗口，90% 上限已在常量里体现 */
    private static final class RateLimiter {
        private long minuteStart = System.currentTimeMillis();
        private int minuteCount;
        private LocalDate day = LocalDate.now();
        private int dayCount;

        synchronized boolean tryAcquire() {
            long now = System.currentTimeMillis();
            if (now - minuteStart >= TimeUnit.MINUTES.toMillis(1)) {
                minuteStart = now;
                minuteCount = 0;
            }
            LocalDate today = LocalDate.now();
            if (!today.equals(day)) {
                day = today;
                dayCount = 0;
            }
            if (minuteCount >= RATE_PER_MINUTE || dayCount >= RATE_PER_DAY) {
                return false;
            }
            minuteCount++;
            dayCount++;
            return true;
        }
    }
}
