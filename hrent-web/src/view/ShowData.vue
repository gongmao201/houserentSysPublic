<template>
  <div class="showData">
    <PageHeader
      eyebrow="数据与系统"
      title="数据洞察"
      sub="房源、成交、报修与消息的趋势总览；趋势图可按小时 / 日 / 月 / 年切换"
    >
      <template v-slot:actions>
        <span class="updated-at">数据更新时间：{{ lastUpdated || '—' }}</span>
        <el-button size="small" icon="el-icon-refresh" :loading="loading" @click="reloadAll">刷新</el-button>
      </template>
    </PageHeader>

    <!-- KPI 行 -->
    <el-row :gutter="16" class="kpi-row">
      <el-col :span="6">
        <StatCard
          label="房源总数"
          :value="kpi.houseTotal"
          icon="el-icon-house"
          tone="brand"
          hint="已审核在售房源，服务端聚合"
        />
      </el-col>
      <el-col :span="6">
        <StatCard
          label="当前空置率"
          :value="kpi.vacancy"
          icon="el-icon-data-analysis"
          tone="info"
          hint="无生效租约 / 已审核房源（按租约反查）"
        />
      </el-col>
      <el-col :span="6">
        <StatCard
          :label="periodApplyLabel"
          :value="kpi.periodApply"
          icon="el-icon-s-data"
          tone="brand"
          :hint="applyMomText"
        />
      </el-col>
      <el-col :span="6">
        <StatCard
          label="平均服务评分"
          :value="kpi.avgScore"
          icon="el-icon-star-on"
          tone="warning"
          hint="全部租客评价的平均分"
        />
      </el-col>
    </el-row>

    <!-- AI 洞察：直接嵌在看板里，不再单独开一个演示页 -->
    <div class="section-head">
      <div>
        <h2 class="section-head__title">AI 经营洞察</h2>
        <p class="section-head__sub">只读取聚合数字，不涉及租客明细</p>
      </div>
    </div>
    <div class="insight-card surface">
      <div class="insight-head">
        <span class="insight-title">用一句话看懂当前经营状况</span>
        <el-tag size="mini" type="warning">AI 建议 · 不自动执行</el-tag>
      </div>
      <div class="insight-body">
        <el-button
          size="small"
          type="primary"
          icon="el-icon-magic-stick"
          :loading="insightLoading"
          @click="runInsight"
        >生成洞察</el-button>
        <span v-if="insightErr" class="insight-error">{{ insightErr }} <el-button type="text" size="mini" @click="runInsight">重试</el-button></span>
        <span v-else-if="!insightResult" class="insight-muted">点一次生成，结果不会自动执行</span>
      </div>
      <div v-if="insightResult" class="insight-result">
        <div class="insight-cols">
          <div>
            <div class="col-title">洞察</div>
            <div v-for="(x, i) in (insightResult.insights || [])" :key="'i' + i" class="insight-item">
              <span class="index">{{ i + 1 }}</span>{{ x }}
            </div>
          </div>
          <div>
            <div class="col-title">建议动作</div>
            <div v-for="(x, i) in (insightResult.actions || [])" :key="'a' + i" class="insight-item action">
              <span class="index">{{ i + 1 }}</span>{{ x }}
            </div>
          </div>
        </div>
        <div class="notice">{{ insightResult.notice }}</div>
      </div>
    </div>

    <!-- 趋势：多粒度。同一份数据只画一张图（原来柱状 + 折线两张重复），改成整行一张宽图 -->
    <div class="section-head">
      <div>
        <h2 class="section-head__title">趋势分析</h2>
        <p class="section-head__sub">{{ metricLabel() }}按当前粒度汇总</p>
      </div>
      <div class="section-head__actions">
        <el-radio-group v-model="granularity" size="mini" class="granularity-switch">
          <el-radio-button v-for="g in granularities" :key="g.value" :label="g.value">{{ g.label }}</el-radio-button>
        </el-radio-group>
        <el-select v-model="metric" size="mini" class="metric-select">
          <el-option v-for="m in metrics" :key="m.value" :label="m.label" :value="m.value"></el-option>
        </el-select>
      </div>
    </div>
    <el-row :gutter="20" class="chart-row">
      <el-col :span="24">
        <ChartCard
          :title="metricLabel() + '趋势'"
          sub="纵轴为数量，柱高即该时间段内的合计"
          :height="300"
          :loading="trendLoading"
          :error="trendErr"
          :empty="!trendLoading && !trendErr && !trendLabels.length"
          empty-text="暂无趋势数据"
          :rows="4"
          compact
          @retry="loadTrend"
        >
          <div id="trendColumn" class="chart-fill"></div>
        </ChartCard>
      </el-col>
    </el-row>

    <div class="section-head">
      <div>
        <h2 class="section-head__title">房源基本信息</h2>
        <p class="section-head__sub">地址 / 价格 / 面积三个维度的房源数量分布</p>
      </div>
    </div>
    <el-row :gutter="20" class="chart-row">
      <el-col :span="8">
        <ChartCard
          title="房源地址占比"
          sub="按行政区统计房源套数"
          :height="260"
          :loading="loading"
          :error="loadErr"
          :empty="empty"
          empty-text="暂无统计数据"
          :rows="4"
          compact
          @retry="getDataCount"
        >
          <div id="houseAddress" class="chart-fill"></div>
        </ChartCard>
      </el-col>
      <el-col :span="8">
        <ChartCard
          title="房源价格占比"
          sub="按月租区间统计（元/月）"
          :height="260"
          :loading="loading"
          :error="loadErr"
          :empty="empty"
          empty-text="暂无统计数据"
          :rows="4"
          compact
          @retry="getDataCount"
        >
          <div id="housePrice" class="chart-fill"></div>
        </ChartCard>
      </el-col>
      <el-col :span="8">
        <ChartCard
          title="房源面积占比"
          sub="按面积区间统计（㎡）"
          :height="260"
          :loading="loading"
          :error="loadErr"
          :empty="empty"
          empty-text="暂无统计数据"
          :rows="4"
          compact
          @retry="getDataCount"
        >
          <div id="houseSize" class="chart-fill"></div>
        </ChartCard>
      </el-col>
    </el-row>

    <div class="section-head">
      <div>
        <h2 class="section-head__title">小区热度榜</h2>
        <p class="section-head__sub">按在售套数排序，含均价与平均核验分</p>
      </div>
    </div>
    <el-row :gutter="20" class="chart-row">
      <el-col :span="12">
        <ChartCard
          title="在售套数 Top 10"
          sub="横条越长表示在售套数越多"
          :height="320"
          :loading="areaLoading"
          :error="areaErr"
          :empty="!areaLoading && !areaErr && !areaList.length"
          empty-text="暂无小区维度数据"
          :rows="4"
          compact
          @retry="loadAreas"
        >
          <div id="areaBar" class="chart-fill"></div>
        </ChartCard>
      </el-col>
      <el-col :span="12">
        <ChartCard
          title="小区明细"
          sub="与左图同一批数据，补充均价与核验分"
          height="auto"
          table
          :loading="areaLoading"
          :error="areaErr"
          :empty="!areaLoading && !areaErr && !areaList.length"
          empty-text="暂无小区维度数据"
          :rows="4"
          compact
          @retry="loadAreas"
        >
          <table class="area-table">
            <thead><tr><th>排名</th><th>小区</th><th>区位</th><th class="num">套数</th><th class="num">均价(元/月)</th><th class="num">平均核验分</th></tr></thead>
            <tbody>
              <tr v-for="a in areaList" :key="a.bizArea">
                <td class="num">{{ a.rank }}</td>
                <td>{{ a.bizArea }}</td>
                <td>{{ a.region || '—' }}</td>
                <td class="num tabular-nums">{{ a.houseCount }}</td>
                <td class="num tabular-nums">{{ a.avgRent }}</td>
                <td class="num tabular-nums">{{ a.avgAudit == null ? '—' : Number(a.avgAudit).toFixed(2) }}</td>
              </tr>
            </tbody>
          </table>
        </ChartCard>
      </el-col>
    </el-row>

    <div class="section-head">
      <div>
        <h2 class="section-head__title">报修工单转化</h2>
        <p class="section-head__sub">5 个流转状态（不含已取消）；右侧列出每一阶段相对上一阶段的留存</p>
      </div>
    </div>
    <el-row :gutter="20" class="chart-row">
      <el-col :span="12">
        <ChartCard
          title="报修工单转化漏斗"
          sub="按流程顺序排列，不按数量重排"
          :height="300"
          :loading="funnelLoading"
          :error="funnelErr"
          :empty="!funnelLoading && !funnelErr && funnelEmpty"
          empty-text="暂无报修工单"
          :rows="4"
          compact
          @retry="loadFunnel"
        >
          <div id="repairFunnel" class="chart-fill"></div>
        </ChartCard>
      </el-col>
      <el-col :span="12">
        <ChartCard
          title="各阶段转化率"
          sub="相对上一阶段的留存比例"
          height="auto"
          table
          :loading="funnelLoading"
          :error="funnelErr"
          :empty="!funnelLoading && !funnelErr && funnelEmpty"
          empty-text="暂无报修工单"
          :rows="4"
          compact
          @retry="loadFunnel"
        >
          <table class="rate-table">
            <thead><tr><th>阶段</th><th class="num">工单数</th><th class="num">相对上一阶段</th></tr></thead>
            <tbody>
              <tr v-for="r in funnelRows" :key="r.status">
                <td>{{ r.label }}</td>
                <td class="num tabular-nums">{{ r.value }}</td>
                <td class="num tabular-nums">{{ r.isFirst ? '起点' : r.rateText }}</td>
              </tr>
            </tbody>
          </table>
        </ChartCard>
      </el-col>
    </el-row>
  </div>
</template>

<script>
import { v2 } from "../network/v2";
import { REPAIR_STATUSES } from "../constants/enums";
import { GRANULARITIES, METRICS, defaultRange, formatBucketLabel } from "../utils/stats";
import { renderChart, resizeCharts, disposeCharts } from "../utils/chart";
import ChartCard from "../components/common/ChartCard";
import PageHeader from "../components/common/PageHeader";
import StatCard from "../components/common/StatCard";

/**漏斗只取 5 个流转状态（不含已取消） */
const FUNNEL_STATUSES = ["CREATED", "ACCEPTED", "ON_SITE", "COMPLETED", "ACCEPTED_BY_TENANT"];

/**
 * 数据洞察页。
 *
 * 变化点：
 *   1. 原来的交易量图固定「最近一年按月」，现在改成按 小时/日/月/年 切换（后端 /api/v2/stats/trend）；
 *   2. 指标可在 成交申请 / 消息 / 报修工单 之间切换；
 *   3. AI 洞察从独立演示页搬到这里，作为看板的一张卡片。
 *
 * [docs65-2.0.0] 视觉与图表体系：
 *   - KPI 卡换成 StatCard；分组标题换成全局 .section-head；每张图换成 ChartCard（HTML 卡头）；
 *   - 同一份趋势数据原来画了柱状 + 折线两张图，删掉折线，改成整行一张宽图（7 图 → 6 图）；
 *   - 漏斗旁补一张「各阶段转化率」表（数字比图形更适合读比例）；
 *   - 图表 option 不再写 title / smooth / 硬编码色，颜色与字号全部来自 chartTheme（tokens）。
 */
export default {
  name: "ShowData",
  components: { ChartCard, PageHeader, StatCard },
  data() {
    return {
      loading: false,
      loadErr: null,
      empty: false,
      lastUpdated: "",
      charts: {},
      dataCount: {
        areaResultList: [],
        priceResultList: [],
        addResultList: [],
        houseRentMonthList: [],
        houseRentMonthCountList: []
      },
      kpi: {
        houseTotal: "—",
        vacancy: "—",
        periodApply: "—",
        avgScore: "—"
      },
      dashboard: null,
      funnelLoading: false,
      funnelErr: null,
      funnelCounts: [],
      areaLoading: false,
      areaErr: null,
      areaList: [],
      granularity: "day",
      granularities: GRANULARITIES,
      metric: "apply",
      metrics: METRICS,
      trendLoading: false,
      trendErr: null,
      trendLabels: [],
      trendValues: [],
      insightLoading: false,
      insightErr: "",
      insightResult: null
    };
  },
  computed: {
    funnelEmpty() {
      return this.funnelCounts.every(function (item) { return !item.value; });
    },
    /**漏斗各阶段 + 相对上一阶段的留存率（数字表比图形好读比例） */
    funnelRows() {
      const labels = {};
      REPAIR_STATUSES.forEach(function (item) { labels[item.value] = item.label; });
      const rows = [];
      let prev = null;
      this.funnelCounts.forEach(function (item) {
        const value = Number(item.value) || 0;
        let rateText = "—";
        if (prev !== null) {
          rateText = prev > 0 ? (value / prev * 100).toFixed(1) + "%" : "—";
        }
        rows.push({
          status: item.status,
          label: labels[item.status] || item.status,
          value: value,
          rateText: rateText,
          isFirst: prev === null
        });
        prev = value;
      });
      return rows;
    },
    periodApplyLabel() {
      if (this.granularity === "hour") { return "近 24 小时成交"; }
      if (this.granularity === "day") { return "近 30 天成交"; }
      if (this.granularity === "month") { return "近 12 个月成交"; }
      return "近 5 年成交";
    },
    /**成交卡脚注：优先展示本月环比，其余指标仍按粒度合计 */
    applyMomText() {
      if (this.metric !== "apply") { return "按当前统计粒度合计"; }
      const d = this.dashboard;
      if (!d || d.applyMom === null || d.applyMom === undefined) { return "本月较上月 —"; }
      const v = Number(d.applyMom);
      const sign = v > 0 ? "+" : "";
      return "本月较上月 " + sign + v + "%（" + d.applyThisMonth + " vs " + d.applyLastMonth + "）";
    },
    isAdmin() {
      return this.$store && this.$store.getters.role === 2;
    }
  },
  methods: {
    reloadAll() {
      this.getDataCount();
      this.loadDashboard();
      this.loadFunnel();
      this.loadAreas();
      this.loadTrend();
    },
    nowText() {
      const d = new Date();
      const pad = function (n) { return n < 10 ? "0" + n : "" + n; };
      return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
    },
    getDataCount() {
      this.loading = true;
      this.loadErr = null;
      return this.$network
        .getDataCount()
        .then(res => {
          const body = (res && res.data) || {};
          if (body.code != "200" || !body.data) {
            throw new Error(body.message || "统计数据获取失败");
          }
          const data = body.data || {};
          // 后端某些统计项在无数据时不给键，这里统一兜底成空数组，避免 echarts 报错
          this.dataCount = {
            areaResultList: data.areaResultList || [],
            priceResultList: data.priceResultList || [],
            addResultList: data.addResultList || [],
            houseRentMonthList: data.houseRentMonthList || [],
            houseRentMonthCountList: data.houseRentMonthCountList || []
          };
          this.empty =
            this.dataCount.addResultList.length === 0 &&
            this.dataCount.priceResultList.length === 0 &&
            this.dataCount.areaResultList.length === 0;
          this.lastUpdated = this.nowText();
        })
        .catch(err => {
          console.error("[showData] 统计数据获取失败", err);
          this.empty = true;
          this.loadErr = err || new Error("统计数据获取失败");
        })
        .then(() => {
          // 先撤骨架屏，再等 DOM 建好后才渲染：
          // ChartCard 内部的 ListState 用 v-if 显示骨架、slot 在 v-else，loading 期间图表容器并不存在，
          // 此时 renderChart 会 getElementById 拿到 null 直接 return（3 张图全空白）。
          this.loading = false;
          if (!this.loadErr && !this.empty) {
            this.$nextTick(this.renderCharts);
          }
        });
    },
    /**
     * [docs61-2.3] KPI 走服务端聚合（/api/v2/stats/dashboard）。
     * 空置率口径：分母 = 已审核房源（state 1/2），分子 = 其中无「生效租约」的房源；
     * 生效 = hrent_house_renting.status=0 且未过期，不再按 house.state 静态判定，
     * 也不再用 pageSize:1000 拉全量行回前端统计。
     */
    loadDashboard() {
      v2.statsDashboard()
        .then(res => {
          const d = res || {};
          this.dashboard = d;
          this.kpi.houseTotal = d.houseTotal === null || d.houseTotal === undefined ? "—" : d.houseTotal;
          this.kpi.vacancy = d.vacancyRate === null || d.vacancyRate === undefined ? "—" : d.vacancyRate + "%";
          this.kpi.avgScore = d.avgScore === null || d.avgScore === undefined ? "—" : Number(d.avgScore).toFixed(1);
        })
        .catch(err => {
          console.error("[showData] 看板 KPI 获取失败", err);
          this.dashboard = null;
          this.kpi.houseTotal = "—";
          this.kpi.vacancy = "—";
          this.kpi.avgScore = "—";
        });
    },
    /**报修漏斗：5 个状态各发一个 count 请求（pageSize=1），并行拉取 */
    loadFunnel() {
      this.funnelLoading = true;
      this.funnelErr = null;
      const self = this;
      let failed = 0;
      Promise.all(FUNNEL_STATUSES.map(function (status) {
        return v2.myRepairs({ status: status, pageNo: 1, pageSize: 1 })
          .then(function (res) { return { status: status, value: Number(res.count) || 0 }; })
          .catch(function (err) {
            // 单状态失败只记数，全部失败才算整体失败：不能再静默当成 0 以免显示成「暂无工单」
            failed++;
            console.error("[showData] 报修计数失败：" + status, err);
            return { status: status, value: 0 };
          });
      })).then(function (list) {
        self.funnelLoading = false;
        if (failed === list.length) {
          self.funnelCounts = [];
          self.funnelErr = new Error("报修统计获取失败");
          return;
        }
        self.funnelCounts = list;
        self.$nextTick(self.renderFunnel);
      }).catch(function (err) {
        self.funnelLoading = false;
        self.funnelErr = err || new Error("报修统计获取失败");
      });
    },
    /** [docs61-2.6] 小区热度榜：服务端 GROUP BY biz_area 聚合，前端只展示 */
    loadAreas() {
      this.areaLoading = true;
      this.areaErr = null;
      const self = this;
      v2.statsAreas()
        .then(function (res) {
          self.areaList = (res && res.list) || [];
        })
        .catch(function (err) {
          self.areaErr = err;
          self.areaList = [];
        })
        .then(function () {
          self.areaLoading = false;
          if (!self.areaErr && self.areaList.length) {
            self.$nextTick(self.renderArea);
          }
        });
    },
    renderArea() {
      const rows = this.areaList.slice(0, 10);
      renderChart("areaBar", {
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          formatter: function (params) {
            const p = params && params[0];
            if (!p) { return ""; }
            const hit = rows.filter(function (r) { return r.bizArea === p.name; })[0] || {};
            return p.name + "：" + p.value + " 套<br/>均价 " + hit.avgRent + " 元/月<br/>平均核验分 " + (hit.avgAudit == null ? "—" : hit.avgAudit);
          }
        },
        grid: { left: 8, right: 32, top: 8, bottom: 8, containLabel: true },
        xAxis: { type: "value", minInterval: 1 },
        yAxis: {
          type: "category",
          inverse: true,
          data: rows.map(function (r) { return r.bizArea; })
        },
        series: [{
          name: "套数",
          type: "bar",
          // 横向条形：圆角在右侧（主题默认给的是竖向柱的顶部圆角）
          itemStyle: { borderRadius: [0, 6, 6, 0] },
          label: { show: true, position: "right" },
          data: rows.map(function (r) { return r.houseCount; })
        }]
      }, this.charts, "areaBar");
    },
    /**多粒度趋势 */
    loadTrend() {
      this.trendLoading = true;
      this.trendErr = null;
      const self = this;
      v2.statsTrend({
        metric: this.metric,
        granularity: this.granularity,
        range: defaultRange(this.granularity)
      })
        .then(function (res) {
          self.trendLabels = (res && res.labels) || [];
          self.trendValues = (res && res.values) || [];
          self.kpi.periodApply = self.trendValues.length
            ? self.trendValues.reduce(function (a, b) { return a + b; }, 0)
            : "—";
        })
        .catch(function (err) {
          self.trendErr = err;
          self.kpi.periodApply = "—";
        })
        .then(function () {
          // [FIX-trend-blank] 必须与 getDataCount / loadFunnel 同序：先撤骨架屏，
          // 等 DOM 建好后再渲染。原先 $nextTick(renderTrend) 注册在 trendLoading=false 之前，
          // 回调执行时 ListState 仍走 v-if 骨架分支，slot 里的 #trendColumn 不存在，
          // renderChart 取到 null 直接 return，且再无第二次渲染机会 → 趋势图永久空白。
          self.trendLoading = false;
          if (!self.trendErr && self.trendLabels.length) {
            self.$nextTick(self.renderTrend);
          }
        });
    },
    /**AI 经营洞察（仅管理员） */
    runInsight() {
      if (!this.isAdmin) {
        this.$message.warning("经营洞察仅管理员可用");
        return;
      }
      this.insightLoading = true;
      this.insightErr = "";
      const self = this;
      v2.dashboardInsight({})
        .then(function (res) { self.insightResult = res; })
        .catch(function (err) {
          self.insightErr = (err && err.message) || "洞察生成失败";
        })
        .then(function () { self.insightLoading = false; });
    },
    renderCharts() {
      this.renderCategory("houseAddress", this.dataCount.addResultList);
      this.renderCategory("housePrice", this.dataCount.priceResultList);
      this.renderCategory("houseSize", this.dataCount.areaResultList);
    },
    /**占比类数据：保留「名称 + 数量 + 占比」信息，图形用柱状图（饼图未按需注册） */
    renderCategory(id, list) {
      const rows = list || [];
      const total = rows.reduce(function (sum, item) { return sum + (Number(item.value) || 0); }, 0);
      renderChart(id, {
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          formatter: function (params) {
            const p = params && params[0];
            if (!p) { return ""; }
            const pct = total ? (Number(p.value) / total * 100).toFixed(1) : "0.0";
            return p.name + "：" + p.value + "（" + pct + "%）";
          }
        },
        grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
        xAxis: {
          type: "category",
          data: rows.map(function (item) { return item.name; }),
          // [FIX-1024-axis] 原先 interval:0 强制全显，1024 三列布局下 31-50/51-70/… 会压字，
          // 交给 ECharts 按容器宽度自动抽样，仅在类目多时补一次倾斜
          axisLabel: { interval: "auto", rotate: rows.length > 6 ? 30 : 0, hideOverlap: true }
        },
        yAxis: { type: "value", minInterval: 1 },
        series: [{
          name: "房源数",
          type: "bar",
          data: rows.map(function (item) { return item.value; })
        }]
      }, this.charts, id);
    },
    metricLabel() {
      const hit = this.metrics.filter(function (m) { return m.value === this.metric; }.bind(this))[0];
      return hit ? hit.label : "数量";
    },
    renderTrend() {
      const self = this;
      const axisData = this.trendLabels.map(function (x) { return formatBucketLabel(x, self.granularity); });
      const name = this.metricLabel() + "趋势";
      renderChart("trendColumn", {
        tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
        grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
        xAxis: {
          type: "category",
          data: axisData,
          axisLabel: { rotate: this.granularity === "hour" ? 0 : 30, hideOverlap: true }
        },
        yAxis: { type: "value", minInterval: 1 },
        series: [{
          name: name,
          type: "bar",
          data: this.trendValues
        }]
      }, this.charts, "trendColumn");
    },
    renderFunnel() {
      if (this.funnelEmpty) { return; }
      const labels = {};
      REPAIR_STATUSES.forEach(function (item) { labels[item.value] = item.label; });
      renderChart("repairFunnel", {
        tooltip: { trigger: "item", formatter: "{b}：{c}" },
        legend: { bottom: 0, left: "center" },
        series: [{
          name: "报修工单",
          type: "funnel",
          // sort:none = 按流程顺序排列。原来用 descending（按数量重排），
          // 会把「已受理」排到「已上门」前面，漏斗读起来就不是流程了。
          sort: "none",
          left: "8%",
          top: 8,
          bottom: 32,
          width: "60%",
          label: { show: true, formatter: "{b} {c}" },
          data: this.funnelCounts.map(function (item) {
            return { name: labels[item.status] || item.status, value: item.value };
          })
        }]
      }, this.charts, "repairFunnel");
    },
    onResize() {
      resizeCharts(this.charts);
    }
  },
  watch: {
    granularity: function () {
      this.loadTrend();
    },
    metric: function () {
      this.loadTrend();
    }
  },
  mounted() {
    this.reloadAll();
    // 窗口尺寸变化时重算，否则图表在缩放后会错位/留白
    window.addEventListener("resize", this.onResize);
  },
  beforeDestroy() {
    window.removeEventListener("resize", this.onResize);
    disposeCharts(this.charts);
  }
};
</script>

<style scoped>
.showData {
  /* 外层 el-main 已有内边距，这里不再叠加 */
  padding: 0;
  background-color: var(--bg-page);
  box-sizing: border-box;
}

.updated-at {
  font-size: var(--font-caption);
  color: var(--text-muted);
}

.kpi-row {
  display: flex;
  flex-wrap: wrap;
  margin-bottom: var(--space-5);
}

/* el-row 默认是浮动 + clearfix 伪元素；改 flex 后必须清掉伪元素，否则多出一行高度。
   不给 .el-row 设 flex 时，el-col 上的 display:flex 只是让列内卡片撑满自身，行内各列仍按内容高度，
   「当前空置率」hint 两行就会比同排其他卡高一截（12-31 复评截图发现） */
.kpi-row::before,
.kpi-row::after {
  display: none;
}

/* 同一行里的卡片等高（提示文案长短不一，否则会参差） */
.kpi-row .el-col {
  display: flex;
}

.kpi-row .stat-card {
  flex: 1 1 auto;
  width: 100%;
}

.granularity-switch,
.metric-select {
  font-weight: 400;
}

.metric-select {
  width: 140px;
}

.chart-row {
  margin-bottom: var(--space-2);
}

.insight-card {
  padding: var(--space-4);
  margin-bottom: var(--space-2);
}

.area-table,
.rate-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--font-sm);
}

.area-table th,
.area-table td,
.rate-table th,
.rate-table td {
  padding: 6px 8px;
  border-bottom: 1px solid var(--border-light);
  text-align: left;
  color: var(--text-secondary);
}

.area-table th,
.rate-table th {
  color: var(--text-muted);
  font-weight: 600;
}

.area-table .num,
.rate-table .num {
  text-align: right;
}

.area-table tbody tr:hover,
.rate-table tbody tr:hover {
  background-color: var(--bg-hover);
}

.insight-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.insight-title {
  font-size: var(--font-h2);
  font-weight: 600;
  color: var(--text-primary);
}

.insight-body {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-top: var(--space-3);
}

.insight-muted {
  font-size: var(--font-caption);
  color: var(--text-muted);
}

.insight-error {
  font-size: var(--font-caption);
  color: var(--state-danger-text);
}

.insight-result {
  margin-top: var(--space-3);
}

.insight-cols {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-4);
}

.col-title {
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: var(--space-2);
}

.insight-item {
  line-height: 1.7;
  color: var(--text-secondary);
  margin-bottom: var(--space-2);
}

.insight-item .index {
  display: inline-block;
  width: 18px;
  height: 18px;
  line-height: 18px;
  text-align: center;
  margin-right: 6px;
  border-radius: 50%;
  background: var(--brand-primary-soft);
  color: var(--brand-primary);
  font-size: var(--font-caption);
}

.notice {
  margin-top: var(--space-2);
  font-size: var(--font-caption);
  color: var(--text-muted);
}
</style>

<style>
/*
 * [FIX-trend-blank] 非 scoped 兜底，仅限定在本页根类下。
 * Vue 2 的静态插槽内容在「子组件自身更新」时被 patch，节点会拿到子组件的 scopeId
 * 而丢掉父组件的 scopeId，于是 scoped 的高度规则命中不了 slot 里的图表容器，容器塌成 0 高。
 * 现在高度由 ChartCard 的行内 style + 全局 .chart-fill 承担；这条兜底在 B1 目视验收通过前
 * 保留（docs/65 §6.2 明确要求不得先删），验收后再清理。
 */
.showData .chart-card__body .chart-fill {
  min-height: 220px;
}
</style>
