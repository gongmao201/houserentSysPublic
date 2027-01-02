<template>
  <div class="workbench">
    <PageHeader
      eyebrow="工作台"
      :title="pageTitle"
      sub="下面是你现在需要处理的事，点卡片直接进入对应列表"
    >
      <template v-slot:actions>
        <span class="updated-at">更新时间：{{ lastUpdated || '—' }}</span>
        <el-button size="small" icon="el-icon-refresh" :loading="loading" @click="loadTodos">刷新</el-button>
      </template>
    </PageHeader>

    <!-- 待我处理：每张卡就是一个入口，数字为 0 时仍然显示，明确「已处理完」 -->
    <div class="section-head">
      <div>
        <h2 class="section-head__title">待我处理</h2>
        <p class="section-head__sub">数字为 0 表示这一类已经处理完</p>
      </div>
    </div>
    <el-row :gutter="16" class="todo-row">
      <el-col v-for="item in todoCards" :key="item.key" :span="6">
        <StatCard
          clickable
          :label="item.label"
          :value="item.value"
          :hint="item.hint"
          :icon="item.icon"
          :tone="item.tone"
          @click="go(item)"
        />
      </el-col>
    </el-row>

    <!-- [docs65 §4.5.2] 下半区：左 span16 消息趋势卡 + 右 span8 常用操作紧凑列表（4 行）
         常用操作不再和待办卡等权（原来 4 张 160px 大卡占满一行），压成右侧纵向列表后首屏总高降低约 180px -->
    <el-row :gutter="16" class="wb-split">
      <el-col :xs="24" :sm="24" :md="16" :lg="16">
        <!-- 近 7 天消息趋势：进消息中心前先看一眼；画布高 150px，卡片总高 ≤ 240px（§5.2.1 验收） -->
        <ChartCard
          class="wb-chart"
          title="近 7 天消息量"
          sub="每日新增消息条数，明细在消息中心"
          :height="150"
          :loading="trendLoading"
          :error="trendErr"
          :empty="!trendLoading && !trendErr && !trendLabels.length"
          empty-text="暂无消息数据"
          :rows="3"
          keep-content
          compact
          @retry="loadTrend"
        >
          <!-- 单点或全 0 的时间序列画折线没有意义（只有一根柱子 / 一条平线），降级成累计数字 + 点阵 -->
          <div v-if="trendDegraded" class="trend-degraded surface--inset">
            <div class="trend-degraded__main">
              <span class="trend-degraded__num tabular-nums">{{ trendTotal }}</span>
              <span class="trend-degraded__unit">条</span>
            </div>
            <p class="trend-degraded__label">近 7 天累计消息</p>
            <div class="trend-degraded__dots" aria-hidden="true">
              <span
                v-for="(v, i) in trendValues"
                :key="i"
                class="trend-degraded__dot"
                :class="{ 'is-empty': !v }"
              ></span>
            </div>
            <p class="trend-degraded__hint">{{ trendDegradedHint }}</p>
          </div>
          <div v-else id="workbenchMsgTrend" class="chart-fill"></div>
        </ChartCard>
      </el-col>
      <el-col :xs="24" :sm="24" :md="8" :lg="8">
        <!-- 常用操作：按角色给出最短路径；视觉上刻意比待办卡低一档（行内列表、小图标中性色、右箭头） -->
        <section class="quick-panel surface" aria-label="常用操作">
          <div class="quick-panel__head">
            <h3 class="quick-panel__title">常用操作</h3>
            <span class="quick-panel__sub">按角色给出的最短路径</span>
          </div>
          <ul class="quick-list">
            <li v-for="act in quickActions" :key="act.path" class="quick-list__item">
              <button type="button" class="quick-card" @click="goPath(act.path)">
                <i :class="act.icon" class="quick-card__icon" aria-hidden="true"></i>
                <span class="quick-card__text">
                  <span class="quick-card__title">{{ act.title }}</span>
                  <span class="quick-card__sub">{{ act.sub }}</span>
                </span>
                <i class="el-icon-arrow-right quick-card__arrow" aria-hidden="true"></i>
              </button>
            </li>
          </ul>
        </section>
      </el-col>
    </el-row>
  </div>
</template>

<script>
import { tokenColor } from '../utils/echarts';
import { renderChart, resizeCharts, disposeCharts } from '../utils/chart';
import { v2 } from '../network/v2';
import ChartCard from '../components/common/ChartCard';
import PageHeader from '../components/common/PageHeader';
import StatCard from '../components/common/StatCard';

/**
 * 工作台（首页）。
 *
 * 目标：让人一眼看出「我现在该干什么」。
 * - 待我处理：待审核申请 / 待确认账单 / 未完结工单 / 未读消息，点击直达列表并带上筛选；
 * - 常用操作：按角色给出最短路径，避免在多层菜单里找功能。
 *
 * [docs65-2.0.0] 三处改动：
 *   1) 待办卡换成 StatCard（原来 .task-card 用了 --color-warning / --color-danger / --focus-ring
 *      三个并不存在的变量，警告与危险卡片的图标底色实际上是透明的）；
 *   2) 常用操作卡视觉降级（无投影 + 图标用中性色），不再和待办卡抢同一档权重；
 *   3) 图表改走 chart.js + chartTheme，去掉 option.title 与 smooth，标题交给 ChartCard 卡头。
 */
export default {
  name: 'Workbench',
  components: { ChartCard, PageHeader, StatCard },
  data() {
    return {
      loading: false,
      lastUpdated: '',
      userName: '',
      todos: {
        pendingRentApply: 0,
        pendingBill: 0,
        openRepair: 0,
        unreadMessage: 0
      },
      trendLoading: false,
      trendErr: null,
      trendLabels: [],
      trendValues: [],
      charts: {}
    };
  },
  computed: {
    greeting() {
      const h = new Date().getHours();
      if (h < 6) { return '夜深了'; }
      if (h < 12) { return '早上好'; }
      if (h < 14) { return '中午好'; }
      if (h < 18) { return '下午好'; }
      return '晚上好';
    },
    /** 名字为空时不留下孤零零的逗号 */
    pageTitle() {
      return this.userName ? this.greeting + '，' + this.userName : this.greeting;
    },
    role() {
      return this.$store && this.$store.getters.role !== null ? this.$store.getters.role : null;
    },
    todoCards() {
      const isTenant = this.role === 0;
      return [
        {
          key: 'pendingRentApply',
          value: this.todos.pendingRentApply,
          label: isTenant ? '我的租房申请' : '待审核申请',
          hint: isTenant ? '查看申请进度' : '房东/管理员需处理',
          icon: 'el-icon-document-checked',
          tone: 'brand',
          path: '/rentHouseApply',
          query: { state: 0 }
        },
        {
          key: 'pendingBill',
          value: this.todos.pendingBill,
          label: isTenant ? '待缴账单' : '待确认账单',
          hint: isTenant ? '到账后标记已缴' : '租客已标记待核销',
          icon: 'el-icon-wallet',
          tone: 'warning',
          path: '/billManage',
          query: { status: isTenant ? 'UNPAID' : 'MARKED' }
        },
        {
          key: 'openRepair',
          value: this.todos.openRepair,
          label: '进行中工单',
          hint: '报修受理与上门进度',
          icon: 'el-icon-s-tools',
          tone: 'info',
          path: '/repairManage',
          query: { status: 'CREATED' }
        },
        {
          key: 'unreadMessage',
          value: this.todos.unreadMessage,
          label: '未读消息',
          hint: '系统通知与业务提醒',
          icon: 'el-icon-bell',
          tone: 'danger',
          path: '/messageCenter',
          query: { state: 0 }
        }
      ];
    },
    quickActions() {
      if (this.role === 0) {
        return [
          { title: '找房', sub: '按区域预算筛选房源', icon: 'el-icon-search', path: '/houseManage' },
          { title: '我的租约', sub: '查看租约与到期时间', icon: 'el-icon-key', path: '/leaseManage' },
          { title: '提交报修', sub: '家电水暖在线报修', icon: 'el-icon-s-tools', path: '/repairManage' },
          { title: '智能推荐', sub: 'AI 按偏好推荐房源', icon: 'el-icon-magic-stick', path: '/aiRecommend' }
        ];
      }
      return [
        { title: '房源管理', sub: '发布与维护房源', icon: 'el-icon-house', path: '/houseManage' },
        { title: '租约管理', sub: '在租约与退租处理', icon: 'el-icon-key', path: '/leaseManage' },
        { title: '账单管理', sub: '账单生成与核销', icon: 'el-icon-wallet', path: '/billManage' },
        { title: '数据洞察', sub: '经营趋势与 AI 洞察', icon: 'el-icon-data-analysis', path: '/showData' }
      ];
    },
    /** 只有一根柱子或一条平线时不做折线图，降级成数字卡 */
    trendDegraded() {
      if (this.trendLabels.length === 1) { return true; }
      return this.trendValues.length > 0 && this.trendValues.every(function (v) { return !v; });
    },
    trendTotal() {
      return this.trendValues.reduce(function (sum, v) { return sum + (Number(v) || 0); }, 0);
    },
    trendDegradedHint() {
      if (this.trendLabels.length === 1) {
        return '只有 1 天数据，画不出趋势，这里给累计值。';
      }
      return '近 7 天没有新增消息，点阵为空表示当天为 0。';
    }
  },
  methods: {
    go(card) {
      this.goPath(card.path, card.query);
    },
    goPath(path, query) {
      this.$router.push({ path: path, query: query || {} });
    },
    loadTodos() {
      this.loading = true;
      const self = this;
      v2.statsTodos()
        .then(function (res) {
          self.todos = {
            pendingRentApply: Number(res.pendingRentApply) || 0,
            pendingBill: Number(res.pendingBill) || 0,
            openRepair: Number(res.openRepair) || 0,
            unreadMessage: Number(res.unreadMessage) || 0
          };
          self.lastUpdated = self.nowText();
        })
        .catch(function (err) {
          console.error('[workbench] 待办计数获取失败', err);
          self.$message.error((err && err.message) || '待办计数获取失败');
        })
        .then(function () {
          self.loading = false;
        });
    },
    loadTrend() {
      this.trendLoading = true;
      this.trendErr = null;
      const self = this;
      v2.statsTrend({ metric: 'message', granularity: 'day', range: '7d' })
        .then(function (res) {
          self.trendLabels = (res && res.labels) || [];
          self.trendValues = (res && res.values) || [];
        })
        .catch(function (err) {
          self.trendErr = err;
        })
        .then(function () {
          self.trendLoading = false;
          // 先卸载骨架屏再初始化：容器在 loading 期间不存在，提前 init 会静默拿到 null
          self.$nextTick(self.renderTrend);
        });
    },
    nowText() {
      const d = new Date();
      const pad = function (n) { return n < 10 ? '0' + n : '' + n; };
      return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
    },
    renderTrend() {
      if (this.trendDegraded) { return; }
      renderChart('workbenchMsgTrend', {
        tooltip: { trigger: 'axis' },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: this.trendLabels.map(function (x) { return x.slice(5); })
        },
        yAxis: { type: 'value', minInterval: 1 },
        series: [{
          name: '消息量',
          type: 'line',
          areaStyle: { color: tokenColor('--brand-primary-soft') },
          data: this.trendValues
        }]
      }, this.charts, 'trend');
    },
    resizeAll() {
      resizeCharts(this.charts);
    }
  },
  created() {
    try {
      const cached = JSON.parse(localStorage.getItem('loginData') || '{}');
      this.userName = cached && cached.name ? cached.name : '';
    } catch (e) {
      this.userName = '';
    }
  },
  mounted() {
    this.loadTodos();
    this.loadTrend();
    window.addEventListener('resize', this.resizeAll);
  },
  beforeDestroy() {
    window.removeEventListener('resize', this.resizeAll);
    disposeCharts(this.charts);
  }
};
</script>

<style scoped>
.workbench {
  padding: 0;
  background-color: var(--bg-page);
  box-sizing: border-box;
}

/* 页头与分组标题样式复用全局类（PageHeader / ui.css 的 .section-head），这里不再重复定义 */

.updated-at {
  font-size: var(--font-caption);
  color: var(--text-muted);
}

.todo-row {
  margin-bottom: var(--space-2);
  display: flex;
  flex-wrap: wrap;
}

.todo-row::before,
.todo-row::after {
  display: none;
}

/* 同一行里的卡片等高：el-col 变 flex 容器，卡片自己撑满（否则提示文案长短不一会出现参差） */
.todo-row .el-col {
  display: flex;
}

.todo-row .stat-card {
  flex: 1 1 auto;
}

/* ---------- [docs65 §4.5.2] 下半区：左趋势卡 + 右快捷入口列表 ---------- */
.wb-split {
  display: flex;
  flex-wrap: wrap;
  margin-bottom: 0;
}

.wb-split::before,
.wb-split::after {
  display: none;
}

.wb-split .el-col {
  display: flex;
}

/* 两列等高：矮的一侧被拉到高的一侧（图表卡实测 ≤ 240px，由 quick-panel 不高于它来保证） */
.wb-split .chart-card,
.wb-split .quick-panel {
  flex: 1 1 auto;
  min-width: 0;
}

/* 图表卡内边距在首屏更紧凑一档：卡头 12/16/8，底部 12，画布 150 → 总高约 234px */
.wb-chart /deep/ .chart-card__head {
  padding: var(--space-3) var(--space-4) var(--space-2);
}

.wb-chart /deep/ .chart-card__body {
  padding-bottom: var(--space-3);
}

/* 全局 .chart-fill 有 min-height:180px 兜底；这里画布刻意压到 150，必须解除，否则会溢出卡片底边 */
.wb-chart /deep/ .chart-fill {
  min-height: 0;
}

.quick-panel {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.quick-panel__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4) var(--space-2);
}

.quick-panel__title {
  margin: 0;
  font-size: var(--font-sm);
  font-weight: 600;
  color: var(--text-primary);
  line-height: 1.4;
}

.quick-panel__sub {
  font-size: var(--font-caption);
  color: var(--text-muted);
  line-height: 1.5;
  white-space: nowrap;
}

.quick-list {
  flex: 1 1 auto;
  margin: 0;
  padding: 0;
  list-style: none;
}

.quick-list__item + .quick-list__item {
  border-top: 1px solid var(--border-light);
}

/* 列表行：高 48，hover 提亮，左侧小图标中性色、右侧箭头弱提示 */
.quick-card {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  min-height: 48px;
  padding: 0 var(--space-4);
  box-sizing: border-box;
  border: 0;
  background-color: transparent;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color var(--motion-fast) var(--motion-ease);
}

.quick-card:hover {
  background-color: var(--bg-hover);
}

.quick-card__icon {
  flex: 0 0 auto;
  font-size: var(--font-xl);
  color: var(--text-muted);
  transition: color var(--motion-fast) var(--motion-ease);
}

.quick-card:hover .quick-card__icon {
  color: var(--brand-primary);
}

.quick-card:focus-visible {
  outline: none;
  box-shadow: var(--shadow-focusRing);
}

.quick-card__text {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.quick-card__title {
  font-size: var(--font-sm);
  font-weight: 600;
  color: var(--text-primary);
  line-height: 1.4;
}

.quick-card__sub {
  overflow: hidden;
  font-size: var(--font-caption);
  color: var(--text-muted);
  line-height: 1.4;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.quick-card__arrow {
  flex: 0 0 auto;
  font-size: var(--font-caption);
  color: var(--text-muted);
  transition: transform var(--motion-fast) var(--motion-ease), color var(--motion-fast) var(--motion-ease);
}

.quick-card:hover .quick-card__arrow {
  color: var(--brand-primary);
  transform: translateX(2px);
}

/* 降级态：累计数字 + 点阵，占满 ChartCard 的画布区（150px 内紧凑排布） */
.trend-degraded {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-1);
  height: 100%;
  padding: var(--space-2) var(--space-3);
  box-sizing: border-box;
  text-align: center;
}

.trend-degraded p {
  margin: 0;
}

.trend-degraded__main {
  display: flex;
  align-items: baseline;
  gap: var(--space-1);
}

.trend-degraded__num {
  font-size: var(--font-kpi);
  font-weight: 700;
  color: var(--text-primary);
  line-height: 1.2;
}

.trend-degraded__unit {
  font-size: var(--font-caption);
  color: var(--text-muted);
}

.trend-degraded__label {
  font-size: var(--font-sm);
  color: var(--text-secondary);
}

.trend-degraded__dots {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.trend-degraded__dot {
  width: 8px;
  height: 8px;
  border-radius: var(--radius-pill);
  background-color: var(--brand-primary);
}

.trend-degraded__dot.is-empty {
  background-color: var(--border-base);
}

.trend-degraded__hint {
  font-size: var(--font-caption);
  color: var(--text-muted);
}
</style>
