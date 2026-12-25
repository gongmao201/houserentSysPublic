// pages/contract/list/list.js · 我的合同列表
// 只列「与我有关」的合同：后端 /mine 已按 tenant_id / landlord_id 过滤（非管理员），
// 这里不做二次过滤，避免前端漏判把合同藏起来。
const api = require('../../../config/api')
// path.js 导出的是 { path }，必须解构，否则 path.contractMine 为 undefined
const { path } = require('../../../config/path')
const auth = require('../../../utils/auth')

const PAGE_SIZE = 10

// 状态展示口径与后端 NAMES 一致：DRAFT / PENDING_TENANT / PENDING_LANDLORD / PENDING_SIGN / SIGNED / CANCELLED
const STATUS = {
  DRAFT: { text: '草稿', type: 'default' },
  PENDING_TENANT: { text: '待租客确认', type: 'warning' },
  PENDING_LANDLORD: { text: '待房东确认', type: 'warning' },
  PENDING_SIGN: { text: '待签署', type: 'primary' },
  SIGNED: { text: '已签署', type: 'success' },
  CANCELLED: { text: '已取消', type: 'default' }
}

const money = (fen) => {
  const v = (Number(fen) || 0) / 100
  return v.toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

const day = (s) => String(s || '').slice(0, 10)

Page({
  data: {
    tabs: [],
    active: '',
    list: [],
    total: 0,
    loading: true,
    bottomLoading: false,
    error: false,
    needLogin: false,
    noMore: false,
    pageNo: 1,
    role: 0
  },

  onLoad() {
    // 「待我确认」按角色落到不同状态：房东看 PENDING_LANDLORD，租客看 PENDING_TENANT
    const login = wx.getStorageSync('loginData') || {}
    const role = Number(login.role || 0)
    const pending = role === 1 ? 'PENDING_LANDLORD' : 'PENDING_TENANT'
    this.setData({
      role,
      tabs: [
        { label: '全部', value: '' },
        { label: '待我确认', value: pending },
        { label: '待签署', value: 'PENDING_SIGN' },
        { label: '已签署', value: 'SIGNED' },
        { label: '已取消', value: 'CANCELLED' }
      ]
    })
    this.fetchList(true)
  },

  onShow() {
    // [D-02] 从「我的」登录后返回：退出引导态并重拉（首屏因未登录被跳过，_loaded 还是 false）
    if (this.data.needLogin && auth.hasLogin()) {
      this.setData({ needLogin: false, error: false })
      this.fetchList(true)
      return
    }
    // 详情页做完确认/签署/取消后返回，状态已变，必须重拉
    if (this._loaded) this.fetchList(true)
  },

  onPullDownRefresh() {
    // [D-04] fetchList 内部已 catch，这里再兜一层保证下拉动画一定停
    this.fetchList(true).then(
      () => wx.stopPullDownRefresh(),
      () => wx.stopPullDownRefresh()
    )
  },

  onReachBottom() {
    if (this.data.noMore || this.data.bottomLoading || this.data.loading || this.data.needLogin) return
    this.fetchList(false)
  },

  goLogin() {
    auth.goLogin()
  },

  onTab(e) {
    const v = e.currentTarget.dataset.v
    if (v === this.data.active) return
    this.setData({ active: v })
    this.fetchList(true)
  },

  fetchList(reset) {
    const pageNo = reset ? 1 : this.data.pageNo + 1
    if (reset) this.setData({ loading: true, error: false, needLogin: false, noMore: false })
    else this.setData({ bottomLoading: true })

    // [D-02] 未登录不发请求，直接给登录引导（合同必须登录才可见），并清掉退出前的残留列表
    if (!auth.hasLogin()) {
      this.setData({ loading: false, needLogin: true, list: [], total: 0, bottomLoading: false })
      return Promise.resolve()
    }

    return api.get(path.contractMine, {
      status: this.data.active || undefined,
      pageNo,
      pageSize: PAGE_SIZE
    })
      .then((res) => {
        // 600/401：未登录或令牌过期且自动重登失败，合同必须登录才可见
        if (auth.isAuthFail(res)) {
          this.setData({ loading: false, bottomLoading: false, error: false, needLogin: true, list: [], total: 0 })
          return
        }
        const body = (res && res.data) || {}
        const rows = body.list || []
        const decorated = rows.map((c) => this.decorate(c))
        const merged = reset ? decorated : this.data.list.concat(decorated)
        const total = body.count || merged.length

        this.setData({
          list: merged,
          total,
          pageNo,
          loading: false,
          bottomLoading: false,
          error: false,
          noMore: merged.length >= total
        })
        this._loaded = true
      })
      .catch((err) => {
        console.error('[contract list] load fail', err)
        // [A-C3] 请求层已改 reject：登录态失效走 needLogin，其余才是业务/网络失败
        const needLogin = auth.isAuthError(err)
        this.setData({ loading: false, bottomLoading: false, error: !needLogin, needLogin, list: reset ? [] : this.data.list })
      })
  },

  decorate(c) {
    const st = STATUS[c.status] || { text: c.status || '未知', type: 'default' }
    const login = wx.getStorageSync('loginData') || {}
    const uid = login.id == null ? '' : String(login.id)
    return Object.assign({}, c, {
      statusText: st.text,
      tagType: st.type,
      rentYuan: money(c.rentFen),
      depositYuan: money(c.depositFen),
      startText: day(c.startDate),
      endText: day(c.endDate),
      // 角色标识：同一份合同，租客与房东看到的措辞不同（统一字符串比较，避免类型不一致判错）
      sideText: uid && uid === String(c.tenantId == null ? '' : c.tenantId) ? '我是租客' : '我是房东',
      addressText: c.houseTitle || '房源已下架'
    })
  },

  toDetail(e) {
    const id = e.currentTarget.dataset.id
    wx.navigateTo({ url: '/pages/contract/detail/detail?id=' + id })
  },

  retry() {
    this.fetchList(true)
  },

  toHouse() {
    wx.switchTab({ url: '/pages/index/index' })
  }
})
