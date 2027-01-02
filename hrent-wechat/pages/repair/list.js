// repair/list.js · 报修列表（设计文档 §4.5）
const api = require('../../config/api')
const path = require('../../config/path')
const auth = require('../../utils/auth')
const themeColors = require('../../utils/theme-colors')

const STATUS = {
  // [UI-D6] 状态 tag 面性小图标，颜色跟随 tag 文字色
  CREATED: { text: '待处理', type: 'warning', icon: 'clock-o' },
  ACCEPTED: { text: '已接单', type: 'primary', icon: 'checked' },
  ON_SITE: { text: '维修中', type: 'primary', icon: 'tools' },
  COMPLETED: { text: '已完工', type: 'success', icon: 'chat-o' },
  ACCEPTED_BY_TENANT: { text: '已完成', type: 'success', icon: 'checked' },
  CANCELLED: { text: '已取消', type: 'default', icon: 'cross' }
}

const TYPE = {
  WATER: '水暖',
  ELECTRIC: '电路',
  DOOR_WINDOW: '门窗',
  APPLIANCE: '家电',
  OTHER: '其他'
}

// [UI-05] 五组 tab：全部 / 待处理 / 进行中(已接单+维修中) / 待验收 / 已完成
const TABS = [
  { label: '全部', value: '' },
  { label: '待处理', value: 'CREATED' },
  { label: '进行中', value: 'RUNNING', filter: ['ACCEPTED', 'ON_SITE'] },
  { label: '待验收', value: 'COMPLETED' },
  { label: '已完成', value: 'ACCEPTED_BY_TENANT' }
]

const dt = (s) => String(s || '').replace('T', ' ').slice(0, 16)

Page({
  data: {
    inverseColor: themeColors.textInverse,
    tabs: TABS,
    active: '',
    // [UI-05] 后端 mine 接口仅支持单状态；多状态 tab 拉全量后本地过滤
    tabValue: '',
    activeFilter: null,
    list: [],
    loading: true,
    error: false,
    // [D-02] 未登录单独成态，不再显示「暂无报修记录」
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

  decorate(r) {
    const st = STATUS[r.status] || { text: r.status || '未知', type: 'default' }
    return Object.assign({}, r, {
      typeText: TYPE[r.type] || r.type || '其他',
      statusText: st.text,
      statusIcon: st.icon,
      tagType: st.type,
      createText: dt(r.createTime),
      expectText: dt(r.expectTime),
      canCancel: r.status === 'CREATED',
      canConfirm: r.status === 'COMPLETED'
    })
  },

  load(reset, done) {
    const pageNo = reset ? 1 : this.data.pageNo + 1
    // [D-02] 未登录不发请求，直接给登录引导
    if (!auth.hasLogin()) {
      this.setData({ loading: false, error: false, needLogin: true, list: [] })
      if (done) done()
      return
    }
    this.setData({ loading: true, error: false, needLogin: false })
    api.get(path.path.v2RepairMine, {
      status: this.data.active,
      pageNo: pageNo,
      pageSize: this.data.pageSize
    }).then((res) => {
      // [D-02] 鉴权失效的返回体不能被解析成空工单
      if (auth.isAuthFail(res)) {
        this.setData({ loading: false, error: false, needLogin: true, list: [] })
        if (done) done()
        return
      }
      const body = (res && res.data) || {}
      let list = (body.list || []).map((r) => this.decorate(r))
      const filter = this.data.activeFilter
      if (filter) list = list.filter(r => filter.indexOf(r.status) > -1)
      const merged = reset ? list : this.data.list.concat(list)
      this.setData({
        list: merged,
        pageNo: pageNo,
        noMore: !filter && merged.length >= (body.count || 0),
        loading: false,
        loadedOnce: true
      })
      if (done) done()
    }).catch((err) => {
      // [A-C3] 登录态失效进 needLogin，与「加载失败」分开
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
    if (v === this.data.tabValue) return
    const tab = TABS.filter(t => t.value === v)[0] || {}
    this.setData({
      tabValue: v,
      active: tab.filter ? '' : v,
      activeFilter: tab.filter || null,
      list: [], pageNo: 1, noMore: false
    }, () => this.load(true))
  },

  toSubmit() {
    wx.navigateTo({ url: '/pages/repair/submit' })
  },

  cancel(e) {
    const id = e.currentTarget.dataset.id
    wx.showModal({
      title: '取消报修',
      content: '取消后不可恢复，确定取消这条报修吗？',
      success: (r) => {
        if (!r.confirm) return
        api.post(path.path.v2RepairAction + id + '/cancel', { reason: '租客主动取消' }).then((res) => {
          if (res && (res.code === '200' || res.code === 200)) {
            wx.showToast({ title: '已取消', icon: 'none' })
            this.load(true)
          } else {
            wx.showToast({ title: (res && res.message) || '取消失败', icon: 'none' })
          }
        }).catch(() => wx.showToast({ title: '网络异常', icon: 'none' }))
      }
    })
  },

  confirm(e) {
    const id = e.currentTarget.dataset.id
    wx.showModal({
      title: '确认验收',
      content: '确认维修已完成？验收后工单结束。',
      success: (r) => {
        if (!r.confirm) return
        api.post(path.path.v2RepairAction + id + '/confirm', {}).then((res) => {
          if (res && (res.code === '200' || res.code === 200)) {
            wx.showToast({ title: '已验收', icon: 'none' })
            this.load(true)
          } else {
            wx.showToast({ title: (res && res.message) || '操作失败', icon: 'none' })
          }
        }).catch(() => wx.showToast({ title: '网络异常', icon: 'none' }))
      }
    })
  }
})
