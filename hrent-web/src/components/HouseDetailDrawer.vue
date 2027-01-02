<template>
  <el-drawer
    :visible="visible"
    size="560px"
    :before-close="handleClose"
    append-to-body
    custom-class="house-detail-drawer"
  >
    <div slot="title" class="drawer-title">
      <span class="drawer-title__main">{{ house ? (house.address || '房源详情') : '房源详情' }}</span>
      <span v-if="house" class="drawer-title__sub">{{ regionText }}</span>
    </div>

    <div v-if="house" class="drawer-body">
      <!-- 概览区：大图轮播 + 核心参数 -->
      <div class="overview">
        <el-carousel
          v-if="picList.length"
          height="240px"
          :indicator-position="picList.length > 1 ? 'inside' : 'none'"
          class="drawer-carousel"
        >
          <el-carousel-item v-for="(pic, i) in picList" :key="pic.url || i">
            <el-image :src="picUrl(pic.url)" fit="cover" class="carousel-image">
              <!-- [UI-P1-5] 加载期用同尺寸骨架屏，替换原来的纯白闪屏 -->
              <div slot="placeholder" class="img-skeleton"></div>
              <div slot="error" class="img-fallback"><i class="el-icon-picture-outline"></i></div>
            </el-image>
          </el-carousel-item>
        </el-carousel>
        <div v-else class="carousel-empty">
          <i class="el-icon-picture-outline"></i>
          <span>暂无房源图片</span>
        </div>

        <div class="price-row">
          <span class="price tabular-nums">¥ {{ moneyText }}</span>
          <span class="price-unit">元/月</span>
          <el-tag v-if="house.state === 0" type="warning" size="mini">审核中</el-tag>
          <el-tag v-else-if="house.state === 1" type="success" size="mini">已发布</el-tag>
          <el-tag v-else-if="house.state === 2" type="info" size="mini">已出租</el-tag>
        </div>

        <div class="meta-grid">
          <div class="meta-item"><span class="meta-label">户型</span><span>{{ house.houseTypeStr || '—' }}</span></div>
          <div class="meta-item"><span class="meta-label">面积</span><span>{{ house.area == null ? '—' : house.area + ' ㎡' }}</span></div>
          <div class="meta-item"><span class="meta-label">楼层</span><span>{{ house.floor == null ? '—' : house.floor + ' 层' }}</span></div>
          <div class="meta-item"><span class="meta-label">出租类型</span><span>{{ house.rentType == 0 ? '整租' : '合租' }}</span></div>
          <div class="meta-item"><span class="meta-label">修建时间</span><span>{{ house.buildTime || '—' }}</span></div>
          <div class="meta-item"><span class="meta-label">房东</span><span>{{ landlordName }}</span></div>
        </div>

        <div v-if="tagList.length" class="tag-row">
          <el-tag v-for="tag in tagList" :key="tag.id || tag.name" size="mini" class="tag-item">{{ tag.name }}</el-tag>
        </div>

        <p v-if="house.describe" class="describe">{{ house.describe }}</p>
      </div>

      <!-- 评分区：独立三态，失败不阻塞房源主信息 -->
      <div class="section">
        <div class="section-head">评分概况</div>
        <ListState
          :loading="ratingLoading"
          :error="ratingError"
          :empty="!ratingLoading && !ratingError && !summary"
          empty-text="评分暂不可用"
          :rows="3"
          @retry="loadRating"
        >
          <div v-if="summary">
            <el-alert
              v-if="summary.isNew"
              type="info"
              :closable="false"
              show-icon
              title="新上保护中（不足 3 条评价，隐藏低分展示）"
              class="isnew-alert"
            ></el-alert>
            <div class="score-row">
              <div class="score-main">
                <div class="score-value tabular-nums">{{ show(summary.displayScore) }}</div>
                <div class="score-label">综合展示分</div>
              </div>
              <div class="score-bars">
                <div class="bar-line">
                  <span class="bar-label">平台核验分</span>
                  <el-progress :percentage="percent(summary.officialScore)" :show-text="false"></el-progress>
                  <span class="bar-num tabular-nums">{{ show(summary.officialScore) }}</span>
                </div>
                <div class="bar-line">
                  <span class="bar-label">用户均分</span>
                  <el-progress :percentage="percent(summary.userScore)" :show-text="false"></el-progress>
                  <span class="bar-num tabular-nums">{{ show(summary.userScore) }}</span>
                </div>
                <div class="bar-line">
                  <span class="bar-label">有效评价数</span>
                  <span class="bar-num tabular-nums">{{ summary.reviewCount || 0 }}</span>
                </div>
              </div>
            </div>
            <div v-if="hasDimensions" ref="radar" class="radar chart-fill"></div>
          </div>
        </ListState>
      </div>

      <!-- 评价列表 -->
      <div class="section">
        <div class="section-head">租客评价（{{ reviews.length }}）</div>
        <el-table :data="reviews" size="mini" style="width: 100%" empty-text="暂无评价">
          <el-table-column prop="userName" label="用户" width="90" show-overflow-tooltip></el-table-column>
          <el-table-column prop="score" label="评分" width="64"></el-table-column>
          <el-table-column prop="content" label="内容" show-overflow-tooltip></el-table-column>
          <el-table-column prop="reply" label="房东回复" show-overflow-tooltip></el-table-column>
          <el-table-column prop="createdAt" label="时间" width="150"></el-table-column>
        </el-table>
      </div>
    </div>

    <!--
      Element UI 2.15 的 el-drawer 只有 title / 默认两个插槽，没有 footer 插槽：
      底部动作条必须放在默认插槽里（sticky 贴底），写 slot="footer" 会被静默丢弃。
    -->
    <div class="drawer-footer">
      <el-button @click="handleClose">关闭</el-button>
      <el-button
        v-if="house"
        :loading="favBusy"
        :icon="collected ? 'el-icon-star-on' : 'el-icon-star-off'"
        class="fav-btn"
        :class="{ 'fav-on': collected }"
        @click="toggleFavorite"
      >{{ collected ? '已收藏' : '收藏' }}</el-button>
      <template v-if="house && manage">
        <el-button @click="$emit('edit', house)">编辑房源</el-button>
        <el-button type="primary" @click="goAudit">平台核验</el-button>
      </template>
    </div>
  </el-drawer>
</template>

<script>
import { base } from '../config';
import { v2 } from '../network/v2';
import { HOUSE_DIMENSIONS, LANDLORD_DIMENSIONS } from '../constants/enums';
import { renderChart, disposeCharts } from '../utils/chart';
import ListState from './ListState';

export default {
  name: 'HouseDetailDrawer',
  components: { ListState },
  props: {
    visible: { type: Boolean, default: false },
    /**列表行数据：存量 findPage 已返回全部字段，抽屉不再额外请求详情接口 */
    house: { type: Object, default: null },
    /**管理动作（编辑/平台核验）：找房视角只看房源时传 false */
    manage: { type: Boolean, default: true }
  },
  data() {
    return {
      ratingLoading: false,
      ratingError: null,
      summary: null,
      reviews: [],
      // [docs65-2.0.0] 图表实例统一放这里，由 utils/chart.js 管理（原来自己 init/dispose）
      charts: {},
      collected: false,
      collectionId: '',
      favBusy: false
    };
  },
  computed: {
    picList() {
      return (this.house && this.house.picList) || [];
    },
    tagList() {
      return (this.house && this.house.tagList) || [];
    },
    regionText() {
      if (!this.house) { return ''; }
      return [this.house.province, this.house.city, this.house.county].filter(Boolean).join(' ');
    },
    landlordName() {
      return (this.house && this.house.createBy && this.house.createBy.name) || '—';
    },
    /**存量 money 是 Double 元，直接渲染，严禁 /100 */
    moneyText() {
      const m = this.house && this.house.money;
      if (m === null || m === undefined || m === '') { return '—'; }
      return Number(m).toFixed(2);
    },
    hasDimensions() {
      return !!(this.summary && this.summary.dimensions && Object.keys(this.summary.dimensions).length);
    }
  },
  watch: {
    visible: function (val) {
      if (val && this.house) {
        this.loadRating();
        this.loadFavorite();
      }
      if (!val) {
        this.disposeRadar();
      }
    },
    'house.id': function () {
      if (this.visible) {
        this.loadFavorite();
      }
    }
  },
  methods: {
    show(v) {
      return v === null || v === undefined ? '—' : Number(v).toFixed(1);
    },
    percent(v) {
      if (v === null || v === undefined) { return 0; }
      return Math.max(0, Math.min(100, Math.round(Number(v) / 5 * 100)));
    },
    picUrl(url) {
      if (!url) { return ''; }
      if (/^http(s)?:\/\//.test(url)) { return url; }
      if (String(url).indexOf('/images/') === 0) { return base.baseUrl + url; }
      return base.picLocal + url;
    },
    handleClose() {
      this.$emit('update:visible', false);
    },
    /**
     * 收藏态：collection/findPage 按 houseId 取本人那条记录。
     * 失败只当「未收藏」处理，不弹错误、不阻塞房源主信息。
     *
     * @param {boolean} keepState 收藏成功后回读记录 id 时传 true：
     *        不清空已置位的收藏态，避免按钮「已收藏 → 收藏」闪一下。
     * 这里走 noLoading：辅助查询不该在打开详情时整屏弹 Loading 遮罩。
     */
    loadFavorite(keepState) {
      const houseId = this.house && this.house.id;
      if (!keepState) {
        this.collected = false;
        this.collectionId = '';
      }
      if (!houseId) { return; }
      this.$network.findCollectionPage(
        { houseId: houseId, pageNo: 1, pageSize: 1 },
        { noLoading: true }
      ).then(res => {
        // 抽屉切换房源较快时，丢弃上一次请求的迟到结果
        if (!this.house || this.house.id !== houseId) { return; }
        const body = res && res.data;
        const row = body && body.list && body.list[0];
        if (row && row.houseId === houseId) {
          this.collected = true;
          this.collectionId = row.id;
        }
      }).catch(err => {
        // 收藏态属于辅助信息：降级为未收藏，但保留日志便于排查（不静默吞错）
        console.warn('[houseDetail] 收藏态获取失败', err);
      });
    },
    toggleFavorite() {
      const houseId = this.house && this.house.id;
      if (!houseId || this.favBusy) { return; }
      this.favBusy = true;
      if (this.collected && this.collectionId) {
        this.$network.deleteCollection({ id: this.collectionId }).then(res => {
          const body = res && res.data;
          if (body && String(body.code) === '200') {
            this.collected = false;
            this.collectionId = '';
            this.$message.success('已取消收藏');
          } else {
            this.$message.warning((body && body.message) || '取消收藏失败');
          }
        }).catch(() => {
          this.$message.error('取消收藏失败，请稍后重试');
        }).then(() => { this.favBusy = false; });
        return;
      }
      this.$network.saveCollection({ houseId: houseId }).then(res => {
        const body = res && res.data;
        if (body && String(body.code) === '200') {
          this.collected = true;
          this.$message.success('已收藏，可在「我的收藏」查看');
          // 后端 save 不回记录 id：回读一次拿到 collectionId，保证能取消。
          // keepState=true：回读期间保持「已收藏」态，避免按钮闪回未收藏。
          this.loadFavorite(true);
        } else {
          this.$message.warning((body && body.message) || '收藏失败');
        }
      }).catch(() => {
        this.$message.error('收藏失败，请稍后重试');
      }).then(() => { this.favBusy = false; });
    },
    goAudit() {
      const houseId = this.house && this.house.id;
      this.handleClose();
      this.$router.push({ path: '/ratingManage', query: { targetType: 'HOUSE', targetId: houseId } });
    },
    loadRating() {
      const houseId = this.house && this.house.id;
      if (!houseId) { return; }
      this.ratingLoading = true;
      this.ratingError = null;
      this.$store.dispatch('rating/fetch', houseId).then(res => {
        this.summary = res || null;
        this.reviews = (res && res.reviews) || [];
        this.ratingLoading = false;
        this.$nextTick(this.renderRadar);
      }).catch(err => {
        // 评分失败不阻塞房源主信息：只把评分区置为错误态
        this.summary = null;
        this.reviews = [];
        this.ratingError = err || new Error('评分暂不可用');
        this.ratingLoading = false;
      });
    },
    dimensionLabel(key) {
      return HOUSE_DIMENSIONS[key] || LANDLORD_DIMENSIONS[key] || key;
    },
    renderRadar() {
      if (!this.hasDimensions || !this.$refs.radar) { return; }
      const dims = this.summary.dimensions;
      const keys = Object.keys(dims);
      const indicator = keys.map(k => ({ name: this.dimensionLabel(k), max: 5 }));
      const values = keys.map(k => Number(dims[k]) || 0);
      // [docs65-2.0.0] 走统一出口：主题、0 宽高重试、抽屉重开后的 DOM 重建都由 renderChart 处理；
      // 不再自己 init，也不再写 itemStyle 硬编码色
      renderChart(this.$refs.radar, {
        tooltip: {},
        radar: { indicator: indicator, radius: '62%' },
        series: [{
          type: 'radar',
          data: [{ value: values, name: '评分维度' }],
          areaStyle: { opacity: 0.16 }
        }]
      }, this.charts, 'radar');
    },
    disposeRadar() {
      disposeCharts(this.charts);
    }
  },
  beforeDestroy() {
    this.disposeRadar();
  }
};
</script>

<style scoped>
.drawer-title {
  display: flex;
  flex-direction: column;
}
.drawer-title__main {
  font-size: var(--font-h2);
  font-weight: 600;
  color: var(--text-primary);
}
.drawer-title__sub {
  margin-top: var(--space-1);
  font-size: var(--font-caption);
  color: var(--text-muted);
}
/* 抽屉 body 的左右内边距由 element-overrides.css 统一给（2.15 默认没有），这里不再重复 */
.drawer-body {
  padding-bottom: 0;
}
/* 轮播是装饰性大图：收进内容区并裁圆角，避免顶到抽屉两边 */
.drawer-carousel {
  border-radius: var(--radius-card);
  overflow: hidden;
}
.carousel-image {
  width: 100%;
  height: 240px;
  display: block;
}
.carousel-empty {
  height: 240px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  background-color: var(--bg-subtle);
  color: var(--text-muted);
  border-radius: var(--radius-card);
}
.carousel-empty i {
  font-size: var(--font-kpi);
}
.price-row {
  margin-top: var(--space-4);
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
}
.price {
  font-size: var(--font-kpi);
  font-weight: 700;
  color: var(--text-primary);
}
.price-unit {
  font-size: var(--font-caption);
  color: var(--text-muted);
}
.meta-grid {
  margin-top: var(--space-4);
  display: grid;
  /* minmax(0,1fr)：允许列宽小于内容最小宽度，防止长文本把列撑宽、把右列推到抽屉边缘外 */
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-2) var(--space-4);
}
.meta-item {
  display: flex;
  gap: var(--space-2);
  min-width: 0;
  font-size: var(--font-body);
  color: var(--text-primary);
}
.meta-item > span:last-child {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.meta-label {
  color: var(--text-muted);
  min-width: 64px;
}
.tag-row {
  margin-top: var(--space-3);
}
.tag-item {
  margin-right: var(--space-2);
}
.describe {
  margin: var(--space-3) 0 0;
  font-size: var(--font-body);
  line-height: 22px;
  color: var(--text-secondary);
}
.section {
  margin-top: var(--space-5);
}
.section-head {
  margin-bottom: var(--space-3);
  font-size: var(--font-h2);
  font-weight: 600;
  color: var(--text-primary);
}
.isnew-alert {
  margin-bottom: var(--space-3);
}
.score-row {
  display: flex;
  align-items: center;
  gap: var(--space-5);
}
.score-main {
  text-align: center;
  min-width: 96px;
}
.score-value {
  font-size: var(--font-kpi);
  font-weight: 700;
  color: var(--text-primary);
  line-height: 36px;
}
.score-label {
  font-size: var(--font-caption);
  color: var(--text-muted);
}
.score-bars {
  flex: 1;
}
.bar-line {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
}
.bar-label {
  font-size: var(--font-caption);
  color: var(--text-secondary);
  min-width: 72px;
}
.bar-line .el-progress {
  flex: 1;
}
.bar-num {
  font-size: var(--font-caption);
  color: var(--text-primary);
  min-width: 32px;
  text-align: right;
  white-space: nowrap;
}
.radar {
  width: 100%;
  height: 260px;
  margin-top: var(--space-3);
}
/* 收藏态：金色描边 + 实心星，未收藏保持中性按钮 */
.fav-on,
.fav-on:hover,
.fav-on:focus {
  color: var(--state-warning-text);
  border-color: var(--state-warning-border);
  background-color: var(--state-warning-bg);
}
/* 动作条横向铺满抽屉（抵消 body 的左右内边距），按钮本身仍保持 20px 内缩 */
.drawer-footer {
  position: sticky;
  bottom: 0;
  margin: var(--space-4) calc(-1 * var(--space-5)) 0;
  padding: var(--space-3) var(--space-5) var(--space-4);
  background: var(--bg-card);
  border-top: 1px solid var(--border-light);
  display: flex;
  justify-content: flex-end;
  gap: var(--space-3);
}
</style>
