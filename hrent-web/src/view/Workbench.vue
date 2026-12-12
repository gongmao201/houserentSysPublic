<template>
  <div class="workbench">
    <PageHeader :title="pageTitle" sub="下面是你现在需要处理的事，点卡片直接进入对应列表">
      <template v-slot:actions>
        <span class="updated-at">更新时间：{{ lastUpdated || '—' }}</span>
        <el-button size="small" icon="el-icon-refresh" :loading="loading" @click="loadTodos">刷新</el-button>
      </template>
    </PageHeader>

    <!-- 待我处理：每张卡就是一个入口，数字为 0 时仍然显示，明确「已处理完」 -->
    <div class="group-title">待我处理</div>
    <el-row :gutter="16" class="todo-row">
      <el-col v-for="item in todoCards" :key="item.key" :span="6">
        <div
          class="task-card"
          :class="'is-' + item.tone"
          role="button"
          tabindex="0"
          @click="go(item)"
          @keydown.enter.prevent="go(item)"
          @keydown.space.prevent="go(item)"
        >
          <div class="task-icon"><i :class="item.icon"></i></div>
          <div class="task-body">
            <div class="task-value tabular-nums">{{ item.value }}</div>
            <div class="task-label">{{ item.label }}</div>
            <div class="task-hint">{{ item.hint }}</div>
          </div>
        </div>
      </el-col>
    </el-row>

    <!-- 常用操作：按角色给出最短路径 -->
    <div class="group-title">常用操作</div>
    <el-row :gutter="16" class="action-row">
      <el-col v-for="act in quickActions" :key="act.path" :span="6">
        <div
          class="quick-card"
          role="button"
          tabindex="0"
          @click="goPath(act.path)"
          @keydown.enter.prevent="goPath(act.path)"
          @keydown.space.prevent="goPath(act.path)"
        >
          <i :class="act.icon"></i>
          <div class="quick-title">{{ act.title }}</div>
          <div class="quick-sub">{{ act.sub }}</div>
        </div>
      </el-col>
    </el-row>

    <!-- 近 7 天消息趋势：进消息中心前先看一眼 -->
    <div class="group-title">近 7 天消息量</div>
    <div class="chart-card">
      <ListState
        :loading="trendLoading"
        :error="trendErr"
        :empty="!trendLoading && !trendErr && !trendLabels.length"
        empty-text="暂无消息数据"
        :rows="3"
        keep-content
        compact
        @retry="loadTrend"
      >
        <div id="workbenchMsgTrend" class="chart"></div>
      </ListState>
    </div>
  </div>
</template>

<script>
import echarts, { tokenColor } from '../utils/echarts';
import { v2 } from '../network/v2';
import ListState from '../components/ListState';
import PageHeader from '../components/common/PageHeader';

/**
 * 工作台（首页）。
 *
 * 目标：让人一眼看出「我现在该干什么」。
 * - 待我处理：待审核申请 / 待确认账单 / 未完结工单 / 未读消息，点击直达列表并带上筛选；
 * - 常用操作：按角色给出最短路径，避免在多层菜单里找功能。
 */
export default {
  name: 'Workbench',
  components: { ListState, PageHeader },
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
      const self = this;
      const isTenant = this.role === 0;
      const cards = [
        {
          key: 'pendingRentApply',
          value: this.todos.pendingRentApply,
          label: isTenant ? '我的租房申请' : '待审核申请',
          hint: isTenant ? '查看申请进度' : '房东/管理员需处理',
          icon: 'el-icon-document-checked',
          tone: 'primary',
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
      return cards;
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
      const dom = document.getElementById('workbenchMsgTrend');
      if (!dom) { return; }
      // 错误态会把容器整块卸载并重建：旧 ECharts 实例仍指向脱离文档的节点，
      // 继续 setOption 会得到一张空白图。DOM 变了就先销毁再重建。
      if (this.charts.trend && this.charts.trend.getDom() !== dom) {
        this.charts.trend.dispose();
        this.charts.trend = null;
      }
      if (!this.charts.trend) {
        this.charts.trend = echarts.init(dom);
      }
      this.charts.trend.setOption({
        tooltip: { trigger: 'axis' },
        grid: { left: 40, right: 16, top: 24, bottom: 32 },
        xAxis: {
          type: 'category',
          data: this.trendLabels.map(function (x) { return x.slice(5); }),
          axisLabel: { color: tokenColor('--text-secondary') }
        },
        yAxis: { type: 'value', minInterval: 1, axisLabel: { color: tokenColor('--text-secondary') } },
        series: [{
          name: '消息量',
          type: 'line',
          smooth: true,
          areaStyle: { color: tokenColor('--brand-primary-soft') },
          data: this.trendValues,
          itemStyle: { color: tokenColor('--brand-primary') },
          lineStyle: { color: tokenColor('--brand-primary') }
        }]
      }, true);
    },
    resizeCharts() {
      if (this.charts.trend) { this.charts.trend.resize(); }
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
    window.addEventListener('resize', this.resizeCharts);
  },
  beforeDestroy() {
    window.removeEventListener('resize', this.resizeCharts);
    Object.keys(this.charts).forEach(function (id) {
      if (this.charts[id]) { this.charts[id].dispose(); }
    }.bind(this));
    this.charts = {};
  }
};
</script>

<style scoped>
.workbench {
  padding: 0;
  background-color: var(--bg-page);
  box-sizing: border-box;
}

/* 页头样式复用 App.vue 全局类（由 PageHeader 承载），这里不再重复定义 */

.updated-at {
  font-size: var(--font-caption);
  color: var(--text-muted);
}

.group-title {
  margin-bottom: var(--space-3);
  font-size: var(--font-h2);
  font-weight: 600;
  color: var(--text-primary);
}

.todo-row,
.action-row {
  margin-bottom: var(--space-5);
}

.task-card {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-4);
  background-color: var(--bg-card);
  border: 1px solid var(--border-base);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
  cursor: pointer;
  transition: border-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease;
}

.task-card:hover {
  border-color: var(--state-info-border);
  box-shadow: var(--shadow-floating);
  transform: translateY(-1px);
}

.task-card:focus-visible,
.quick-card:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.task-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: var(--radius-btn);
  font-size: var(--font-xl);
  background-color: var(--brand-primary-soft);
  color: var(--brand-primary);
}

.task-card.is-warning .task-icon {
  background-color: var(--color-warning-soft);
  color: var(--color-warning);
}

.task-card.is-info .task-icon {
  background-color: var(--state-info-bg);
  color: var(--state-info-text);
}

.task-card.is-danger .task-icon {
  background-color: var(--color-danger-soft);
  color: var(--color-danger);
}

.task-value {
  font-size: var(--font-kpi);
  font-weight: 700;
  line-height: 1.2;
  color: var(--text-primary);
}

.task-label {
  margin-top: 2px;
  font-size: var(--font-sm);
  font-weight: 600;
  color: var(--text-secondary);
}

.task-hint {
  font-size: var(--font-caption);
  color: var(--text-muted);
}

.quick-card {
  padding: var(--space-4);
  text-align: center;
  background-color: var(--bg-card);
  border: 1px solid var(--border-base);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
  cursor: pointer;
  transition: border-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease;
}

.quick-card:hover {
  border-color: var(--state-info-border);
  box-shadow: var(--shadow-floating);
  transform: translateY(-1px);
}

.quick-card i {
  font-size: var(--font-xl);
  color: var(--brand-primary);
}

.quick-title {
  margin-top: var(--space-2);
  font-size: var(--font-sm);
  font-weight: 600;
  color: var(--text-primary);
}

.quick-sub {
  margin-top: 2px;
  font-size: var(--font-caption);
  color: var(--text-muted);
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
  height: 220px;
}
</style>
