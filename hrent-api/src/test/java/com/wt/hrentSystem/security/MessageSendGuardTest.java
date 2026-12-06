package com.wt.hrentSystem.security;

import com.wt.hrentSystem.common.controller.MessageController;
import com.wt.hrentSystem.common.entity.Message;
import com.wt.hrentSystem.common.entity.ResponseResult;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.service.MessageService;
import com.wt.hrentSystem.common.util.UserUtils;
import com.wt.hrentSystem.hrent.entity.ApplyRent;
import com.wt.hrentSystem.hrent.entity.HouseRenting;
import com.wt.hrentSystem.hrent.entity.HouseResource;
import com.wt.hrentSystem.hrent.service.ApplyRentService;
import com.wt.hrentSystem.hrent.service.ApplyViewService;
import com.wt.hrentSystem.hrent.service.HouseRentingService;
import com.wt.hrentSystem.hrent.service.HouseResourceService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.test.util.ReflectionTestUtils;

import javax.servlet.http.HttpServletRequest;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

/**
 * [SEC-13] 站内信收件人收紧 + 频控：单元级验收（Mockito，不启 Spring/DB）。
 */
public class MessageSendGuardTest {

    private MessageController controller;
    private MessageService messageService;
    private UserUtils userUtils;
    private HouseRentingService houseRentingService;
    private ApplyRentService applyRentService;
    private ApplyViewService applyViewService;
    private HouseResourceService houseResourceService;
    private StringRedisTemplate redisTemplate;
    private ValueOperations<String, String> valueOps;
    private HttpServletRequest request;

    private User userA;
    private User userB;

    @BeforeEach
    @SuppressWarnings("unchecked")
    public void setUp() {
        controller = new MessageController();
        messageService = Mockito.mock(MessageService.class);
        userUtils = Mockito.mock(UserUtils.class);
        houseRentingService = Mockito.mock(HouseRentingService.class);
        applyRentService = Mockito.mock(ApplyRentService.class);
        applyViewService = Mockito.mock(ApplyViewService.class);
        houseResourceService = Mockito.mock(HouseResourceService.class);
        redisTemplate = Mockito.mock(StringRedisTemplate.class);
        valueOps = Mockito.mock(ValueOperations.class);
        request = Mockito.mock(HttpServletRequest.class);

        when(redisTemplate.opsForValue()).thenReturn(valueOps);
        when(valueOps.increment(anyString())).thenReturn(1L);

        ReflectionTestUtils.setField(controller, "messageService", messageService);
        ReflectionTestUtils.setField(controller, "userUtils", userUtils);
        ReflectionTestUtils.setField(controller, "houseRentingService", houseRentingService);
        ReflectionTestUtils.setField(controller, "applyRentService", applyRentService);
        ReflectionTestUtils.setField(controller, "applyViewService", applyViewService);
        ReflectionTestUtils.setField(controller, "houseResourceService", houseResourceService);
        ReflectionTestUtils.setField(controller, "stringRedisTemplate", redisTemplate);

        userA = new User();
        userA.setId("user-a");
        userB = new User();
        userB.setId("user-b");
        when(userUtils.getUser(request)).thenReturn(userA);
        when(userUtils.isAdmin(any())).thenReturn(false);
    }

    private Message msg(String receiverId) {
        Message m = new Message();
        m.setReceiverId(receiverId);
        m.setTitle("t");
        m.setText("hello");
        return m;
    }

    private void stubLandlordRelation() {
        // A 租了 B 的房：HouseRenting(tenant=A, house=h1) + House(h1, createBy=B)
        HouseRenting renting = new HouseRenting();
        renting.setHouseId("h1");
        when(houseRentingService.findList(any(HouseRenting.class)))
                .thenReturn(Collections.singletonList(renting));
        HouseResource house = new HouseResource();
        User owner = new User();
        owner.setId("user-b");
        house.setCreateBy(owner);
        when(houseResourceService.get("h1")).thenReturn(house);
        when(applyRentService.findList(any(ApplyRent.class))).thenReturn(Collections.emptyList());
        when(applyViewService.findList(any())).thenReturn(Collections.emptyList());
    }

    /** A 无法给无业务关系的 C 发消息 → 403 */
    @Test
    public void noRelationRejected() {
        when(houseRentingService.findList(any(HouseRenting.class))).thenReturn(Collections.emptyList());
        when(applyRentService.findList(any(ApplyRent.class))).thenReturn(Collections.emptyList());
        when(applyViewService.findList(any())).thenReturn(Collections.emptyList());
        ResponseResult r = controller.save(msg("user-c"), request);
        assertEquals("403", r.getCode());
    }

    /** A 可以给自己的房东/租客发 */
    @Test
    public void landlordOrTenantAllowed() {
        stubLandlordRelation();
        ResponseResult r = controller.save(msg("user-b"), request);
        assertEquals("200", r.getCode(), "期望成功，实际: " + r.getCode() + " " + r.getMessage());
    }

    /** 非管理员强制 receiverType=0（不能冒充系统通知） */
    @Test
    public void normalUserCannotSendSystemNotice() {
        stubLandlordRelation();
        Message m = msg("user-b");
        m.setReceiverType("1");
        controller.save(m, request);
        assertEquals("0", m.getReceiverType(), "非管理员 receiverType 必须被强制为 0");
    }

    /** 第 21 条/分钟被拒 */
    @Test
    public void rateLimitRejects21st() {
        stubLandlordRelation();
        when(valueOps.increment(anyString())).thenReturn(21L);
        ResponseResult r = controller.save(msg("user-b"), request);
        assertEquals("500", r.getCode(), "第 21 条必须被频控拒绝");
    }

    /** 管理员系统通知不受收件人限制 */
    @Test
    public void adminSystemNoticeAllowed() {
        when(userUtils.isAdmin(any())).thenReturn(true);
        ResponseResult r = controller.save(msg("anyone"), request);
        assertEquals("200", r.getCode(), "管理员任意收件人应成功");
    }

    /** 不能发给自己 */
    @Test
    public void cannotSendToSelf() {
        ResponseResult r = controller.save(msg("user-a"), request);
        assertEquals("500", r.getCode());
    }
}
