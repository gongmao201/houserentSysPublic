<template>
  <div class="message-center">
    <PageHeader title="消息中心" sub="系统通知、业务提醒与未读消息都在这里，可按时间粒度查看消息量变化">
      <template v-slot:actions>
        <el-button size="small" icon="el-icon-refresh" :loading="loading" @click="loadAll">刷新</el-button>
      </template>
    </PageHeader>

    <!-- 概览：未读 + 总量 + 分类 -->
    <el-row :gutter="16" class="kpi-row">
      <el-col :span="6">
        <div class="kpi-card">
          <div class="kpi-label">未读消息</div>
          <div class="kpi-value tabular-nums">{{ unreadCount }}</div>
          <div class="kpi-foot">点击未读即可标记为已读</div>
        </div>
      </el-col>
      <el-col :span="6">
        <div class="kpi-card">
          <div class="kpi-label">消息总量</div>
          <div class="kpi-value tabular-nums">{{ categoryTotal }}</div>
          <div class="kpi-foot">按类型统计的全部消息</div>
        </div>
      </el-col>
      <el-col :span="12">
        <div class="kpi-card kpi-card--wide">
          <div class="kpi-label">消息类型分布</div>
          <div class="category-row">
            <span
              v-for="c in categories"
              :key="c.category"
              class="category-chip"
              :title="c.category"
            >{{ categoryLabel(c.category) }} <b class="tabular-nums">{{ c.total }}</b></span>
            <span v-if="!categories.length" class="muted">暂无数据</span>
          </div>
        </div>
      </el-col>
    </el-row>

    <!-- 消息趋势 -->
    <div class="group-title">
      消息趋势
      <el-radio-group v-model="granularity" size="mini" class="granularity-switch">
        <el-radio-button v-for="g in granularities" :key="g.value" :label="g.value">{{ g.label }}</el-radio-button>
      </el-radio-group>
    </div>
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
        <div id="messageTrend" class="chart"></div>
      </ListState>
    </div>

    <!-- 消息列表 -->
    <div class="group-title">消息列表</div>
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
import echarts, { tokenColor } from '../utils/echarts';
import { v2 } from '../network/v2';
import { GRANULARITIES, defaultRange, formatBucketLabel, messageCategoryLabel } from '../utils/stats';
import ListState from '../components/ListState';
import PageHeader from '../components/common/PageHeader';

/**
 * 消息中心（独立页面）。
 *
 * 之前消息只有顶栏铃铛 + Init.vue 里的弹窗列表，没有趋势、也没有分类统计，
 * 消息一多就找不到重点。这里独立成页：未读/总量/类型分布 + 按粒度切换的趋势 + 列表。
 */
export default {
  name: 'MessageCenter',
  components: { ListState, PageHeader },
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
  methods: {
    categoryLabel: messageCategoryLabel,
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
      const dom = document.getElementById('messageTrend');
      if (!dom) { return; }
      // 错误态/空态会把容器整块卸载再重建：旧实例仍指向已脱离文档的节点，
      // 继续 setOption 页面看起来就是空白图。DOM 变了就重建实例。
      if (this.charts.trend && this.charts.trend.getDom() !== dom) {
        this.charts.trend.dispose();
        this.charts.trend = null;
      }
      if (!this.charts.trend) {
        this.charts.trend = echarts.init(dom);
      }
      const self = this;
      this.charts.trend.setOption({
        tooltip: {
          trigger: 'axis',
          formatter: function (params) {
            const p = params && params[0];
            if (!p) { return ''; }
            return p.name + '：' + p.value + ' 条';
          }
        },
        grid: { left: 40, right: 16, top: 24, bottom: 40 },
        xAxis: {
          type: 'category',
          data: this.trendLabels.map(function (x) { return formatBucketLabel(x, self.granularity); }),
          axisLabel: { color: tokenColor('--text-secondary'), rotate: this.granularity === 'hour' ? 0 : 30 }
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
.message-center {
  padding: 0;
  background-color: var(--bg-page);
  box-sizing: border-box;
}

/* 页头样式复用 App.vue 全局类（由 PageHeader 承载），这里不再重复定义 */

.group-title {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
  font-size: var(--font-h2);
  font-weight: 600;
  color: var(--text-primary);
}

.kpi-row {
  margin-bottom: var(--space-5);
}

.kpi-card {
  min-height: 104px;
  padding: var(--space-5);
  box-sizing: border-box;
  background-color: var(--bg-card);
  border: 1px solid var(--border-base);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
}

.kpi-card--wide {
  min-height: 104px;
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

.category-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-3);
}

.category-chip {
  padding: 4px 10px;
  font-size: var(--font-caption);
  color: var(--text-secondary);
  background-color: var(--bg-subtle);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-tag);
}

.chart-card {
  padding: var(--space-4);
  margin-bottom: var(--space-5);
  background-color: var(--bg-card);
  border: 1px solid var(--border-base);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
}

.chart {
  width: 100%;
  height: 240px;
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
