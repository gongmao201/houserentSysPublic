package com.wt.hrentSystem.api.v2;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 房源热度榜（课程创新点）。
 *
 * GET /api/v2/house/hot?limit=10
 * 返回 { weights, list }，list 按 rank 升序，热度口径与 SQL 注释保持一致。
 * 走 v2 鉴权：未登录返回 600，不做匿名榜单，避免房源经营数据被直接抓取。
 */
@RestController
@RequestMapping("/api/v2/house")
public class HotHouseController {

    @Resource
    private HotHouseService hotHouseService;

    @Resource
    private V2Context v2Context;

    @GetMapping("/hot")
    public ApiResponse<Map<String, Object>> hot(
            @RequestParam(value = "limit", required = false, defaultValue = "10") int limit,
            HttpServletRequest request) {
        v2Context.current(request);

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("weights", "收藏×3 + 看房申请×2 + 租房申请×5");
        data.put("list", hotHouseService.top(limit));
        return ApiResponse.ok(data);
    }
}
