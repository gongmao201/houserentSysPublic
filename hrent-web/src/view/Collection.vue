<template>
  <div class="page">
    <PageHeader eyebrow="找房租房" title="我的收藏" sub="收藏过的房源都在这里，价格与上架状态实时同步">
      <template v-slot:actions>
        <el-button size="small" icon="el-icon-refresh" @click="load">刷新</el-button>
      </template>
    </PageHeader>

    <ListState
      :loading="loading"
      :error="loadErr"
      :empty="!loading && !loadErr && list.length === 0"
      empty-text="还没有收藏的房源"
      @retry="load"
    >
      <template slot="empty-action">
        <el-button type="primary" size="small" @click="$router.push('/houseManage')">去找房</el-button>
      </template>

      <div class="card-grid">
        <article
          v-for="item in list"
          :key="item.id"
          class="house-card"
          role="button"
          tabindex="0"
          :aria-label="'查看房源详情：' + (item.address || '未填写地址')"
          @click="openDetail(item)"
          @keydown.enter.prevent="openDetail(item)"
          @keydown.space.prevent="openDetail(item)"
        >
          <div class="cover">
            <el-image v-if="coverOf(item)" :src="coverOf(item)" fit="cover" class="cover-img"></el-image>
            <div v-else class="cover-empty">
              <i class="el-icon-picture-outline"></i>
              <span>暂无图片</span>
            </div>
            <span class="price-tag tabular-nums">¥{{ moneyOf(item) }}<small>/月</small></span>
          </div>

          <div class="card-body">
            <div class="card-title" :title="item.address">{{ item.address || '未填写地址' }}</div>
            <div class="card-region">{{ regionOf(item) }}</div>
            <div class="card-meta">
              <span>{{ item.houseTypeStr || '—' }}</span>
              <span>{{ item.area ? item.area + ' ㎡' : '—' }}</span>
              <span>{{ item.rentType === 0 ? '整租' : '合租' }}</span>
            </div>
            <div class="card-foot">
              <el-tag size="mini" :type="stateType(item.state)">{{ stateText(item.state) }}</el-tag>
              <div class="card-ops" @click.stop>
                <el-button type="text" size="mini" @click="openDetail(item)">详情</el-button>
                <el-button type="text" size="mini" class="danger-text" :loading="removingId === item.id" @click="remove(item)">取消收藏</el-button>
              </div>
            </div>
          </div>
        </article>
      </div>
    </ListState>

    <div v-if="count > pageSize" class="pager">
      <el-pagination
        background
        layout="total, prev, pager, next"
        :total="count"
        :page-size="pageSize"
        :current-page="pageNo"
        @current-change="changePage"
      ></el-pagination>
    </div>

    <HouseDetailDrawer :visible.sync="drawerVisible" :house="current" :manage="false" />
  </div>
</template>

<script>
import PageHeader from '../components/common/PageHeader';
import ListState from '../components/ListState';
import HouseDetailDrawer from '../components/HouseDetailDrawer';
import { base } from '../config';

export default {
  name: 'Collection',
  components: { PageHeader, ListState, HouseDetailDrawer },
  data() {
    return {
      loading: false,
      loadErr: null,
      list: [],
      count: 0,
      pageNo: 1,
      pageSize: 12,
      current: null,
      drawerVisible: false,
      removingId: ''
    };
  },
  mounted() {
    this.load();
  },
  methods: {
    load() {
      this.loading = true;
      this.loadErr = null;
      // 页面自带骨架屏，关掉全屏遮罩，避免翻页时整屏闪 Loading
      return this.$network
        .findCollectionHousePage({ pageNo: this.pageNo, pageSize: this.pageSize }, { noLoading: true })
        .then(res => {
          const body = res.data || {};
          if (String(body.code) !== '200') {
            this.loadErr = new Error(body.message || '收藏列表获取失败');
            return;
          }
          const page = body.data || {};
          this.list = page.list || [];
          // 后端已补同条件 count；为空时退回当前页条数，分页条不误导
          this.count = Number(page.count) || this.list.length;
          // 取消收藏或他端操作会让当前页越界：回到最后一页重取，避免停在空页
          const lastPage = Math.max(1, Math.ceil(this.count / this.pageSize));
          if (!this.list.length && this.pageNo > lastPage) {
            this.pageNo = lastPage;
            return this.load();
          }
        })
        .catch(err => {
          this.loadErr = err || new Error('收藏列表获取失败');
        })
        .then(() => {
          this.loading = false;
        });
    },
    changePage(no) {
      this.pageNo = no;
      this.load();
    },
    openDetail(item) {
      this.current = item;
      this.drawerVisible = true;
    },
    coverOf(item) {
      const pics = item.picList || [];
      // 审核中被替换成占位图的图片也照常展示，后端已处理 URL
      return pics.length ? this.picUrl(pics[0].url) : '';
    },
    picUrl(url) {
      if (!url) { return ''; }
      if (/^http(s)?:\/\//.test(url)) { return url; }
      if (url.indexOf('/images/') === 0) { return base.baseUrl + url; }
      return base.picLocal + url;
    },
    moneyOf(item) {
      if (item.moneyFen !== null && item.moneyFen !== undefined) {
        return (Number(item.moneyFen) / 100).toFixed(2);
      }
      const m = item.money;
      return m === null || m === undefined ? '—' : Number(m).toFixed(2);
    },
    regionOf(item) {
      return [item.province, item.city, item.county].filter(Boolean).join(' ') || '—';
    },
    stateText(state) {
      return { 0: '审核中', 1: '已上架', 2: '已出租' }[state] || '—';
    },
    stateType(state) {
      return { 0: 'warning', 1: 'success', 2: 'info' }[state] || 'info';
    },
    remove(item) {
      this.$confirm('取消收藏后，该房源将从「我的收藏」移除。', '取消收藏', {
        confirmButtonText: '取消收藏',
        cancelButtonText: '再想想',
        type: 'warning'
      }).then(() => {
        this.removingId = item.id;
        // 收藏记录 id 列表接口不回传，按 houseId 回查本人那一条（辅助查询，不弹全屏遮罩）
        return this.$network.findCollectionPage(
          { houseId: item.id, pageNo: 1, pageSize: 1 },
          { noLoading: true }
        ).then(res => {
          const body = res.data || {};
          if (String(body.code) !== '200') {
            throw new Error(body.message || '收藏记录查询失败');
          }
          const row = body.data && body.data.list && body.data.list[0];
          if (!row) {
            // 记录已不存在：按成功处理，刷新列表即可
            return null;
          }
          return this.$network.deleteCollection({ id: row.id }).then(del => {
            const delBody = del.data || {};
            if (String(delBody.code) !== '200') {
              throw new Error(delBody.message || '取消收藏失败');
            }
            return null;
          });
        });
      }).then(() => {
        this.$message.success('已取消收藏');
        // 删掉当前页最后一条时回退一页，避免停在空页
        if (this.list.length === 1 && this.pageNo > 1) {
          this.pageNo -= 1;
        }
        this.load();
      }).catch(err => {
        if (err === 'cancel' || err === 'close') { return; }
        this.$message.error((err && err.message) || '取消收藏失败');
      }).then(() => {
        this.removingId = '';
      });
    }
  }
};
</script>

<style scoped>
.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: var(--space-4);
}
.house-card {
  background: var(--bg-card);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-card);
  overflow: hidden;
  cursor: pointer;
  transition: box-shadow 0.18s ease, transform 0.18s ease;
}
.house-card:hover {
  box-shadow: var(--shadow-hover);
  transform: translateY(-2px);
}
/* 键盘焦点可见：卡片本身是 div，浏览器不会自动给 outline */
.house-card:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
.cover {
  position: relative;
  height: 156px;
  background: var(--bg-subtle);
}
.cover-img {
  width: 100%;
  height: 100%;
  display: block;
}
.cover-empty {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-1);
  color: var(--text-muted);
  font-size: var(--font-caption);
}
.cover-empty i {
  font-size: 28px;
}
.price-tag {
  position: absolute;
  left: var(--space-2);
  bottom: var(--space-2);
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--overlay-veil);
  color: var(--text-inverse);
  font-size: var(--font-sm);
  font-weight: 600;
}
.price-tag small {
  font-weight: 400;
  font-size: var(--font-caption);
  margin-left: 2px;
}
.card-body {
  padding: var(--space-3) var(--space-4) var(--space-4);
}
.card-title {
  font-size: var(--font-body);
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.card-region {
  margin-top: var(--space-1);
  font-size: var(--font-caption);
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.card-meta {
  margin-top: var(--space-2);
  display: flex;
  gap: var(--space-3);
  font-size: var(--font-caption);
  color: var(--text-secondary);
}
.card-foot {
  margin-top: var(--space-3);
  padding-top: var(--space-2);
  border-top: 1px solid var(--border-light);
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.card-ops {
  display: flex;
  align-items: center;
}
.danger-text {
  color: var(--state-danger-text);
}
.pager {
  margin-top: var(--space-5);
  display: flex;
  justify-content: flex-end;
}
</style>
