// index.js · 首页样板页（按设计文档 §4.1）
const app = getApp()
const api = require('../../config/api')
const path = require('../../config/path')

const DEFAULT_TAGS = ['全部', '近地铁', '可养宠', '精装', '新上']

Page({
  data: {
    tags: DEFAULT_TAGS,
    activeTag: '全部',
    houseList: [],
    loading: true,
    error: false,
    noMore: false,
    pageNo: 1,
    pageSize: 5,
    count: 0,
    // [P0-04] 标签过滤需要传 id（后端按 b.tag_id in (...) 匹配），这里维护 name -> id
    tagIdMap: {},
    isTenant: true,
    // [UI-D3] 运营 Banner（/pic/findAllJson），无数据整块隐藏
    banners: [],
    // [UI-D3] 搜索区下滑折叠吸顶
    collapsed: false
  },

  onLoad() {
    this.loadTags()
    this.loadHouses(true)
    this.loadBanners()
  },

  // [UI-D3] 页面滚动超过阈值时搜索区从 88rpx 折叠到 64rpx
  onPageScroll(e) {
    const collapsed = e.scrollTop > 80
    if (collapsed !== this.data.collapsed) {
      this.setData({ collapsed })
    }
  },

  loadBanners() {
    api.post(path.path.findAllPic, {}).then((res) => {
      const list = (res && res.data) || []
      const banners = list
        .filter((p) => p && p.url)
        .slice(0, 5)
        .map((p) => app.globalData.fmtImg(p.url))
      this.setData({ banners })
    }).catch(() => {
      // Banner 失败不影响主列表
    })
  },

  onShow() {
    // 房东/管理员不展示 AI 选房入口
    const user = wx.getStorageSync('loginData') || {}
    const role = Number(user.role)
    this.setData({ isTenant: role !== 1 && role !== 2 })
    // 自定义 tabBar：同步选中态，并按角色刷新可见 tab
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().sync('/pages/index/index')
    }
  },

  onPullDownRefresh() {
    this.loadHouses(true, () => wx.stopPullDownRefresh())
  },

  onReachBottom() {
    if (!this.data.noMore && !this.data.loading) {
      this.loadHouses(false)
    }
  },

  loadTags() {
    api.post(path.path.findAllTags, {}).then((res) => {
      const list = (res && res.data) || []
      const names = list.map((t) => t.name).filter(Boolean)
      if (names.length) {
        // [P0-04] 同时记录 id，点击标签时传 {id} 而不是裸字符串
        const map = {}
        list.forEach((t) => { if (t.name && t.id) map[t.name] = t.id })
        this.setData({ tags: ['全部'].concat(names.slice(0, 6)), tagIdMap: map })
      }
    }).catch(() => {
      // 标签接口失败不影响房源列表
    })
  },

  decorate(h) {
    const pic = h.picList && h.picList[0] && h.picList[0].url
    const tagNames = (h.tagList || []).map((t) => t.name).filter(Boolean)
    return Object.assign({}, h, {
      _cover: pic ? app.globalData.fmtImg(pic) : '',
      _address: [h.province, h.city, h.county, h.address].filter(Boolean).join(''),
      _sub: [h.rentType === 0 ? '整租' : '合租', h.houseType, h.area ? h.area + '㎡' : ''].filter(Boolean).join(' · '),
      _tags: tagNames.slice(0, 3),
      _isNew: !!(h.isNew || tagNames.indexOf('新上') >= 0)
    })
  },

  loadHouses(reset, done) {
    if (this.data.loading && !reset) return

    const pageNo = reset ? 1 : this.data.pageNo + 1
    // [P0-04] 传 [{id}] ，后端按 TagDto.id 参数化查询；无 id 的标签不参与过滤
    const activeId = this.data.activeTag === '全部' ? '' : this.data.tagIdMap[this.data.activeTag]
    const params = {
      pageNo: pageNo,
      pageSize: this.data.pageSize,
      tagList: activeId ? [{ id: activeId }] : []
    }
    this.setData({ loading: true, error: false })

    api.post(path.path.findHousePage, params).then((res) => {
      const body = (res && res.data) || {}
      const list = (body.list || []).map((h) => this.decorate(h))
      const merged = reset ? list : this.data.houseList.concat(list)
      // [P1-01] count 现在由服务端返回真实总数；兼容旧后端（count=0）时按「本页是否满页」判断
      const total = body.count || 0
      const noMore = total > 0
        ? merged.length >= total
        : list.length < this.data.pageSize
      this.setData({
        houseList: merged,
        pageNo: pageNo,
        count: total,
        noMore: noMore,
        loading: false
      })
      // 评分徽章：列表渲染后再批量补，失败不影响列表
      this.loadRatings(merged)
      if (done) done()
    }).catch(() => {
      this.setData({ loading: false, error: true })
      if (done) done()
    })
  },

  // [rating] 批量拉取当前列表的房源评分徽章：一次 GET，最多 50 个 id；未评价（reviewCount=0）不挂徽章
  loadRatings(list) {
    const ids = (list || []).map((h) => h && h.id).filter(Boolean).slice(-50)
    if (!ids.length) return
    api.get(path.path.ratingHouses, { ids: ids.join(',') }).then((res) => {
      const badges = (res && res.data) || []
      const map = {}
      badges.forEach((b) => { if (b && b.houseId) map[b.houseId] = b })
      let changed = false
      const houseList = this.data.houseList.map((h) => {
        const b = map[h.id]
        const count = Number(b && b.reviewCount) || 0
        const score = Number(b && b.displayScore)
        if (count <= 0 || !isFinite(score)) return h
        changed = true
        return Object.assign({}, h, { _rating: { score: score.toFixed(1), count: count } })
      })
      if (changed) this.setData({ houseList })
    }).catch(() => {
      // 未登录或接口不可用：仅不显示徽章，不打断首页
    })
  },

  onTagTap(e) {
    const tag = e.currentTarget.dataset.tag
    if (tag === this.data.activeTag) return
    this.setData({
      activeTag: tag,
      houseList: [],
      pageNo: 1,
      noMore: false
    }, () => this.loadHouses(true))
  },

  retry() {
    this.loadHouses(true)
  },

  toSearch() {
    wx.navigateTo({ url: 'search/search' })
  },

  toAI() {
    wx.switchTab({ url: '/pages/ai/recommend' })
  },

  // 房源热榜入口：排行榜是房源维度，租客与房东共用
  toHotRank() {
    wx.navigateTo({ url: 'hotRank/hotRank' })
  },

  toHouseInfo(e) {
    // [docs61-card] house-card 通过 triggerEvent('house', { id }) 抛事件
    const id = (e.detail && e.detail.id) || e.currentTarget.dataset.id
    if (!id) return
    wx.navigateTo({ url: 'houseInfo/houseInfo?id=' + id })
  }
})
