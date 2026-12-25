// bill/list.js · 账单列表（设计文档 §4.6）
const api = require('../../config/api')
const path = require('../../config/path')
const auth = require('../../utils/auth')

const STATUS = {
  // [UI-D6] 状态 tag 面性小图标，颜色跟随 tag 文字色
  UNPAID: { text: '待缴', type: 'warning', icon: 'clock-o' },
  MARKED: { text: '待房东确认', type: 'primary', icon: 'chat-o' },
  PAID: { text: '已缴', type: 'success', icon: 'checked' },
  OVERDUE: { text: '逾期', type: 'danger', icon: 'warning' }
}

const TABS = [
  { label: '全部', value: '' },
  { label: '待缴', value: 'UNPAID' },
  { label: '待确认', value: 'MARKED' },
  { label: '已缴', value: 'PAID' }
]

const money = (fen) => {
  const v = (Number(fen) || 0) / 100
  return v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

const day = (s) => String(s || '').slice(0, 10)

Page({
  data: {
    tabs: TABS,
    active: '',
    bills: [],
    groups: [],
    loading: true,
    error: false,
    // [D-02] 未登录单独成态，不再显示「暂无账单」
    needLogin: false,
    loadedOnce: false,
    noMore: false,
    pageNo: 1,
    pageSize: 10
  },

  onLoad() {
    this.load(true)
  },

  onShow() {
    // [D-02] 从「我的」登录后返回：退出引导态并重拉（首屏因未登录被跳过，loadedOnce 还是 false）
    if (this.data.needLogin && auth.hasLogin()) {
      this.setData({ needLogin: false })
      this.load(true)
      return
    }
    if (this.data.loadedOnce) this.load(true)
  },

  onPullDownRefresh() {
    this.load(true, () => wx.stopPullDownRefresh())
  },

  onReachBottom() {
    if (!this.data.noMore && !this.data.loading && !this.data.needLogin) this.load(false)
  },

  goLogin() {
    auth.goLogin()
  },

  decorate(b) {
    const st = STATUS[b.billStatus] || { text: b.billStatus || '未知', type: 'default' }
    return Object.assign({}, b, {
      amountYuan: money(b.amountFen),
      paidYuan: money(b.paidFen),
      payableDateText: day(b.payableDate),
      statusText: st.text,
      statusIcon: st.icon,
      tagType: st.type
    })
  },

  groupize(bills) {
    const map = {}
    const groups = []
    bills.forEach((b) => {
      const key = b.period || '未分期'
      if (!map[key]) {
        map[key] = { period: key, total: 0, totalYuan: '0.00', list: [] }
        groups.push(map[key])
      }
      map[key].total += Number(b.amountFen) || 0
      map[key].list.push(b)
    })
    groups.forEach((g) => { g.totalYuan = money(g.total) })
    return groups
  },

  load(reset, done) {
    const pageNo = reset ? 1 : this.data.pageNo + 1
    // [D-02] 未登录不发请求，直接给登录引导
    if (!auth.hasLogin()) {
      this.setData({ loading: false, error: false, needLogin: true, bills: [], groups: [] })
      if (done) done()
      return
    }
    this.setData({ loading: true, error: false, needLogin: false })
    api.get(path.path.v2BillMine, {
      status: this.data.active,
      pageNo: pageNo,
      pageSize: this.data.pageSize
    }).then((res) => {
      // [D-02] 鉴权失效的返回体不能被解析成空账单
      if (auth.isAuthFail(res)) {
        this.setData({ loading: false, error: false, needLogin: true, bills: [], groups: [] })
        if (done) done()
        return
      }
      const body = (res && res.data) || {}
      const list = (body.list || []).map((b) => this.decorate(b))
      const bills = reset ? list : this.data.bills.concat(list)
      this.setData({
        bills: bills,
        groups: this.groupize(bills),
        pageNo: pageNo,
        noMore: bills.length >= (body.count || 0),
        loading: false,
        loadedOnce: true
      })
      if (done) done()
    }).catch((err) => {
      // [A-C3] 请求层已改 reject：登录态失效进 needLogin 引导，不能混进「加载失败」
      const needLogin = auth.isAuthError(err)
      this.setData({ loading: false, error: !needLogin, needLogin })
      if (done) done()
    })
  },

  retry() {
    this.load(true)
  },

  onTab(e) {
    const v = e.currentTarget.dataset.v || ''
    if (v === this.data.active) return
    this.setData({ active: v, bills: [], groups: [], pageNo: 1, noMore: false }, () => this.load(true))
  },

  toDetail(e) {
    wx.navigateTo({ url: '/pages/bill/detail?id=' + e.currentTarget.dataset.id })
  }
})
