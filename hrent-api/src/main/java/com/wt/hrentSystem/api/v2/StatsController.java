package com.wt.hrentSystem.api.v2;

import com.wt.hrentSystem.common.entity.User;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import javax.annotation.Resource;
import javax.servlet.http.HttpServletRequest;
import java.util.Map;


/**
 * 统计接口（多时间粒度）。
 *
 * 之前的统计只有 sysCommon/getDataCount 一个入口，交易量固定「最近一年按月」，
 * 无法按小时/日/月/年切换查看变化趋势；消息也没有任何趋势与分类视图。
 * 这里统一收敛到 /api/v2/stats/*，前端按粒度切换即可。
 */
@RestController
@RequestMapping("/api/v2/stats")
public class StatsController {

    @Resource
    private StatsService statsService;
    @Resource
    private V2Context v2Context;

    /**
     * 时间趋势：metric=apply/message/repair，granularity=hour/day/month/year，range=24h/7d/30d/12m/5y。
     */
    @GetMapping("/trend")
    public ApiResponse<Map<String, Object>> trend(
            @RequestParam(value = "metric", required = false, defaultValue = "apply") String metric,
            @RequestParam(value = "granularity", required = false, defaultValue = "day") String granularity,
            @RequestParam(value = "range", required = false, defaultValue = "30d") String range,
            HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(statsService.trend(user, granularity, range, metric));
    }

    /**消息分类统计（未读/已读总数与各类型条数） */
    @GetMapping("/message/categories")
    public ApiResponse<Map<String, Object>> messageCategories(HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(statsService.messageCategories(user));
    }

    /**工作台待办计数 */
    @GetMapping("/todos")
    public ApiResponse<Map<String, Object>> todos(HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(statsService.todos(user));
    }

    /**
     * [docs61-2.3] 数据看板 KPI 聚合：房源总数 / 空置率（按生效租约）/ 平均评分 / 成交环比。
     * 前端不再拉 pageSize:1000 全量行自行统计。
     */
    @GetMapping("/dashboard")
    public ApiResponse<Map<String, Object>> dashboard(HttpServletRequest request) {
        User user = v2Context.current(request);
        return ApiResponse.ok(statsService.dashboard(user));
    }

    /** [docs61-2.6] 小区热度榜：按 biz_area 聚合的套数/均价/平均核验分，前 10 */
    @GetMapping("/areas")
    public ApiResponse<Map<String, Object>> areas(HttpServletRequest request) {
        v2Context.current(request);
        return ApiResponse.ok(statsService.areaRanking());
    }
}
