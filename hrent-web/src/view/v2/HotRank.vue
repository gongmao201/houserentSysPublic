<template>
  <div class="page">
    <PageHeader eyebrow="找房租房" title="房源热度榜" sub="热度 = 收藏×3 + 看房申请×2 + 租房申请×5，只统计已上架房源">
      <template v-slot:actions>
        <el-button size="small" icon="el-icon-refresh" @click="load">刷新</el-button>
      </template>
    </PageHeader>

    <ListState
      :loading="loading"
      :error="loadErr"
      :empty="!loading && !loadErr && list.length === 0"
      empty-text="暂无已上架房源，榜单为空"
      @retry="load"
    >
      <template slot="empty-action">
        <el-button type="primary" size="small" @click="$router.push('/houseManage')">去房源列表</el-button>
      </template>

      <!-- 前三名：大卡片，奖牌色 + 数据构成 -->
      <div v-if="top3.length" class="podium">
        <article
          v-for="row in top3"
          :key="row.houseId"
          class="podium-card"
          :class="'rank-' + row.rank"
          role="button"
          tabindex="0"
          :aria-label="'第 ' + row.rank + ' 名，查看房源详情：' + (row.address || '未填写地址')"
          @click="openDetail(row)"
          @keydown.enter.prevent="openDetail(row)"
          @keydown.space.prevent="openDetail(row)"
        >
          <span class="medal">{{ row.rank }}</span>
          <div class="podium-cover">
            <el-image v-if="row.coverUrl" :src="picUrl(row.coverUrl)" fit="cover" class="podium-img"></el-image>
            <div v-else class="podium-empty"><i class="el-icon-picture-outline"></i></div>
          </div>
          <div class="podium-body">
            <div class="podium-title" :title="row.address">{{ row.address || '未填写地址' }}</div>
            <div class="podium-region">{{ regionOf(row) }}</div>
            <div class="podium-price tabular-nums">¥{{ moneyOf(row) }}<small>/月</small></div>
            <div class="podium-stats">
              <span>收藏 <b class="tabular-nums">{{ row.favoriteCount || 0 }}</b></span>
              <span>看房 <b class="tabular-nums">{{ row.viewApplyCount || 0 }}</b></span>
              <span>申请 <b class="tabular-nums">{{ row.rentApplyCount || 0 }}</b></span>
            </div>
            <div class="heat-line">
              <span class="heat-label">热度</span>
              <el-progress :percentage="heatPercent(row)" :show-text="false" :stroke-width="6"></el-progress>
              <span class="heat-value tabular-nums">{{ row.heatScore || 0 }}</span>
            </div>
          </div>
        </article>
      </div>

      <!-- 四名以后：紧凑表格 -->
      <div v-if="rest.length" class="table-card">
        <el-table :data="rest" style="width: 100%" @row-click="openDetail">
          <el-table-column prop="rank" label="排名" width="70">
            <template v-slot="scope"><span class="rank-num tabular-nums">{{ scope.row.rank }}</span></template>
          </el-table-column>
          <el-table-column label="房源" min-width="240">
            <template v-slot="scope">
              <div class="row-title">{{ scope.row.address || '未填写地址' }}</div>
              <div class="row-sub">{{ regionOf(scope.row) }}</div>
            </template>
          </el-table-column>
          <el-table-column label="户型 / 面积" width="150">
            <template v-slot="scope">
              <span>{{ scope.row.houseTypeStr || '—' }}</span>
              <span class="row-sub"> · {{ scope.row.area ? scope.row.area + ' ㎡' : '—' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="租金(元/月)" width="120" align="right">
            <template v-slot="scope"><span class="tabular-nums">{{ moneyOf(scope.row) }}</span></template>
          </el-table-column>
          <el-table-column prop="favoriteCount" label="收藏" width="80" align="center"></el-table-column>
          <el-table-column prop="viewApplyCount" label="看房" width="80" align="center"></el-table-column>
          <el-table-column prop="rentApplyCount" label="申请" width="80" align="center"></el-table-column>
          <el-table-column label="热度" width="90" align="right">
            <template v-slot="scope"><b class="heat-text tabular-nums">{{ scope.row.heatScore || 0 }}</b></template>
          </el-table-column>
        </el-table>
      </div>

      <div class="weights-note">
        <i class="el-icon-info"></i>
        <span>统计口径：{{ weights }}；同分时收藏更多的房源优先。</span>
      </div>
    </ListState>

    <HouseDetailDrawer :visible.sync="drawerVisible" :house="current" :manage="false" />
  </div>
</template>

<script>
import PageHeader from '../../components/common/PageHeader';
import ListState from '../../components/ListState';
import HouseDetailDrawer from '../../components/HouseDetailDrawer';
import { base } from '../../config';
import { v2 } from '../../network/v2';

export default {
  name: 'HotRank',
  components: { PageHeader, ListState, HouseDetailDrawer },
  data() {
    return {
      loading: false,
      loadErr: null,
      list: [],
      weights: '收藏×3 + 看房申请×2 + 租房申请×5',
      current: null,
      drawerVisible: false
    };
  },
  computed: {
    top3() {
      return this.list.slice(0, 3);
    },
    rest() {
      return this.list.slice(3);
    },
    maxHeat() {
      return this.list.length ? Math.max.apply(null, this.list.map(function (r) { return Number(r.heatScore) || 0; })) : 0;
    }
  },
  mounted() {
    this.load();
  },
  methods: {
    load() {
      this.loading = true;
      this.loadErr = null;
      return v2.hotHouses(20).then(res => {
        const data = res || {};
        // 后端按热度排好序，但不一定回 rank 字段：缺了就按顺序补，
        // 否则前三名奖牌是灰的空圆、表格「排名」列整列空白
        const rows = data.list || [];
        this.list = rows.map(function (row, i) {
          const rank = Number(row.rank) > 0 ? Number(row.rank) : i + 1;
          return Object.assign({}, row, { rank: rank });
        });
        this.weights = data.weights || this.weights;
        this.loading = false;
      }).catch(err => {
        this.loadErr = err || new Error('热度榜获取失败');
        this.loading = false;
      });
    },
    heatPercent(row) {
      const max = this.maxHeat || 1;
      return Math.max(4, Math.round((Number(row.heatScore) || 0) / max * 100));
    },
    picUrl(url) {
      if (!url) { return ''; }
      if (/^http(s)?:\/\//.test(url)) { return url; }
      if (url.indexOf('/images/') === 0) { return base.baseUrl + url; }
      return base.picLocal + url;
    },
    moneyOf(row) {
      if (row.moneyFen !== null && row.moneyFen !== undefined) {
        return (Number(row.moneyFen) / 100).toFixed(2);
      }
      return row.money === null || row.money === undefined ? '—' : Number(row.money).toFixed(2);
    },
    regionOf(row) {
      return [row.province, row.city, row.county].filter(Boolean).join(' ') || '—';
    },
    openDetail(row) {
      // 热度榜返回的是精简行（houseId），补齐抽屉需要的 id / 图片字段
      this.current = {
        id: row.houseId,
        address: row.address,
        province: row.province,
        city: row.city,
        county: row.county,
        money: row.money,
        area: row.area,
        houseTypeStr: row.houseTypeStr,
        rentType: row.rentType,
        state: row.state,
        picList: row.coverUrl ? [{ url: row.coverUrl }] : []
      };
      this.drawerVisible = true;
    }
  }
};
</script>

<style scoped>
.podium {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-4);
  margin-bottom: var(--space-5);
}
.podium-card {
  position: relative;
  background: var(--bg-card);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-card);
  overflow: hidden;
  cursor: pointer;
  transition: box-shadow 0.18s ease, transform 0.18s ease;
}
.podium-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-lift);
}
/* 键盘焦点可见：卡片不是原生按钮，需要显式焦点环 */
.podium-card:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
.podium-card.rank-1 {
  /* [A-D1] 奖牌四色入 design/tokens.json 的 color.rank，构建期生成 --rank-* */
  border-color: var(--rank-gold-soft);
  box-shadow: 0 6px 18px var(--rank-gold-shadow);
}
.medal {
  position: absolute;
  top: var(--space-2);
  left: var(--space-2);
  z-index: 2;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-inverse);
  font-weight: 700;
  font-size: var(--font-sm);
  background: var(--rank-silver);
  box-shadow: var(--shadow-medal);
}
.rank-1 .medal { background: var(--rank-gold); }
.rank-2 .medal { background: var(--rank-silver); }
.rank-3 .medal { background: var(--rank-bronze); }
.podium-cover {
  height: 150px;
  background: var(--bg-subtle);
}
.podium-img {
  width: 100%;
  height: 100%;
  display: block;
}
.podium-empty {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  font-size: 28px;
}
.podium-body {
  padding: var(--space-3) var(--space-4) var(--space-4);
}
.podium-title {
  font-size: var(--font-body);
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.podium-region {
  margin-top: 2px;
  font-size: var(--font-caption);
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.podium-price {
  margin-top: var(--space-2);
  font-size: var(--font-xl);
  font-weight: 700;
  color: var(--text-primary);
}
.podium-price small {
  margin-left: 2px;
  font-size: var(--font-caption);
  font-weight: 400;
  color: var(--text-muted);
}
.podium-stats {
  margin-top: var(--space-2);
  display: flex;
  gap: var(--space-3);
  font-size: var(--font-caption);
  color: var(--text-secondary);
}
.podium-stats b {
  color: var(--text-primary);
}
.heat-line {
  margin-top: var(--space-3);
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.heat-label {
  font-size: var(--font-caption);
  color: var(--text-muted);
  white-space: nowrap;
}
.heat-line .el-progress {
  flex: 1;
}
.heat-value {
  min-width: 32px;
  text-align: right;
  font-size: var(--font-caption);
  font-weight: 600;
  color: var(--state-warning-text);
}
.table-card {
  background: var(--bg-card);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-card);
  padding: var(--space-2) var(--space-3);
}
.row-title {
  font-size: var(--font-table);
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.row-sub {
  font-size: var(--font-caption);
  color: var(--text-muted);
}
.rank-num {
  font-weight: 600;
  color: var(--text-secondary);
}
.heat-text {
  color: var(--state-warning-text);
}
.weights-note {
  margin-top: var(--space-3);
  display: flex;
  align-items: center;
  gap: var(--space-1);
  font-size: var(--font-caption);
  color: var(--text-muted);
}
@media (max-width: 1200px) {
  .podium {
    grid-template-columns: 1fr;
  }
}
</style>
