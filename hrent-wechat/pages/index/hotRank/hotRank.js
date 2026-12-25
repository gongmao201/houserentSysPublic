// pages/index/hotRank/hotRank.js · 房源热度排行榜
// 数据源：GET api/v2/house/hot（后端权重：收藏×3 + 看房申请×2 + 租房申请×5）
// 用户排名：拉「我的收藏」与榜单求交，得到「我关注的房源上榜名次」——榜单是房源维度，
// 这是租客/房东能对号入座的最小口径，接口无需改动。
const api = require('../../../config/api')
// [A-C3] 需要 auth.isAuthError 区分「未登录」与「加载失败」
const auth = require('../../../utils/auth')
// path.js 导出的是 { path }，必须解构，否则 path.houseHot 为 undefined（api.get 里 indexOf 会炸）
const { path } = require('../../../config/path')
const app = getApp()

const LIMIT = 50

// 排序规则：热度为后端序，其余为本地排序（不改接口、不重复请求）
const SORTS = [
  { key: 'heat', label: '热度' },
  { key: 'priceAsc', label: '租金低→高' },
  { key: 'priceDesc', label: '租金高→低' },
  { key: 'areaDesc', label: '面积大→小' }
]

const money = (fen) => {
  const v = (Number(fen) || 0) / 100
  return v.toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

const unitPrice = (item) => {
  // 双单位价副单位：元/㎡/月；缺面积时返回空，不显示半截
  if (!item || !item.area) return ''
  const fen = item.moneyFen != null ? item.moneyFen : Math.round((item.money || 0) * 100)
  const y = fen / 100 / item.area
  const v = y >= 100 ? Math.round(y) : Math.round(y * 10) / 10
  return v + ' 元/㎡/月'
}

const hhmm = (d) => {
  const p = (n) => String(n).padStart(2, '0')
  return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds())
}

Page({
  data: {
    sorts: SORTS,
    sortKey: 'heat',
    list: [],
    weights: '',
    loading: true,
    error: false,
    needLogin: false,
    lastUpdated: '',
    // 用户排名：我关注的房源上榜情况
    myHits: [],
    myBest: 0,
    hasLogin: false
  },

  onLoad() {
    this.load()
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh())
  },

  // 刷新按钮与下拉刷新共用同一条链路，避免两套逻辑
  onRefresh() {
    if (this.data.loading) return
    this.load()
  },

  onSort(e) {
    const key = e.currentTarget.dataset.key
    if (key === this.data.sortKey) return
    this.setData({ sortKey: key })
    this.applySort(key)
  },

  load() {
    this.setData({ loading: true, error: false, needLogin: false })
    // 榜单与「我的收藏」并发：收藏失败不阻断榜单展示
    const hotReq = api.get(path.houseHot, { limit: LIMIT })
    const favReq = api.post(path.findCollectionHousePage, { pageNo: 1, pageSize: 50 }).catch(() => null)

    return Promise.all([hotReq, favReq])
      .then(([hot, fav]) => {
        // 600：未登录且自动重登失败；榜单接口需要身份，直接给出登录指引而不是空榜单
        if (hot && hot.code === 600) {
          this.setData({ loading: false, error: true, needLogin: true })
          return
        }
        const body = (hot && hot.data) || {}
        const rows = body.list || []
        const decorated = rows.map((it) => Object.assign({}, it, {
          cover: it.coverUrl ? app.globalData.fmtImg(it.coverUrl) : '',
          moneyYuan: money(it.moneyFen != null ? it.moneyFen : (it.money || 0) * 100),
          unitPrice: unitPrice(it),
          areaText: it.area ? it.area + '㎡' : '',
          typeText: it.houseTypeStr || '',
          heat: it.heatScore || 0,
          favCount: it.favoriteCount || 0,
          viewCount: it.viewApplyCount || 0,
          rentCount: it.rentApplyCount || 0
        }))

        // 我的收藏交集：只算上榜的，最多展示 3 条，避免抢榜单主视线
        const favList = (fav && fav.data && fav.data.list) || []
        const favSet = {}
        favList.forEach((f) => { favSet[f.id] = true })
        const hits = decorated.filter((it) => favSet[it.houseId]).slice(0, 3)

        this.setData({
          list: decorated,
          weights: body.weights || '',
          loading: false,
          error: false,
          lastUpdated: hhmm(new Date()),
          myHits: hits,
          myBest: hits.length ? hits[0].rank : 0,
          hasLogin: !!wx.getStorageSync('token')
        })
        // 原始榜单挂在实例上，不放进 data：排序时只重算 list，避免 50 条重复过序列化
        this._all = decorated
        this.applySort(this.data.sortKey)
      })
      .catch((err) => {
        console.error('[hotRank] load fail', err)
        // [A-C3] 请求层已改 reject：登录态失效给登录指引，其余才是错误态
        const needLogin = auth.isAuthError(err)
        this.setData({ loading: false, error: !needLogin, needLogin })
      })
  },

  // 本地排序：不请求后端，排序键只影响展示顺序
  applySort(key) {
    const all = (this._all || this.data.list || []).slice()
    if (key === 'priceAsc') all.sort((a, b) => (a.moneyFen || 0) - (b.moneyFen || 0))
    else if (key === 'priceDesc') all.sort((a, b) => (b.moneyFen || 0) - (a.moneyFen || 0))
    else if (key === 'areaDesc') all.sort((a, b) => (b.area || 0) - (a.area || 0))
    // heat：恢复后端序（rank 升序），避免上一次本地排序残留
    else all.sort((a, b) => (a.rank || 0) - (b.rank || 0))
    this.setData({ list: all })
  },

  toHouse(e) {
    const id = e.currentTarget.dataset.id
    wx.navigateTo({ url: '/pages/index/houseInfo/houseInfo?id=' + id })
  },

  retry() {
    this.load()
  }
})
