// pages/rating/list/list.js · 我的评价：列出已退租租约，租客在退租后 30 天内评价房源 / 房东
// 数据来自 GET /api/v2/lease/mine?status=TERMINATED（toVo 后 status 字段为 TERMINATED，不再回 statusCode）
const api = require('../../../config/api')
const { path } = require('../../../config/path')
const auth = require('../../../utils/auth')
const { $Toast } = require('../../../dist/base/index')

const WINDOW_DAYS = 30

const todayStr = () => {
  const d = new Date()
  const m = d.getMonth() + 1
  const day = d.getDate()
  return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day)
}

// 实际退租日 + 30 天：与 RatingService.submit 的窗口口径一致，仅用于前端提前提示
const deadlineOf = (actualEndDate) => {
  const parts = String(actualEndDate || '').slice(0, 10).split('-')
  if (parts.length !== 3) return ''
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
  if (isNaN(d.getTime())) return ''
  d.setDate(d.getDate() + WINDOW_DAYS)
  const m = d.getMonth() + 1
  const day = d.getDate()
  return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day)
}

Page({
  data: {
    list: [],
    total: 0,
    loading: true,
    error: false,
    needLogin: false
  },

  onShow() {
    if (!auth.hasLogin()) {
      this.setData({ list: [], total: 0, loading: false, error: false, needLogin: true })
      return
    }
    this.fetch()
  },

  onPullDownRefresh() {
    if (!auth.hasLogin()) {
      wx.stopPullDownRefresh()
      return
    }
    this.fetch()
    wx.stopPullDownRefresh()
  },

  fetch() {
    this.setData({ loading: true, error: false, needLogin: false })
    api.get(path.v2LeaseMine, { status: 'TERMINATED', pageNo: 1, pageSize: 50 }).then((res) => {
      // 鉴权失效时请求层可能 resolve 业务体，必须先于空列表判断
      if (auth.isAuthFail(res)) {
        this.setData({ list: [], total: 0, loading: false, needLogin: true })
        return
      }
      const body = (res && res.data) || {}
      const login = wx.getStorageSync('loginData') || {}
      const userId = login.id || ''
      const today = todayStr()
      const list = (body.list || []).map((g) => {
        const deadline = deadlineOf(g.actualEndDate)
        const isTenant = !!(userId && g.tenantId === userId)
        const expired = !!(deadline && today > deadline)
        return {
          id: g.id,
          houseId: g.houseId,
          landlordId: g.landlordId,
          _title: g.houseTitle || '房源',
          _landlord: g.landlordName || '房东',
          _period: (g.startDate || '') + ' 至 ' + (g.endDate || ''),
          _actualEnd: g.actualEndDate || '',
          _deadline: deadline,
          _expired: expired,
          // 评价资格：本人是租客 + 已有实际退租日 + 未过 30 天窗口（最终以后端校验为准）
          _canRate: isTenant && !!g.actualEndDate && !expired,
          _isTenant: isTenant
        }
      })
      this.setData({ list, total: body.total || list.length, loading: false, error: false })
    }).catch((err) => {
      console.error('[rating list] load fail', err)
      const needLogin = auth.isAuthError(err)
      this.setData({ list: [], total: 0, loading: false, needLogin, error: !needLogin })
    })
  },

  retry() {
    this.fetch()
  },

  goLogin() {
    auth.goLogin()
  },

  goRate(e) {
    const ds = e.currentTarget.dataset
    const item = this.data.list[ds.index]
    if (!item) return
    const type = ds.type === 'LANDLORD' ? 'LANDLORD' : 'HOUSE'
    const targetId = type === 'HOUSE' ? item.houseId : item.landlordId
    if (!targetId) {
      $Toast({ content: '缺少评价对象编号', icon: 'warning_fill' })
      return
    }
    const name = type === 'HOUSE' ? item._title : item._landlord
    wx.navigateTo({
      url: '/pages/rating/rate/rate?leaseId=' + encodeURIComponent(item.id) +
        '&targetType=' + type +
        '&targetId=' + encodeURIComponent(targetId) +
        '&name=' + encodeURIComponent(name)
    })
  }
})
