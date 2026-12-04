package com.wt.hrentSystem.fund.service;

import com.wt.hrentSystem.api.v2.ApiException;
import com.wt.hrentSystem.api.v2.Req;
import com.wt.hrentSystem.api.v2.Rows;
import com.wt.hrentSystem.api.v2.V2Context;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.fund.dao.FundRepository;
import com.wt.hrentSystem.fund.provider.ESignProvider;
import com.wt.hrentSystem.fund.provider.MockESignProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.annotation.Resource;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * 电子签：本期只做 Mock 任务与站内模拟签署，不接 CA、不产生法律效力。
 * 真实接入时替换 ESignProvider，create/sign/callback 的状态机不变。
 */
@Service
public class ESignService {

    @Resource
    private FundRepository repository;

    @Resource
    private MockESignProvider mockProvider;

    @Resource
    private V2Context v2Context;

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> create(Map<String, Object> body, User user) {
        Req.body(body);
        String leaseId = Req.str(body, "leaseId", true, 64);
        String contractId = Req.str(body, "contractId", false, 128);
        Map<String, Object> lease = repository.lease(leaseId);
        if (lease == null) {
            throw ApiException.notFound("租约不存在");
        }
        if (!v2Context.isAdmin(user) && !user.getId().equals(Rows.str(lease.get("landlordId")))) {
            throw ApiException.forbidden("只有房东或管理员可以发起电子签");
        }
        ESignProvider provider = mockProvider;
        ESignProvider.ESignCreateResult created = provider.create(leaseId, contractId);
        String id = UUID.randomUUID().toString().replace("-", "");
        repository.insertEsign(id, leaseId, contractId, provider.channel(),
                created.getTaskNo(), created.getSignUrl());
        Map<String, Object> out = new LinkedHashMap<>(repository.esignById(id));
        out.put("notice", "模拟电子签，不具备法律效力；真实 CA 接入后替换 Provider");
        return out;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> mockSign(Map<String, Object> body, User user) {
        Req.body(body);
        String taskId = Req.str(body, "taskId", true, 64);
        Map<String, Object> task = repository.esignById(taskId);
        if (task == null) {
            throw ApiException.notFound("电子签任务不存在");
        }
        assertAccess(user, task);
        if ("SIGNED".equals(Rows.str(task.get("status")))) {
            Map<String, Object> out = new LinkedHashMap<>(task);
            out.put("duplicated", true);
            return out;
        }
        String pdf = "/mock/esign/" + Rows.str(task.get("taskNo")) + ".pdf";
        repository.signEsign(taskId, pdf);
        Map<String, Object> out = new LinkedHashMap<>(repository.esignById(taskId));
        out.put("notice", "模拟签署完成，不具备法律效力");
        return out;
    }

    public Map<String, Object> get(String taskId, User user) {
        Map<String, Object> task = repository.esignById(taskId);
        if (task == null) {
            throw ApiException.notFound("电子签任务不存在");
        }
        assertAccess(user, task);
        return task;
    }

    /**真实渠道回调入口：本期未实现验签，明确拒绝，避免伪造签署成功 */
    public Map<String, Object> callback(String provider, String payload, String signature) {
        throw ApiException.unprocessable(provider + "_ESIGN_CALLBACK_NOT_CONFIGURED：真实电子签未接入");
    }

    private void assertAccess(User user, Map<String, Object> task) {
        if (v2Context.isAdmin(user)) {
            return;
        }
        Map<String, Object> lease = repository.lease(Rows.str(task.get("leaseId")));
        if (lease == null) {
            throw ApiException.notFound("租约不存在");
        }
        if (!user.getId().equals(Rows.str(lease.get("tenantId")))
                && !user.getId().equals(Rows.str(lease.get("landlordId")))) {
            throw ApiException.forbidden("无权查看该电子签任务");
        }
    }
}
