package com.wt.hrentSystem.security;

import com.wt.hrentSystem.common.controller.UserController;
import com.wt.hrentSystem.common.entity.ResponseResult;
import com.wt.hrentSystem.common.entity.User;
import com.wt.hrentSystem.common.service.UserService;
import com.wt.hrentSystem.common.security.ClientIpResolver;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.test.util.ReflectionTestUtils;

import javax.servlet.http.HttpServletRequest;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

/**
 * [SEC-09] 注册合并入口 + IP 限流最小用例。
 */
public class RegisterThrottleTest {

    private UserController controller;
    private UserService userService;
    private StringRedisTemplate redisTemplate;
    private ValueOperations<String, String> valueOps;
    private HttpServletRequest request;

    @BeforeEach
    @SuppressWarnings("unchecked")
    public void setUp() {
        controller = new UserController();
        userService = Mockito.mock(UserService.class);
        redisTemplate = Mockito.mock(StringRedisTemplate.class);
        valueOps = Mockito.mock(ValueOperations.class);
        request = Mockito.mock(HttpServletRequest.class);
        when(redisTemplate.opsForValue()).thenReturn(valueOps);
        when(valueOps.increment(anyString())).thenReturn(1L);

        ReflectionTestUtils.setField(controller, "userService", userService);
        ReflectionTestUtils.setField(controller, "stringRedisTemplate", redisTemplate);
        ReflectionTestUtils.setField(controller, "clientIpResolver", new ClientIpResolver(""));

        when(request.getRemoteAddr()).thenReturn("203.0.113.9");
    }

    private User newUser() {
        User u = new User();
        u.setLoginName("alice");
        u.setPassword("password123");
        return u;
    }

    /** 正常注册（计数 1）成功 */
    @Test
    public void registerAllowedOnce() {
        ResponseResult r = controller.Register(newUser(), request);
        assertEquals("200", r.getCode());
    }

    /** 第 6 次/小时被拒 */
    @Test
    public void registerRateLimited() {
        when(valueOps.increment(anyString())).thenReturn(6L);
        ResponseResult r = controller.Register(newUser(), request);
        assertEquals("500", r.getCode());
    }

    /** 参数缺失直接拒 */
    @Test
    public void registerBlankRejected() {
        ResponseResult r = controller.Register(new User(), request);
        assertEquals("500", r.getCode());
    }

    /** Redis 不可用时降级本地计数仍限流 */
    @Test
    public void registerRateLimitedWhenRedisDown() {
        when(valueOps.increment(anyString())).thenThrow(new RuntimeException("redis down"));
        ResponseResult ok = controller.Register(newUser(), request);
        assertEquals("200", ok.getCode());
        for (int i = 0; i < 5; i++) {
            controller.Register(newUser(), request);
        }
        ResponseResult blocked = controller.Register(newUser(), request);
        assertEquals("500", blocked.getCode(), "本地窗口超过 5 次/小时必须拒绝");
    }
}
