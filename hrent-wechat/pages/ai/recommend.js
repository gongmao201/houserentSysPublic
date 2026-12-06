// pages/ai/recommend.js · AI 选房（设计文档 §4.4）
// 结构化表单优先 + 非流式接口 + 前端打字机（30ms/字），不做 enableChunked
const api = require('../../config/api')
const { path } = require('../../config/path')

const REGIONS = [
  { label: '不限', value: '' },
  { label: '高新区', value: '高新区' },
  { label: '锦江区', value: '锦江区' },
  { label: '武侯区', value: '武侯区' },
  { label: '成华区', value: '成华区' }
]

const BUDGETS = [
  { label: '≤1500', key: '150000' },
  { label: '≤2500', key: '250000' },
  { label: '≤3500', key: '350000' },
  { label: '不限', key: 'all' }
]

const ROOMS = [
  { label: '1居', key: '1' },
  { label: '2居', key: '2' },
  { label: '3居', key: '3' }
]

// value 用后端约定的英文标签码，展示用中文
const TAGS = [
  { label: '近地铁', value: 'metro' },
  { label: '可养宠', value: 'pet' },
  { label: '有电梯', value: 'elevator' },
  { label: '采光好', value: 'sunny' }
]

const TYPE_DELAY = 30

Page({
  data: {
    regions: REGIONS,
    budgets: BUDGETS,
    rooms: ROOMS,
    tags: TAGS.map((t) => Object.assign({ on: false }, t)),
    region: '',
    budgetKey: 'all',
    roomKey: 'all',
    query: '',
    loading: false,
    searched: false,
    cards: [],
    total: 0,
    hint: '',
    intentText: '',
    aiGenerated: true,
    skeletons: [1, 2, 3]
  },

  onShow() {
    // 房东/管理员没有 AI 选房 tab；若停留在此页（如刚切换账号）就退回首页
    const user = wx.getStorageSync('loginData') || {}
    const role = Number(user.role)
    if (role === 1 || role === 2) {
      wx.switchTab({ url: '/pages/index/index' })
      return
    }
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().sync('/pages/ai/recommend')
    }
  },

  onUnload() {
    this.stopType()
  },

  onHide() {
    this.stopType()
  },

  pickRegion(e) {
    this.setData({ region: e.currentTarget.dataset.value || '' })
  },

  pickBudget(e) {
    this.setData({ budgetKey: e.currentTarget.dataset.key || 'all' })
  },

  pickRoom(e) {
    const key = e.currentTarget.dataset.key || 'all'
    // 再点一次取消，避免用户选错了没法回退
    this.setData({ roomKey: this.data.roomKey === key ? 'all' : key })
  },

  toggleTag(e) {
    const value = e.currentTarget.dataset.value
    const tags = this.data.tags.map((t) => {
      if (t.value !== value) return t
      return Object.assign({}, t, { on: !t.on })
    })
    this.setData({ tags })
  },

  onQuery(e) {
    this.setData({ query: e.detail.value })
  },

  submit() {
    if (this.data.loading) return
    const d = this.data
    const filters = {}
    if (d.region) filters.region = d.region
    if (d.budgetKey !== 'all') filters.budgetMax = Number(d.budgetKey)
    if (d.roomKey !== 'all') filters.rooms = Number(d.roomKey)
    const tags = d.tags.filter((t) => t.on).map((t) => t.value)
    if (tags.length) filters.tags = tags

    this.stopType()
    this.setData({
      loading: true,
      searched: true,
      cards: [],
      total: 0,
      hint: '',
      intentText: ''
    })

    api
      .post(path.v2AiRecommend, {
        query: d.query || null,
        filters,
        pageNo: 1,
        pageSize: 10
      })
      .then((res) => {
        this.setData({ loading: false })
        if (!res || (res.code !== '200' && res.code !== 200)) {
          wx.showToast({ title: (res && res.message) || '推荐失败', icon: 'none' })
          return
        }
        const data = res.data || {}
        const list = data.list || []
        // [CMP-01] 跨线契约：后端返回 aiGenerated=true；
        // 字段缺失时前端默认按 AI 内容渲染角标（合规优先）
        const aiGenerated = data.aiGenerated !== false
        const cards = list.map((it) => {
          // [UI-10] 真实封面：接口给的 coverUrl / 图片列表首图；无图走统一占位
          const pics = it.picList || it.pics || []
          const raw = it.coverUrl || (pics[0] && (pics[0].url || pics[0])) || ''
          const cover = raw ? (/^https?:/.test(raw) ? raw : app.globalData.picLocal + raw) : ''
          return {
            id: it.houseId,
            title: it.title || '房源',
            price: Math.round(Number(it.priceFen || 0) / 100),
            score: Math.round(Number(it.score || 0) * 100),
            tags: it.hitTags || [],
            reason: it.reason || '',
            cover,
            text: '',
            done: false
          }
        })
        this.setData({
          cards,
          aiGenerated,
          total: data.total || 0,
          hint: res.message && res.message !== 'ok' ? res.message : '',
          intentText: this.describeIntent(data.intent)
        })
        this.typewrite()
      })
      .catch(() => {
        this.setData({ loading: false })
        wx.showToast({ title: '网络异常，请重试', icon: 'none' })
      })
  },

  describeIntent(intent) {
    if (!intent) return ''
    const parts = []
    if (intent.region) parts.push('区域：' + intent.region)
    if (intent.budgetMax) parts.push('预算：≤' + Math.round(intent.budgetMax / 100) + '元')
    if (intent.rooms) parts.push('户型：' + intent.rooms + '居')
    if (intent.tags && intent.tags.length) {
      const map = {}
      TAGS.forEach((t) => {
        map[t.value] = t.label
      })
      parts.push('偏好：' + intent.tags.map((t) => map[t] || t).join('、'))
    }
    return parts.join('　')
  },

  // 打字机：每 30ms 推一个字，所有卡片并行推进
  typewrite() {
    this.stopType()
    const cards = this.data.cards
    if (!cards.length) return
    let max = 0
    cards.forEach((c) => {
      if (c.reason.length > max) max = c.reason.length
    })
    let step = 0
    this.timer = setInterval(() => {
      step += 1
      const patch = {}
      let finished = true
      cards.forEach((c, idx) => {
        if (c.reason.length === 0) return
        if (step <= c.reason.length) {
          patch['cards[' + idx + '].text'] = c.reason.slice(0, step)
        }
        if (step >= c.reason.length) {
          if (!c.done) patch['cards[' + idx + '].done'] = true
        } else {
          finished = false
        }
      })
      this.setData(patch)
      if (finished || step >= max) this.stopType()
    }, TYPE_DELAY)
  },

  stopType() {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  },

  toHouse(e) {
    const ds = e.currentTarget.dataset
    const index = Number(ds.index)
    // 静默上报 CLICK，失败不影响跳转
    api
      .post(path.v2AiFeedback, {
        houseId: ds.id,
        action: 'CLICK',
        position: index + 1,
        query: this.data.query || null,
        mode: 'rule'
      })
      .catch(() => {})
    wx.navigateTo({ url: '../index/houseInfo/houseInfo?id=' + ds.id })
  }
})
