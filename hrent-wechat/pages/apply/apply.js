const app = getApp()
import api from '../../config/api'
import path from '../../config/path'
const auth = require('../../utils/auth')

const VIEW_STATUS = {
  0: '申请中', 1: '已通过', 2: '房东另选时间',
  3: '已拒绝', 4: '另选被拒', 5: '已结束', 6: '另选通过'
}
const RENT_STATUS = {
  0: '申请中', 1: '房东已通过', 2: '未通过',
  3: '押金已付', 4: '押金未付', 5: '已完成'
}

Page({
  data: {
    tab: 'view',
    list: [],
    isLandlord: false,
    loading: false,
    // [A-C2] 本页面此前只有「数据/空」两态：未登录时接口返回 code 600 被请求层 resolve，
    // 落到 list:[] 显示「暂无看房申请」，用户误以为没有申请记录（docs63 D-02 的漏网页面）。
    // 现在补齐四态：loading / needLogin / error / 真空态，模板对齐 pages/userInfo/renting。
    error: false,
    needLogin: false
  },

  onShow() {
    const user = wx.getStorageSync('loginData') || {}
    this.setData({ isLandlord: Number(user.role) === 1 })
    // [A-C2] 未登录直接进引导态，不发请求（发了也只会拿到登录态错误）
    if (!auth.hasLogin()) {
      this.setData({ list: [], loading: false, error: false, needLogin: true })
      return
    }
    this.setData({ needLogin: false })
    this.loadList()
  },

  switchTab(e) {
    const tab = e.currentTarget.dataset.tab
    if (tab === this.data.tab) return
    this.setData({ tab, list: [], error: false })
    this.loadList()
  },

  loadList() {
    if (this.data.loading) return
    this.setData({ loading: true, error: false, needLogin: false })
    const isView = this.data.tab === 'view'
    const url = isView ? path.path.findViewApplyPage : path.path.findRentApplyPage
    // findPage 的控制器已按角色过滤：租户只看本人申请，房东只看自己房源的申请。
    // 分页参数走 query，因为该接口用 request 构造 Page。
    api.post(url + '?pageNo=1&pageSize=20', {}).then(res => {
      // [A-C3] 兼容未迁移调用方：请求层现已 reject，此处判定保留无害
      if (auth.isAuthFail(res)) {
        this.setData({ list: [], loading: false, needLogin: true })
        return
      }
      const body = res.data || {}
      const list = (body.list || []).map(item => this.decorate(item, isView))
      this.setData({ list, loading: false, error: false })
    }).catch(err => {
      console.log('load apply failed', err)
      // [A-C2] 登录态失败与网络失败分开渲染，不再共用「暂无申请」
      if (auth.isAuthError(err)) {
        this.setData({ list: [], loading: false, error: false, needLogin: true })
        return
      }
      this.setData({ loading: false, error: true })
    })
  },

  retry() {
    this.loadList()
  },

  goLogin() {
    auth.goLogin()
  },

  toIndex() {
    wx.switchTab({ url: '/pages/index/index' })
  },

  decorate(item, isView) {
    const h = item.houseResource || {}
    const statusMap = isView ? VIEW_STATUS : RENT_STATUS
    const addr = [h.province, h.city, h.county, h.address].filter(Boolean).join('')
    let time = ''
    if (isView) {
      time = item.viewTime || item.viewTimeRe || '待房东确认'
    } else {
      const start = (item.startTime || '').slice(0, 10)
      const end = (item.endTime || '').slice(0, 10)
      time = start && end ? start + ' 至 ' + end : '未填写'
    }
    return Object.assign({}, item, {
      _title: (Number(h.rentType) === 0 ? '整租' : '合租') + ' · ' + (h.houseType || '房源'),
      _addr: addr || '地址待补充',
      _time: time,
      _status: statusMap[item.state] || '状态未知',
      // [UI-05] 三态状态卡各加一句解释，降低“看不懂状态”的咨询
      _statusTip: this.statusTip(item.state, isView),
      _gray: Number(item.state) !== 0
    })
  },

  statusTip(state, isView) {
    const s = Number(state)
    if (isView) {
      if (s === 0) return '等待房东回应，可随时取消'
      if (s === 1 || s === 6) return '房东已同意，按约定时间去看房即可'
      if (s === 2) return '房东想换个时间，等他确认新时段'
      if (s === 3 || s === 4) return '这次没约成，可重新预约其他时间'
      if (s === 5) return '看房已结束'
      return ''
    }
    if (s === 0) return '等待房东回应，可随时取消'
    if (s === 1) return '房东已通过，请与房东确认押金支付'
    if (s === 3 || s === 4) return '押金状态由房东登记，有疑问直接联系房东'
    if (s === 2) return '这次没申请上，可以看看其他房源'
    if (s === 5) return '租约已结束'
    return ''
  },

  cancel(e) {
    const id = e.currentTarget.dataset.id
    const isView = this.data.tab === 'view'
    wx.showModal({
      title: '取消申请',
      content: '确定取消这条申请吗？',
      success: res => {
        if (!res.confirm) return
        const url = isView ? path.path.deleteViewApply : path.path.deleteRentApply
        api.remove(url + '?id=' + id).then(res => {
          if (!(res.code === '200' || res.code === 200)) {
            throw new Error((res && res.message) || '取消失败')
          }
          wx.showToast({ title: '已取消', icon: 'success' })
          this.loadList()
        }).catch(err => {
          console.log(err)
          wx.showToast({ title: (err && err.message) || '取消失败', icon: 'none' })
        })
      }
    })
  },

  toHandleView() {
    wx.navigateTo({ url: './handle/handleViewApply' })
  },

  toHandleRent() {
    wx.navigateTo({ url: './handle/handleRentApply' })
  }
})

