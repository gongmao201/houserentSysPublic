<template>
  <div class="showData">
    <div class="page-head">
      <div>
        <div class="page-title">数据展示</div>
        <div class="page-sub">房源、交易与报修工单概览</div>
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
          <div class="kpi-foot">按区县统计合计</div>
        </div>
      </el-col>
      <el-col :span="6">
        <div class="kpi-card">
          <div class="kpi-label">当前空置率</div>
          <div class="kpi-value tabular-nums">{{ kpi.vacancy }}</div>
          <div class="kpi-foot">已审核未租 /（已审核 + 已租）</div>
        </div>
      </el-col>
      <el-col :span="6">
        <div class="kpi-card">
          <div class="kpi-label">本月成交</div>
          <div class="kpi-value tabular-nums">{{ kpi.monthApply }}</div>
          <div class="kpi-foot">按月统计的成交套数（实收租金暂无统计接口）</div>
        </div>
      </el-col>
      <el-col :span="6">
        <div class="kpi-card">
          <div class="kpi-label">平均服务评分</div>
          <div class="kpi-value tabular-nums">{{ kpi.avgScore }}</div>
          <div class="kpi-foot">暂无评分聚合接口</div>
        </div>
      </el-col>
    </el-row>

    <div class="group-title">房源基本信息</div>
    <el-row :gutter="20" class="chart-row">
      <el-col :span="8">
        <div class="chart-card">
          <ListState :loading="loading" :error="loadErr" :empty="empty" empty-text="暂无统计数据" :rows="4" @retry="getDataCount">
            <div id="houseAddress" class="chart"></div>
          </ListState>
        </div>
      </el-col>
      <el-col :span="8">
        <div class="chart-card">
          <ListState :loading="loading" :error="loadErr" :empty="empty" empty-text="暂无统计数据" :rows="4" @retry="getDataCount">
            <div id="housePrice" class="chart"></div>
          </ListState>
        </div>
      </el-col>
      <el-col :span="8">
        <div class="chart-card">
          <ListState :loading="loading" :error="loadErr" :empty="empty" empty-text="暂无统计数据" :rows="4" @retry="getDataCount">
            <div id="houseSize" class="chart"></div>
          </ListState>
        </div>
      </el-col>
    </el-row>

    <div class="group-title">交易基本信息</div>
    <el-row :gutter="20" class="chart-row">
      <el-col :span="8">
        <div class="chart-card">
          <ListState :loading="loading" :error="loadErr" :empty="empty" empty-text="暂无统计数据" :rows="4" @retry="getDataCount">
            <div id="tradeTimeColumn" class="chart"></div>
          </ListState>
        </div>
      </el-col>
      <el-col :span="8">
        <div class="chart-card">
          <ListState :loading="loading" :error="loadErr" :empty="empty" empty-text="暂无统计数据" :rows="4" @retry="getDataCount">
            <div id="tradeTimeLine" class="chart"></div>
          </ListState>
        </div>
      </el-col>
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
import ListState from "../components/ListState";

/**漏斗只取 5 个流转状态（不含已取消） */
const FUNNEL_STATUSES = ["CREATED", "ACCEPTED", "ON_SITE", "COMPLETED", "ACCEPTED_BY_TENANT"];

/**
 * 数据展示页。
 *
 * 后端 `sysCommon/getDataCount` 返回：
 *   addResultList[{name,value}]、priceResultList[{name,value}]、areaResultList[{name,value}]、
 *   houseRentMonthList[yyyy-MM]、houseRentMonthCountList[int]
 * 房东角色（role=1）后端只统计自己的房源。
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
        monthApply: "—",
        avgScore: "—"
      },
      funnelLoading: false,
      funnelErr: null,
      funnelCounts: []
    };
  },
  computed: {
    funnelEmpty() {
      return this.funnelCounts.every(function (item) { return !item.value; });
    }
  },
  methods: {
    reloadAll() {
      this.getDataCount();
      this.loadHouseState();
      this.loadFunnel();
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
          this.fillKpi();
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
    /**KPI：只用车载数据能算出的真实口径，缺口项显示「—」 */
    fillKpi() {
      const add = this.dataCount.addResultList || [];
      const total = add.reduce(function (sum, item) { return sum + (Number(item.value) || 0); }, 0);
      this.kpi.houseTotal = total;
      const counts = this.dataCount.houseRentMonthCountList || [];
      this.kpi.monthApply = counts.length ? counts[counts.length - 1] : "—";
    },
    /**
     * 空置率：存量 findPage 返回全量行（后端不分页），按 state 统计。
     * 0 审核中 / 1 已审核（可租） / 2 已出租。
     * 审核中尚未成为可租供给，不能进分母，否则空置率被系统性拉低；
     * 分母取「已审核 + 已租」，分子取「已审核未租」。
     */
    loadHouseState() {
      this.$network
        .findHousePageJson({ pageNo: 1, pageSize: 1000 })
        .then(res => {
          if (res.data.code != "200") { return; }
          const rows = (res.data.data && res.data.data.list) || [];
          if (!rows.length) {
            this.kpi.vacancy = "—";
            return;
          }
          let rentable = 0;
          let rented = 0;
          rows.forEach(function (row) {
            const state = Number(row.state);
            if (state === 1) { rentable++; }
            else if (state === 2) { rented++; }
          });
          const stock = rentable + rented;
          this.kpi.vacancy = stock ? (rentable / stock * 100).toFixed(1) + "%" : "—";
        })
        .catch(err => {
          console.error("[showData] 空置率统计失败", err);
          this.kpi.vacancy = "—";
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
    /**统一 init/setOption，实例缓存到 this.charts，便于 resize 与销毁 */
    render(id, option) {
      const dom = document.getElementById(id);
      if (!dom) {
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
    },
    titleStyle() {
      return { fontSize: 14, fontWeight: 600, color: tokenColor("--text-primary") };
    },
    renderCharts() {
      this.render("houseAddress", this.categoryOption("房源地址占比", this.dataCount.addResultList));
      this.render("housePrice", this.categoryOption("房源价格占比(元/月/人)", this.dataCount.priceResultList));
      this.render("houseSize", this.categoryOption("房源面积占比", this.dataCount.areaResultList));
      this.render("tradeTimeColumn", this.barOption("交易量柱状图(最近一年)"));
      this.render("tradeTimeLine", this.lineOption("交易量折线图(最近一年)"));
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
          axisLabel: { interval: 0, rotate: rows.length > 6 ? 30 : 0, color: tokenColor("--text-secondary") }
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
    barOption(title) {
      return {
        title: { text: title, textStyle: this.titleStyle() },
        tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
        grid: { left: 40, right: 16, top: 44, bottom: 48 },
        xAxis: {
          type: "category",
          data: this.dataCount.houseRentMonthList,
          axisLabel: { color: tokenColor("--text-secondary"), rotate: 30 }
        },
        yAxis: { type: "value", axisLabel: { color: tokenColor("--text-secondary") } },
        series: [{
          name: "交易量",
          type: "bar",
          barMaxWidth: 24,
          data: this.dataCount.houseRentMonthCountList,
          itemStyle: { color: tokenColor("--brand-primary"), borderRadius: [4, 4, 0, 0] }
        }]
      };
    },
    lineOption(title) {
      return {
        title: { text: title, textStyle: this.titleStyle() },
        tooltip: { trigger: "axis" },
        grid: { left: 40, right: 16, top: 44, bottom: 48 },
        xAxis: {
          type: "category",
          data: this.dataCount.houseRentMonthList,
          axisLabel: { color: tokenColor("--text-secondary"), rotate: 30 }
        },
        yAxis: { type: "value", axisLabel: { color: tokenColor("--text-secondary") } },
        series: [{
          name: "交易量",
          type: "line",
          smooth: true,
          data: this.dataCount.houseRentMonthCountList,
          itemStyle: { color: tokenColor("--brand-primary") },
          lineStyle: { color: tokenColor("--brand-primary") }
        }]
      };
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
  margin-bottom: var(--space-3);
  font-size: var(--font-h2);
  font-weight: 600;
  color: var(--text-primary);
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

.chart {
  width: 100%;
  height: 252px;
}
</style>
