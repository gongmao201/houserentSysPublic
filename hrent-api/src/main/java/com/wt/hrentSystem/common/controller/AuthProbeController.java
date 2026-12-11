package com.wt.hrentSystem.common.controller;

import com.wt.hrentSystem.api.v2.TraceIds;
import com.wt.hrentSystem.common.security.AdminApi;
import com.wt.hrentSystem.common.security.PublicApi;
import com.wt.hrentSystem.common.security.UserApi;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * [SEC-13] 授权模型探针：验证 fail-closed 拦截器的四种判定，全部无业务逻辑。
 *
 * 验收口径（docs/61 §2.2）：
 *   /probe/public      → 匿名 200
 *   /probe/user        → 匿名 600；任意登录 200
 *   /probe/admin       → 租客 403；admin 200
 *   /probe/unannotated → 无注解且不在兼容名单 → admin 也 403（默认拒绝的证据）
 */
@RestController
@RequestMapping(value = "probe", method = {RequestMethod.GET, RequestMethod.POST})
public class AuthProbeController {

    @PublicApi
    @RequestMapping("public")
    public Map<String, Object> probePublic() {
        return ok("public");
    }

    @UserApi
    @RequestMapping("user")
    public Map<String, Object> probeUser() {
        return ok("user");
    }

    @AdminApi
    @RequestMapping("admin")
    public Map<String, Object> probeAdmin() {
        return ok("admin");
    }

    /** 故意不加任何注解：必须被 fail-closed 拦下（403），这是验收锚点 */
    @RequestMapping("unannotated")
    public Map<String, Object> probeUnannotated() {
        return ok("unannotated");
    }

    private Map<String, Object> ok(String level) {
        Map<String, Object> m = new LinkedHashMap<>();
        // [docs61-2.5 N8] 探针响应与全局契约同口径：数字 code + traceId
        m.put("code", 200);
        m.put("traceId", TraceIds.get());
        m.put("level", level);
        return m;
    }
}
