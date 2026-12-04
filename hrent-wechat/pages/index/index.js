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
    isTenant: true
  },

  onLoad() {
    this.loadTags()
    this.loadHouses(true)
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
      const names = ((res && res.data) || []).map((t) => t.name).filter(Boolean)
      if (names.length) {
        this.setData({ tags: ['全部'].concat(names.slice(0, 6)) })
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
    const params = {
      pageNo: pageNo,
      pageSize: this.data.pageSize,
      tagList: this.data.activeTag === '全部' ? [] : [this.data.activeTag]
    }
    this.setData({ loading: true, error: false })

    api.post(path.path.findHousePage, params).then((res) => {
      const body = (res && res.data) || {}
      const list = (body.list || []).map((h) => this.decorate(h))
      const merged = reset ? list : this.data.houseList.concat(list)
      this.setData({
        houseList: merged,
        pageNo: pageNo,
        count: body.count || 0,
        noMore: merged.length >= (body.count || 0),
        loading: false
      })
      if (done) done()
    }).catch(() => {
      this.setData({ loading: false, error: true })
      if (done) done()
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

  toHouseInfo(e) {
    wx.navigateTo({ url: 'houseInfo/houseInfo?id=' + e.currentTarget.dataset.id })
  }
})
