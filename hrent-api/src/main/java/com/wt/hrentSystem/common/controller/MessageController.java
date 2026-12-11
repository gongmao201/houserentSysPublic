package com.wt.hrentSystem.common.controller;

import com.wt.hrentSystem.common.config.ResponseCodeCanstants;
import com.wt.hrentSystem.common.entity.Message;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.entity.Page;
import com.wt.hrentSystem.common.entity.ResponseResult;
import com.wt.hrentSystem.common.service.MessageService;
import com.wt.hrentSystem.common.util.UserUtils;
import com.wt.hrentSystem.hrent.entity.ApplyRent;
import com.wt.hrentSystem.hrent.entity.ApplyView;
import com.wt.hrentSystem.hrent.entity.HouseRenting;
import com.wt.hrentSystem.hrent.entity.HouseResource;
import com.wt.hrentSystem.hrent.service.ApplyRentService;
import com.wt.hrentSystem.hrent.service.ApplyViewService;
import com.wt.hrentSystem.hrent.service.HouseRentingService;
import com.wt.hrentSystem.hrent.service.HouseResourceService;
import org.apache.commons.lang.StringUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

@RestController
@RequestMapping(value = "message", method = {RequestMethod.GET, RequestMethod.POST})
public class MessageController {

    private static final Logger log = LoggerFactory.getLogger(MessageController.class);

    /** [SEC-13] 单发送人频控阈值：20 条/分钟 */
    static final int SEND_LIMIT_PER_MINUTE = 20;

    @Resource
    private MessageService messageService;

    @Autowired
    private UserUtils userUtils;

    @Resource
    private HouseRentingService houseRentingService;

    @Resource
    private ApplyRentService applyRentService;

    @Resource
    private ApplyViewService applyViewService;

    @Resource
    private HouseResourceService houseResourceService;

    @Resource
    private StringRedisTemplate stringRedisTemplate;

    /** [SEC-13] Redis 不可用时的本地降级计数（进程内，仅兜底，重启清零） */
    private final ConcurrentHashMap<String, long[]> localSendWindow = new ConcurrentHashMap<>();

    /**
     * 根据id查询单条数据。
     * [SEC-IDOR-3] 原实现按 id 直读，任何登录用户拿到消息 id 就能读别人的站内信正文；
     * findPage 已经用 scopeToCurrentUser 收紧到收件人，这里补齐同口径的单条读取校验。
     */
    @RequestMapping(value = "get", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Message> get(String id, HttpServletRequest request){
        Message message = messageService.get(id);
        if (message == null) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, null, "消息不存在");
        }
        User current = userUtils.getUser(request);
        if (current == null || current.getId() == null) {
            return new ResponseResult("403", null, "登录状态已失效，请重新登录");
        }
        boolean admin = userUtils.isAdmin(current);
        boolean receiver = current.getId().equals(message.getReceiverId());
        //发件人落在 BaseEntity.createBy 上，允许发送方回读自己发出的消息
        boolean sender = message.getCreateBy() != null
                && current.getId().equals(message.getCreateBy().getId());
        if (!admin && !receiver && !sender) {
            return new ResponseResult("403", null, "无权查看他人的消息");
        }
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,message,"成功");
    }

    /**
     *分页查询
     */
    @RequestMapping(value = "findPage", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<Page> findPage(Message message, HttpServletRequest request, HttpServletResponse response){
        // [P1-02] 只允许看自己的站内信：原来 findPage 不带任何收件人条件，等于全站消息公开
        scopeToCurrentUser(message, request);
        Page<Message> page = new Page<>(request, response);
        Page<Message> page1 = messageService.findPage(page, message);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"成功");
    }

    /**
     * 查询所有
     */
    @RequestMapping(value = "findAll", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult<List<Message>> findAll(Message message, HttpServletRequest request){
        scopeToCurrentUser(message, request);
        List<Message> list = messageService.findList(message);
        return new ResponseResult<>(ResponseCodeCanstants.SUCCESS,list,"成功");
    }

    /** [P1-02] 非管理员强制 receiverId=当前登录人 */
    private void scopeToCurrentUser(Message message, HttpServletRequest request) {
        User current = userUtils.getUser(request);
        if (current == null || current.getId() == null || current.getId().isEmpty()) {
            return;
        }
        message.setCurrentUser(current);
        if (!userUtils.isAdmin(current)) {
            message.setReceiverId(current.getId());
        }
    }

    /**
     * 增加或修改 [SEC-13] 站内信收件人收紧 + 发送频控：
     * 非管理员只能发给有业务关联的人（在租/申请双方），且不得冒充系统通知；
     * 管理员可发系统通知与任意收件人（记审计日志）；单发送人 20 条/分钟。
     */
    @RequestMapping(value = "save", method = RequestMethod.POST)
    public ResponseResult save(@RequestBody Message message, HttpServletRequest request){
        User current = userUtils.getUser(request);
        if (current == null || StringUtils.isBlank(current.getId())) {
            return new ResponseResult("600", null, "未登录或登录已过期");
        }
        message.setCurrentUser(current);
        boolean isAdmin = userUtils.isAdmin(current);

        // 更新路径：只允许改自己发出的消息（createBy），防篡改他人消息
        if (StringUtils.isNotBlank(message.getId())) {
            Message db = messageService.get(message.getId());
            if (db == null) {
                return new ResponseResult(ResponseCodeCanstants.FAILED, "消息不存在");
            }
            boolean owner = db.getCreateBy() != null && current.getId().equals(db.getCreateBy().getId());
            if (!isAdmin && !owner) {
                return new ResponseResult("403", null, "无权修改该消息");
            }
        }

        if (!isAdmin) {
            // 普通用户：强制人对人消息，禁用「系统通知」话术通道
            message.setReceiverType("0");
            if (StringUtils.isBlank(message.getReceiverId())) {
                return new ResponseResult(ResponseCodeCanstants.FAILED, "收件人不能为空");
            }
            if (message.getReceiverId().equals(current.getId())) {
                return new ResponseResult(ResponseCodeCanstants.FAILED, "不能发消息给自己");
            }
            if (!hasBusinessRelation(current.getId(), message.getReceiverId())) {
                log.warn("[SEC-13] 拒绝无业务关联的站内信 sender={} receiver={}", current.getId(), message.getReceiverId());
                return new ResponseResult("403", null, "只能给与您有租房或看房往来的用户发消息");
            }
        } else {
            // 管理员：可发系统通知/任意收件人，审计留痕
            log.info("[SEC-13][audit] 管理员发送站内信 sender={} receiverType={} receiverId={} title={}",
                    current.getId(), message.getReceiverType(), message.getReceiverId(), message.getTitle());
        }

        if (!allowSend(current.getId())) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "发送过于频繁，请一分钟后再试");
        }

        messageService.save(message);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * [SEC-13] 业务关联判定：存在 hrent_house_renting（房东/租客）
     * 或 hrent_apply_rent / hrent_apply_view（申请人与房源房东）任一关系即放行。
     */
    private boolean hasBusinessRelation(String senderId, String receiverId) {
        try {
            // 1) 在租关系：任一方是租客、另一方是该房房东（house.create_by）
            if (linkedByRenting(senderId, receiverId) || linkedByRenting(receiverId, senderId)) {
                return true;
            }
            // 2) 申请关系：任一方是申请人、另一方是该房房东（租房申请 + 看房申请）
            if (linkedByApply(senderId, receiverId) || linkedByApply(receiverId, senderId)) {
                return true;
            }
            return false;
        } catch (Exception e) {
            // 关联查询失败按无关联处理（安全方向），不放行
            log.error("[SEC-13] 业务关联查询失败 sender={} receiver={}", senderId, receiverId, e);
            return false;
        }
    }

    private boolean linkedByRenting(String tenantId, String landlordId) {
        if (StringUtils.isBlank(tenantId) || StringUtils.isBlank(landlordId)) {
            return false;
        }
        HouseRenting query = new HouseRenting();
        query.setTenantId(tenantId);
        List<HouseRenting> list = houseRentingService.findList(query);
        if (list == null || list.isEmpty()) {
            return false;
        }
        for (HouseRenting r : list) {
            if (isLandlordOf(r.getHouseId(), landlordId)) {
                return true;
            }
        }
        return false;
    }

    private boolean linkedByApply(String applicantId, String landlordId) {
        if (StringUtils.isBlank(applicantId) || StringUtils.isBlank(landlordId)) {
            return false;
        }
        ApplyRent rentQ = new ApplyRent();
        rentQ.setApplyUserId(applicantId);
        List<ApplyRent> rentList = applyRentService.findList(rentQ);
        if (rentList != null) {
            for (ApplyRent a : rentList) {
                if (isLandlordOf(a.getHouseId(), landlordId)) {
                    return true;
                }
            }
        }
        ApplyView viewQ = new ApplyView();
        viewQ.setApplyUserId(applicantId);
        List<ApplyView> viewList = applyViewService.findList(viewQ);
        if (viewList != null) {
            for (ApplyView v : viewList) {
                if (isLandlordOf(v.getHouseId(), landlordId)) {
                    return true;
                }
            }
        }
        return false;
    }

    private boolean isLandlordOf(String houseId, String userId) {
        if (StringUtils.isBlank(houseId) || StringUtils.isBlank(userId)) {
            return false;
        }
        HouseResource house = houseResourceService.get(houseId);
        return house != null && house.getCreateBy() != null
                && userId.equals(house.getCreateBy().getId());
    }

    /**
     * [SEC-13] 发送频控：20 条/分钟。
     * Redis INCR+EXPIRE；Redis 不可用时降级本地计数并记 WARN。
     */
    private boolean allowSend(String senderId) {
        String key = "hrent:msg:send-limit:" + senderId;
        try {
            Long count = stringRedisTemplate.opsForValue().increment(key);
            if (count != null && count == 1L) {
                stringRedisTemplate.expire(key, 60, TimeUnit.SECONDS);
            }
            return count == null || count <= SEND_LIMIT_PER_MINUTE;
        } catch (Exception e) {
            log.warn("[SEC-13] Redis 频控不可用，降级本地计数 sender={} reason={}", senderId, e.getMessage());
            return allowSendLocal(senderId);
        }
    }

    /** 本地降级：固定 60 秒窗口计数（进程级，仅 Redis 故障时兜底） */
    private boolean allowSendLocal(String senderId) {
        long now = System.currentTimeMillis();
        long[] window = localSendWindow.compute(senderId, (k, v) -> {
            if (v == null || now - v[0] >= 60_000L) {
                return new long[]{now, 1L};
            }
            v[1]++;
            return v;
        });
        return window[1] <= SEND_LIMIT_PER_MINUTE;
    }

    /**
     * 删除 [SEC-01] 仅收件人本人或管理员可删；id 必填
     */
    @RequestMapping(value = "delete", method = RequestMethod.POST)
    public ResponseResult delete(Message message, HttpServletRequest request){
        if (message == null || message.getId() == null || message.getId().isEmpty()) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "id 不能为空");
        }
        User current = userUtils.getUser(request);
        Message db = messageService.get(message.getId());
        if (db == null) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "消息不存在");
        }
        boolean isAdmin = current != null && userUtils.isAdmin(current);
        boolean isReceiver = current != null && current.getId() != null
                && current.getId().equals(db.getReceiverId());
        if (!isAdmin && !isReceiver) {
            return new ResponseResult(ResponseCodeCanstants.FAILED, "无权删除该消息");
        }
        messageService.delete(message);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,"成功");
    }

    /**
     * 获取未读消息（新消息的数量）
     */
    @RequestMapping(value = "getNewCount", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult getNewCount(HttpServletRequest request){
        //创建一个实体类
        Message message = new Message();
        message.setCurrentUser(userUtils.getUser(request));
        Integer newMessageCount = messageService.getNewCount(message);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,newMessageCount,"成功");
    }

    /**
     * 查询个人的信息
     */
    @RequestMapping(value = "findPersonalMessage", method = {RequestMethod.GET, RequestMethod.POST})
    public ResponseResult findPersonalMessage(HttpServletRequest request,@RequestBody Message message,HttpServletResponse response){
        message.setCurrentUser(userUtils.getUser(request));
        Page<Message> page = new Page<>(message.getPageNo(), message.getPageSize());
        Page<Message> page1 = messageService.findPersonalMessagePage(page, message);
        return new ResponseResult(ResponseCodeCanstants.SUCCESS,page1,"成功");
    }
}
