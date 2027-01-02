<template>
  <div class="message-center">
    <PageHeader eyebrow="站内消息" title="消息中心" sub="系统通知、业务提醒与未读消息都在这里，可按时间粒度查看消息量变化">
      <template v-slot:actions>
        <el-button size="small" icon="el-icon-refresh" :loading="loading" @click="loadAll">刷新</el-button>
      </template>
    </PageHeader>

    <!-- 概览：未读 + 总量 + 分类 -->
    <el-row :gutter="16" class="kpi-row">
      <el-col :span="6">
        <StatCard
          label="未读消息"
          :value="unreadCount"
          unit="条"
          icon="el-icon-bell"
          tone="warning"
          hint="点击未读即可标记为已读"
        />
      </el-col>
      <el-col :span="6">
        <StatCard
          label="消息总量"
          :value="categoryTotal"
          unit="条"
          icon="el-icon-message"
          tone="brand"
          hint="按类型统计的全部消息"
        />
      </el-col>
      <el-col :span="12">
        <div class="kpi-card surface">
          <div class="kpi-label">消息类型分布</div>
          <!-- 100% 堆叠横条：每段用 --chart-cat1..6，图例带数量（数据来自既有 stats/message/categories，不新增接口） -->
          <div v-if="categories.length" class="cat-bar" role="img" :aria-label="catBarLabel">
            <span
              v-for="(c, i) in categories"
              v-if="Number(c.total) > 0"
              :key="c.category"
              class="cat-bar__seg"
              :style="{ width: catPercent(c) + '%', backgroundColor: 'var(--chart-cat' + (i % 6 + 1) + ')' }"
              :title="categoryLabel(c.category) + '：' + c.total + ' 条（' + catPercent(c).toFixed(1) + '%）'"
            ></span>
          </div>
          <div class="cat-legend">
            <span v-for="(c, i) in categories" :key="c.category" class="cat-legend__item" :title="c.category">
              <i class="cat-legend__dot" :style="{ backgroundColor: 'var(--chart-cat' + (i % 6 + 1) + ')' }"></i>
              {{ categoryLabel(c.category) }} <b class="tabular-nums">{{ c.total }}</b>
            </span>
            <span v-if="!categories.length" class="muted">暂无数据</span>
          </div>
        </div>
      </el-col>
    </el-row>

    <!-- 消息趋势 -->
    <ChartCard
      title="消息趋势"
      sub="按所选时间粒度统计的消息条数"
      :height="260"
      :loading="trendLoading"
      :error="trendErr"
      :empty="!trendLoading && !trendErr && !trendLabels.length"
      empty-text="暂无消息数据"
      :rows="3"
      keep-content
      compact
      @retry="loadTrend"
    >
      <template v-slot:actions>
        <el-radio-group v-model="granularity" size="mini">
          <el-radio-button v-for="g in granularities" :key="g.value" :label="g.value">{{ g.label }}</el-radio-button>
        </el-radio-group>
      </template>
      <!-- 单点或全 0 的时间序列画折线没有意义（只有一根柱子 / 一条平线），降级成累计数字 + 点阵 -->
      <div v-if="trendDegraded" class="trend-degraded surface--inset">
        <div class="trend-degraded__main">
          <span class="trend-degraded__num tabular-nums">{{ trendTotal }}</span>
          <span class="trend-degraded__unit">条</span>
        </div>
        <p class="trend-degraded__label">所选区间累计消息</p>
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
      <div v-else id="messageTrend" class="chart-fill"></div>
    </ChartCard>

    <!-- 消息列表 -->
    <div class="section-head"><span class="section-head__title">消息列表</span></div>
    <el-card class="list-card" shadow="never">
      <el-radio-group v-model="state" size="small" class="state-switch" @change="loadList">
        <el-radio-button :label="0">未读</el-radio-button>
        <el-radio-button :label="1">已读</el-radio-button>
      </el-radio-group>

      <ListState
        :loading="loading"
        :error="loadErr"
        :empty="!loading && !loadErr && list.length === 0"
        :empty-text="state === 0 ? '没有未读消息' : '暂无已读消息'"
        :rows="4"
        @retry="loadList"
      >
        <div class="msg-list">
          <div
            v-for="item in list"
            :key="item.id"
            class="msg-item"
            :class="{ 'is-unread': item.state === 0, 'is-leaving': item._leaving }"
            :aria-label="(item.title || item.messageName || '系统消息') + '，' + (item.state === 0 ? '未读' : '已读')"
            @click="read(item)"
          >
            <div class="msg-head">
              <span class="msg-title">{{ item.title || item.messageName || '系统消息' }}</span>
              <span class="msg-time tabular-nums">{{ item.createDate }}</span>
            </div>
            <div class="msg-text">{{ item.text }}</div>
          </div>
        </div>
      </ListState>

      <el-pagination
        v-if="!loading && !loadErr && allMessages.length"
        style="margin-top: 12px"
        background
        layout="total, prev, pager, next"
        :total="allMessages.length"
        :page-size="page.pageSize"
        :current-page="page.pageNo"
        @current-change="onPageChange"
      ></el-pagination>
    </el-card>
  </div>
</template>

<script>
import { tokenColor } from '../utils/echarts';
import { renderChart, resizeCharts, disposeCharts } from '../utils/chart';
import { v2 } from '../network/v2';
import { GRANULARITIES, defaultRange, formatBucketLabel, messageCategoryLabel } from '../utils/stats';
import ListState from '../components/ListState';
import PageHeader from '../components/common/PageHeader';
import StatCard from '../components/common/StatCard';
import ChartCard from '../components/common/ChartCard';

/**
 * 消息中心（独立页面）。
 *
 * 之前消息只有顶栏铃铛 + Init.vue 里的弹窗列表，没有趋势、也没有分类统计，
 * 消息一多就找不到重点。这里独立成页：未读/总量/类型分布 + 按粒度切换的趋势 + 列表。
 */
export default {
  name: 'MessageCenter',
  components: { ListState, PageHeader, StatCard, ChartCard },
  data() {
    return {
      loading: false,
      loadErr: null,
      state: 0,
      list: [],
      allMessages: [],
      page: { pageNo: 1, pageSize: 10 },
      unreadCount: 0,
      categoryTotal: 0,
      categories: [],
      trendLoading: false,
      trendErr: null,
      trendLabels: [],
      trendValues: [],
      granularity: 'day',
      granularities: GRANULARITIES,
      charts: {}
    };
  },
  computed: {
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
        return '所选区间只有 1 个时间点，画不出趋势，这里给累计值。';
      }
      return '所选区间没有新增消息，点阵为空表示该时间点为 0。';
    },
    /** 分类占比用「各类之和」做分母，避免后端 total 与明细口径不一致时算出超过 100% */
    catSum() {
      return this.categories.reduce(function (sum, c) { return sum + (Number(c.total) || 0); }, 0);
    },
    catBarLabel() {
      const self = this;
      return this.categories
        .filter(function (c) { return Number(c.total) > 0; })
        .map(function (c) { return self.categoryLabel(c.category) + ' ' + c.total + ' 条'; })
        .join('，');
    }
  },
  methods: {
    categoryLabel: messageCategoryLabel,
    /** 分类占比（%）：分母用各类之和，接口 total 只用于「消息总量」卡 */
    catPercent(c) {
      if (!this.catSum) { return 0; }
      return Math.max(0, (Number(c.total) || 0) / this.catSum * 100);
    },
    loadAll() {
      this.loadCategories();
      this.loadTrend();
      this.loadList();
      this.loadUnreadCount();
    },
    /**未读数走存量接口（message/getNewCount），与顶栏铃铛口径一致 */
    loadUnreadCount() {
      const self = this;
      this.$network
        .getNewCount()
        .then(function (res) {
          self.unreadCount = (res && res.data && res.data.data) || 0;
        })
        .catch(function (err) {
          console.error('[messageCenter] 未读数获取失败', err);
        });
    },
    loadCategories() {
      const self = this;
      v2.statsMessageCategories()
        .then(function (res) {
          self.categories = (res && res.list) || [];
          self.categoryTotal = (res && res.total) || 0;
        })
        .catch(function (err) {
          console.error('[messageCenter] 消息分类统计失败', err);
        });
    },
    loadTrend() {
      this.trendLoading = true;
      this.trendErr = null;
      const self = this;
      v2.statsTrend({
        metric: 'message',
        granularity: this.granularity,
        range: defaultRange(this.granularity)
      })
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
    loadList() {
      this.loading = true;
      this.loadErr = null;
      const self = this;
      this.$network
        .findMessage({ state: this.state, pageNo: 1, pageSize: 1000 })
        .then(function (res) {
          const body = res.data || {};
          if (body.code != '200') {
            throw new Error(body.message || '消息获取失败');
          }
          self.allMessages = (body.data && body.data.list) || [];
          self.applyPage();
        })
        .catch(function (err) {
          self.loadErr = err;
        })
        .then(function () {
          self.loading = false;
        });
    },
    applyPage() {
      const size = this.page.pageSize > 0 ? this.page.pageSize : 10;
      const maxPage = Math.max(1, Math.ceil(this.allMessages.length / size));
      if (this.page.pageNo > maxPage) {
        this.page.pageNo = maxPage;
      }
      const start = (this.page.pageNo - 1) * size;
      this.list = this.allMessages.slice(start, start + size);
    },
    onPageChange(val) {
      this.page.pageNo = val;
      this.applyPage();
    },
    /**
     * 点开未读消息即标记已读。
     *
     * 乐观更新：先播 240ms 收起动画、从未读列表移出、未读数 -1；
     * 请求失败再把这条按原下标插回原位、未读数补回并提示，
     * 避免「点一下等一秒列表才动」。已读消息与动画中的条目直接忽略。
     */
    read(item) {
      if (item.state !== 0 || item._leaving) {
        return;
      }
      const self = this;
      const originIndex = this.allMessages.findIndex(function (m) { return m.id === item.id; });

      this.$set(item, '_leaving', true);
      this.unreadCount = Math.max(0, this.unreadCount - 1);

      const removeFromList = function () {
        // 用「当前」筛选态而不是点击时的快照：240ms 内切到已读页会重新拉列表，
        // 此时再按旧快照删除，会把刚出现在已读列表里的同一条消息误删。
        if (self.state !== 0) { return; }
        const index = self.allMessages.findIndex(function (m) { return m.id === item.id; });
        if (index > -1) {
          self.allMessages.splice(index, 1);
          self.applyPage();
        }
      };

      // 与 .msg-item.is-leaving 的 animation-duration 保持一致
      const timer = setTimeout(removeFromList, 240);

      this.$network.changeMessage({ id: item.id, state: 1 })
        .then(function (res) {
          const body = (res && res.data) || {};
          if (body.code != '200') {
            throw new Error(body.message || '标记已读失败');
          }
          item.state = 1;
        })
        .catch(function (err) {
          clearTimeout(timer);
          self.$set(item, '_leaving', false);
          self.unreadCount = self.unreadCount + 1;
          // 回滚：按下标放回原位，列表位置与未读数都回到点击前。
          // 只回填未读页：已读页重新拉过列表，这条在后端仍是未读，本就不该出现。
          const exist = self.allMessages.some(function (m) { return m.id === item.id; });
          if (self.state === 0 && !exist) {
            const at = originIndex > -1 ? originIndex : self.allMessages.length;
            self.allMessages.splice(at, 0, item);
            self.applyPage();
          }
          self.$message.error((err && err.message) || '标记已读失败，请重试');
        });
    },
    renderTrend() {
      if (this.trendDegraded) { return; }
      const dom = document.getElementById('messageTrend');
      if (!dom) { return; }
      const self = this;
      // [docs65-2.0.0] 走统一出口：主题、0 宽高重试、DOM 重建后先 dispose 都在 renderChart 里；
      // 不再启用平滑曲线（稀疏数据上的平滑曲线会画出并不存在的趋势），颜色交给主题
      renderChart(dom, {
        tooltip: {
          trigger: 'axis',
          formatter: function (params) {
            const p = params && params[0];
            if (!p) { return ''; }
            return p.name + '：' + p.value + ' 条';
          }
        },
        grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: this.trendLabels.map(function (x) { return formatBucketLabel(x, self.granularity); }),
          axisLabel: { rotate: this.granularity === 'hour' ? 0 : 30 }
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
    onResize() {
      resizeCharts(this.charts);
    }
  },
  created() {
    // [docs61-2.3] 工作台待办深链 ?state=0：0 未读 / 1 已读（默认已是未读）
    const q = (this.$route && this.$route.query) || {};
    if (q.state === '1') {
      this.state = 1;
    }
  },
  watch: {
    granularity: function () {
      this.loadTrend();
    }
  },
  mounted() {
    this.loadAll();
    window.addEventListener('resize', this.onResize);
  },
  beforeDestroy() {
    window.removeEventListener('resize', this.onResize);
    disposeCharts(this.charts);
  }
};
</script>

<style scoped>
.message-center {
  padding: 0;
  background-color: var(--bg-page);
  box-sizing: border-box;
}

/* 页头样式复用 App.vue 全局类（由 PageHeader 承载），这里不再重复定义 */

/* [docs65-2.0.0] 本地 .group-title / .kpi-value / .kpi-foot / .category-row / .category-chip /
   .chart-card / .chart 已删除：分组标题用 ui.css 的 .section-head，指标卡用 StatCard，
   趋势图用 ChartCard（画布高度由组件行内 style 设定，slot 内容拿不到本页 scopeId）。 */

.kpi-row {
  margin-bottom: var(--space-5);
}

/* 类型分布卡：表面交给全局 .surface，这里只留内边距与最小高度（与 StatCard 等高） */
.kpi-card {
  min-height: 104px;
  padding: var(--space-5);
  box-sizing: border-box;
}

.kpi-label {
  font-size: var(--font-caption);
  color: var(--text-secondary);
}

/* 100% 堆叠横条：每段颜色由行内 var(--chart-catN) 给，不写色值字面量 */
.cat-bar {
  display: flex;
  height: 10px;
  margin-top: var(--space-3);
  border-radius: var(--radius-pill);
  background-color: var(--bg-subtle);
  overflow: hidden;
}

.cat-bar__seg {
  height: 100%;
  min-width: 2px;
}

.cat-legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-3);
  margin-top: var(--space-3);
}

.cat-legend__item {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  font-size: var(--font-caption);
  color: var(--text-secondary);
}

.cat-legend__dot {
  flex: 0 0 auto;
  width: 8px;
  height: 8px;
  border-radius: var(--radius-pill);
}

/* 单点 / 全 0 趋势降级块（与 Workbench 同一套样式） */
.trend-degraded {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  height: 100%;
  padding: var(--space-4);
  box-sizing: border-box;
  text-align: center;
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

.list-card {
  border-color: var(--border-base);
}

.state-switch {
  margin-bottom: var(--space-3);
}

.msg-list {
  max-height: 520px;
  overflow-y: auto;
}

.msg-item {
  padding: var(--space-3) var(--space-4);
  border-bottom: 1px solid var(--border-light);
  cursor: pointer;
}

/* 标记已读后的收起动画：塌高度 + 淡出，结束后由 read() 从数据里移除 */
.msg-item.is-leaving {
  overflow: hidden;
  pointer-events: none;
  animation: msg-item-collapse 0.24s ease forwards;
}

@keyframes msg-item-collapse {
  from {
    max-height: 320px;
    padding-top: var(--space-3);
    padding-bottom: var(--space-3);
    opacity: 1;
  }
  to {
    max-height: 0;
    padding-top: 0;
    padding-bottom: 0;
    border-color: transparent;
    opacity: 0;
  }
}

/* 尊重系统「减少动态效果」：直接消失，不做位移与淡出 */
@media (prefers-reduced-motion: reduce) {
  .msg-item.is-leaving {
    animation-duration: 0.01ms;
  }
}

.msg-item:hover {
  background-color: var(--bg-hover);
}

.msg-item.is-unread .msg-title {
  color: var(--brand-primary);
}

.msg-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
}

.msg-title {
  font-size: var(--font-sm);
  font-weight: 600;
  color: var(--text-primary);
}

.msg-time {
  flex: 0 0 auto;
  font-size: var(--font-caption);
  color: var(--text-muted);
}

.msg-text {
  margin-top: 4px;
  font-size: var(--font-sm);
  line-height: 1.7;
  color: var(--text-secondary);
}

.muted {
  font-size: var(--font-caption);
  color: var(--text-muted);
}
</style>
