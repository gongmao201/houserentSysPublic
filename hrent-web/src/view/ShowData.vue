<template>
  <div class="showData">
    <div class="page-head">
      <div>
        <div class="page-title">数据洞察</div>
        <div class="page-sub">房源、成交、报修与消息的趋势总览；趋势图可按小时 / 日 / 月 / 年切换</div>
      </div>
      <div class="page-actions">
        <span class="updated-at">数据更新时间：{{ lastUpdated || '—' }}</span>
        <el-button size="small" icon="el-icon-refresh" :loading="loading" @click="reloadAll">刷新</el-button>
      </div>
    </div>

    <!-- KPI 行 -->
    <el-row :gutter="16" class="kpi-row">
      <el-col :span="6">
        <div class="kpi-card">
          <div class="kpi-label">房源总数</div>
          <div class="kpi-value tabular-nums">{{ kpi.houseTotal }}</div>
          <div class="kpi-foot">已审核在售房源，服务端聚合</div>
        </div>
      </el-col>
      <el-col :span="6">
        <div class="kpi-card">
          <div class="kpi-label">当前空置率</div>
          <div class="kpi-value tabular-nums">{{ kpi.vacancy }}</div>
          <div class="kpi-foot">无生效租约 / 已审核房源（按租约反查）</div>
        </div>
      </el-col>
      <el-col :span="6">
        <div class="kpi-card">
          <div class="kpi-label">{{ periodApplyLabel }}</div>
          <div class="kpi-value tabular-nums">{{ kpi.periodApply }}</div>
          <div class="kpi-foot">{{ applyMomText }}</div>
        </div>
      </el-col>
      <el-col :span="6">
        <div class="kpi-card">
          <div class="kpi-label">平均服务评分</div>
          <div class="kpi-value tabular-nums">{{ kpi.avgScore }}</div>
          <div class="kpi-foot">全部租客评价的平均分</div>
        </div>
      </el-col>
    </el-row>

    <!-- AI 洞察：直接嵌在看板里，不再单独开一个演示页 -->
    <div class="group-title">AI 经营洞察</div>
    <div class="chart-card insight-card">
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
        <span v-else-if="!insightResult" class="insight-muted">只读取聚合数字，不涉及租客明细</span>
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

    <!-- 趋势：多粒度 -->
    <div class="group-title">
      趋势分析
      <el-radio-group v-model="granularity" size="mini" class="granularity-switch">
        <el-radio-button v-for="g in granularities" :key="g.value" :label="g.value">{{ g.label }}</el-radio-button>
      </el-radio-group>
      <el-select v-model="metric" size="mini" class="metric-select">
        <el-option v-for="m in metrics" :key="m.value" :label="m.label" :value="m.value"></el-option>
      </el-select>
    </div>
    <el-row :gutter="20" class="chart-row">
      <el-col :span="12">
        <div class="chart-card">
          <ListState :loading="trendLoading" :error="trendErr" :empty="!trendLoading && !trendErr && !trendLabels.length" empty-text="暂无趋势数据" :rows="4" compact @retry="loadTrend">
            <div id="trendColumn" class="chart"></div>
          </ListState>
        </div>
      </el-col>
      <el-col :span="12">
        <div class="chart-card">
          <ListState :loading="trendLoading" :error="trendErr" :empty="!trendLoading && !trendErr && !trendLabels.length" empty-text="暂无趋势数据" :rows="4" compact @retry="loadTrend">
            <div id="trendLine" class="chart"></div>
          </ListState>
        </div>
      </el-col>
    </el-row>

    <div class="group-title">房源基本信息</div>
    <el-row :gutter="20" class="chart-row">
      <el-col :span="8">
        <div class="chart-card">
          <ListState :loading="loading" :error="loadErr" :empty="empty" empty-text="暂无统计数据" :rows="4" compact @retry="getDataCount">
            <div id="houseAddress" class="chart"></div>
          </ListState>
        </div>
      </el-col>
      <el-col :span="8">
        <div class="chart-card">
          <ListState :loading="loading" :error="loadErr" :empty="empty" empty-text="暂无统计数据" :rows="4" compact @retry="getDataCount">
            <div id="housePrice" class="chart"></div>
          </ListState>
        </div>
      </el-col>
      <el-col :span="8">
        <div class="chart-card">
          <ListState :loading="loading" :error="loadErr" :empty="empty" empty-text="暂无统计数据" :rows="4" compact @retry="getDataCount">
            <div id="houseSize" class="chart"></div>
          </ListState>
        </div>
      </el-col>
    </el-row>

    <div class="group-title">小区热度榜 <span class="group-sub">按在售套数排序，含均价与平均核验分</span></div>
    <el-row :gutter="20" class="chart-row">
      <el-col :span="12">
        <div class="chart-card">
          <ListState :loading="areaLoading" :error="areaErr" :empty="!areaLoading && !areaErr && !areaList.length" empty-text="暂无小区维度数据" :rows="4" compact @retry="loadAreas">
            <div id="areaBar" class="chart"></div>
          </ListState>
        </div>
      </el-col>
      <el-col :span="12">
        <div class="chart-card">
          <ListState :loading="areaLoading" :error="areaErr" :empty="!areaLoading && !areaErr && !areaList.length" empty-text="暂无小区维度数据" :rows="4" compact @retry="loadAreas">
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
          </ListState>
        </div>
      </el-col>
    </el-row>

    <div class="group-title">报修工单转化</div>
    <el-row :gutter="20" class="chart-row">
      <el-col :span="8">
        <div class="chart-card">
          <ListState
            :loading="funnelLoading"
            :error="funnelErr"
            :empty="!funnelLoading && !funnelErr && funnelEmpty"
            empty-text="暂无报修工单"
            :rows="4"
            @retry="loadFunnel"
          >
            <div id="repairFunnel" class="chart"></div>
          </ListState>
        </div>
      </el-col>
    </el-row>
  </div>
</template>

<script>
import echarts, { tokenColor } from "../utils/echarts";
import { v2 } from "../network/v2";
import { REPAIR_STATUSES } from "../constants/enums";
import { GRANULARITIES, METRICS, defaultRange, formatBucketLabel } from "../utils/stats";
import ListState from "../components/ListState";

/**漏斗只取 5 个流转状态（不含已取消） */
const FUNNEL_STATUSES = ["CREATED", "ACCEPTED", "ON_SITE", "COMPLETED", "ACCEPTED_BY_TENANT"];

/**
 * 数据洞察页。
 *
 * 变化点：
 *   1. 原来的交易量图固定「最近一年按月」，现在改成按 小时/日/月/年 切换（后端 /api/v2/stats/trend）；
 *   2. 指标可在 成交申请 / 消息 / 报修工单 之间切换；
 *   3. AI 洞察从独立演示页搬到这里，作为看板的一张卡片。
 */
export default {
  name: "ShowData",
  components: { ListState },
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
          // ListState 用 v-if 显示骨架、slot 在 v-else，loading 期间图表容器并不存在，
          // 此时 renderCharts 会 getElementById 拿到 null 直接 return（5 张图全空白）。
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
      this.render("areaBar", {
        title: { text: "小区在售套数", textStyle: this.titleStyle() },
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
        grid: { left: 90, right: 24, top: 44, bottom: 28 },
        xAxis: { type: "value", minInterval: 1, axisLabel: { color: tokenColor("--text-secondary") } },
        yAxis: {
          type: "category",
          inverse: true,
          data: rows.map(function (r) { return r.bizArea; }),
          axisLabel: { color: tokenColor("--text-secondary") }
        },
        series: [{
          name: "套数",
          type: "bar",
          barMaxWidth: 18,
          data: rows.map(function (r) { return r.houseCount; }),
          itemStyle: { color: tokenColor("--brand-primary"), borderRadius: [0, 4, 4, 0] },
          label: { show: true, position: "right", color: tokenColor("--text-secondary") }
        }]
      });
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
          // render() 取到 null 直接 return，且再无第二次渲染机会 → 两张趋势图永久空白。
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
    /**统一 init/setOption，实例缓存到 this.charts，便于 resize 与销毁 */
    render(id, option) {
      const dom = document.getElementById(id);
      if (!dom) {
        return;
      }
      // [FIX-trend-blank] 容器还没拿到尺寸（骨架屏刚撤、样式未生效）时直接 init 会画出
      // 0 高画布且不会自愈，这里延后一帧重试一次，避免「DOM 在但没高度」的静默失败
      if (!dom.clientWidth || !dom.clientHeight) {
        if (dom.dataset.hrentRetried) { return; }
        dom.dataset.hrentRetried = "1";
        const vm = this;
        window.requestAnimationFrame(function () { vm.render(id, option); });
        return;
      }
      // 刷新时 ListState 会先卸载图表 DOM 再重建，旧实例绑在已移除的节点上，
      // 直接 setOption 不会有任何可见效果，必须丢弃重建
      const old = this.charts[id];
      if (old && old.getDom() !== dom) {
        old.dispose();
        delete this.charts[id];
      }
      if (!this.charts[id]) {
        this.charts[id] = echarts.init(dom);
      }
      this.charts[id].setOption(option, true);
      this.charts[id].resize();
    },
    titleStyle() {
      return { fontSize: 14, fontWeight: 600, color: tokenColor("--text-primary") };
    },
    renderCharts() {
      this.render("houseAddress", this.categoryOption("房源地址占比", this.dataCount.addResultList));
      this.render("housePrice", this.categoryOption("房源价格占比(元/月/人)", this.dataCount.priceResultList));
      this.render("houseSize", this.categoryOption("房源面积占比", this.dataCount.areaResultList));
    },
    /**占比类数据：保留「名称 + 数量 + 占比」信息，图形由饼图改为柱状图（按需注册范围内） */
    categoryOption(title, list) {
      const rows = list || [];
      const total = rows.reduce(function (sum, item) { return sum + (Number(item.value) || 0); }, 0);
      return {
        title: { text: title, textStyle: this.titleStyle() },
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
        grid: { left: 40, right: 16, top: 44, bottom: 48 },
        xAxis: {
          type: "category",
          data: rows.map(function (item) { return item.name; }),
          // [FIX-1024-axis] 原先 interval:0 强制全显，1024 三列布局下 31-50/51-70/… 会压字，
          // 交给 ECharts 按容器宽度自动抽样，仅在类目多时补一次倾斜
          axisLabel: { interval: "auto", rotate: rows.length > 6 ? 30 : 0, hideOverlap: true, color: tokenColor("--text-secondary") }
        },
        yAxis: { type: "value", axisLabel: { color: tokenColor("--text-secondary") } },
        series: [{
          name: title,
          type: "bar",
          barMaxWidth: 28,
          data: rows.map(function (item) { return item.value; }),
          itemStyle: { color: tokenColor("--brand-primary"), borderRadius: [4, 4, 0, 0] }
        }]
      };
    },
    metricLabel() {
      const hit = this.metrics.filter(function (m) { return m.value === this.metric; }.bind(this))[0];
      return hit ? hit.label : "数量";
    },
    renderTrend() {
      const self = this;
      const axisData = this.trendLabels.map(function (x) { return formatBucketLabel(x, self.granularity); });
      const title = this.metricLabel() + "趋势";
      this.render("trendColumn", {
        title: { text: title + "（柱状）", textStyle: this.titleStyle() },
        tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
        grid: { left: 40, right: 16, top: 44, bottom: 48 },
        xAxis: {
          type: "category",
          data: axisData,
          axisLabel: { color: tokenColor("--text-secondary"), rotate: this.granularity === "hour" ? 0 : 30 }
        },
        yAxis: { type: "value", minInterval: 1, axisLabel: { color: tokenColor("--text-secondary") } },
        series: [{
          name: title,
          type: "bar",
          barMaxWidth: 24,
          data: this.trendValues,
          itemStyle: { color: tokenColor("--brand-primary"), borderRadius: [4, 4, 0, 0] }
        }]
      });
      this.render("trendLine", {
        title: { text: title + "（折线）", textStyle: this.titleStyle() },
        tooltip: { trigger: "axis" },
        grid: { left: 40, right: 16, top: 44, bottom: 48 },
        xAxis: {
          type: "category",
          data: axisData,
          axisLabel: { color: tokenColor("--text-secondary"), rotate: this.granularity === "hour" ? 0 : 30 }
        },
        yAxis: { type: "value", minInterval: 1, axisLabel: { color: tokenColor("--text-secondary") } },
        series: [{
          name: title,
          type: "line",
          smooth: true,
          data: this.trendValues,
          itemStyle: { color: tokenColor("--brand-primary") },
          lineStyle: { color: tokenColor("--brand-primary") }
        }]
      });
    },
    renderFunnel() {
      if (this.funnelEmpty) { return; }
      const labels = {};
      REPAIR_STATUSES.forEach(function (item) { labels[item.value] = item.label; });
      this.render("repairFunnel", {
        title: { text: "报修工单转化漏斗", textStyle: this.titleStyle() },
        tooltip: { trigger: "item", formatter: "{b}：{c}" },
        legend: { bottom: 0, textStyle: { color: tokenColor("--text-secondary") } },
        series: [{
          name: "报修工单",
          type: "funnel",
          sort: "descending",
          left: "10%",
          top: 44,
          bottom: 32,
          width: "80%",
          label: { show: true, formatter: "{b} {c}" },
          data: this.funnelCounts.map(function (item) {
            return { name: labels[item.status] || item.status, value: item.value };
          }),
          itemStyle: { borderColor: tokenColor("--bg-card"), borderWidth: 1 }
        }]
      });
    },
    resizeCharts() {
      Object.keys(this.charts).forEach(id => {
        if (this.charts[id]) {
          this.charts[id].resize();
        }
      });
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
    window.addEventListener("resize", this.resizeCharts);
  },
  beforeDestroy() {
    window.removeEventListener("resize", this.resizeCharts);
    Object.keys(this.charts).forEach(id => {
      if (this.charts[id]) {
        this.charts[id].dispose();
      }
    });
    this.charts = {};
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

.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: var(--space-4);
}

.page-title {
  font-size: var(--font-h1);
  font-weight: 600;
  color: var(--text-primary);
}

.page-sub {
  margin-top: var(--space-1);
  font-size: var(--font-caption);
  color: var(--text-muted);
}

.page-actions {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.updated-at {
  font-size: var(--font-caption);
  color: var(--text-muted);
}

.kpi-row {
  margin-bottom: var(--space-5);
}

.kpi-card {
  height: 104px;
  padding: var(--space-5);
  box-sizing: border-box;
  background-color: var(--bg-card);
  border: 1px solid var(--border-base);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
}

.kpi-label {
  font-size: var(--font-caption);
  color: var(--text-secondary);
}

.kpi-value {
  margin-top: var(--space-1);
  font-size: var(--font-kpi);
  font-weight: 700;
  line-height: 36px;
  color: var(--text-primary);
}

.kpi-foot {
  font-size: var(--font-caption);
  color: var(--text-muted);
}

.group-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
  font-size: var(--font-h2);
  font-weight: 600;
  color: var(--text-primary);
}

.granularity-switch,
.metric-select {
  font-weight: 400;
}

.metric-select {
  width: 140px;
}

.chart-row {
  margin-bottom: var(--space-5);
}

.chart-card {
  padding: var(--space-4);
  background-color: var(--bg-card);
  border: 1px solid var(--border-base);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
}

.group-sub {
  font-size: var(--font-caption);
  font-weight: 400;
  color: var(--text-muted);
}

.area-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--font-body);
}

.area-table th,
.area-table td {
  padding: 6px 8px;
  border-bottom: 1px solid var(--border-base);
  text-align: left;
  color: var(--text-secondary);
}

.area-table th {
  color: var(--text-muted);
  font-weight: 600;
}

.area-table .num {
  text-align: right;
}

.area-table tbody tr:hover {
  background-color: var(--bg-hover, rgba(0, 0, 0, 0.02));
}

.chart {
  width: 100%;
  height: 252px;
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
  color: var(--color-danger);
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
 * 而丢掉父组件的 scopeId，于是 scoped 的 `.chart { height: 252px }` 命中不了
 * ListState slot 里的 #trendColumn / #trendLine，容器塌成 0 高，ECharts 画布空白。
 * 实测证据：同一模板下的 #houseAddress（父组件渲染路径）带 data-v-父，#trendColumn 只带 data-v-ListState。
 */
.showData .chart-card .chart {
  height: 252px;
  min-height: 252px;
}
</style>
