import api from '../../../config/api'
import path from '../../../config/path'
import themeColors from '../../../utils/theme-colors'

// 站内信中心（设计文档 §4.8）：逾期提醒 / 报修状态变更 / 退租确认
// 房东（role=1）额外展示待处理的看房申请、租房申请，可直接通过/拒绝
const TYPE_TEXT = { view: '看房申请', rent: '租房申请' }

Page({
  data: {
    list: [],
    loading: true,
    unread: 0,
    isLandlord: false,
    applies: [],
    applyLoading: false,
    // [UI-08] 拒绝原因弹窗（消息页内联审批同样必填原因）
    rejectVisible: false,
    rejectType: 'view',
    rejectId: '',
    rejectText: '',
    rejectSubmitting: false
  },

  onShow() {
    const user = wx.getStorageSync('loginData') || {}
    const isLandlord = Number(user.role) === 1
    this.setData({ isLandlord })

    // 自定义 tabBar：同步选中态
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().sync('/pages/userInfo/message/message')
    }

    this.loadList()
    if (isLandlord) this.loadApplies()
  },

  loadList() {
    if (this.data.loading === true && this.data.list.length) return
    api.post(path.path.findMessage, { pageNo: 1, pageSize: 20 }).then(res => {
      const body = res.data || {}
      const rows = body.list || []
      const list = rows.map(item => Object.assign({}, item, {
        _read: Number(item.state) === 1,
        _time: this.formatTime(item.createDate || item.createTime),
        open: false
      }))
      this.setData({
        list,
        loading: false,
        unread: list.filter(row => !row._read).length
      })
    }).catch(err => {
      console.log(err)
      this.setData({ list: [], loading: false, unread: 0 })
    })
  },

  // 房东：拉取待处理的看房申请与租房申请
  loadApplies() {
    this.setData({ applyLoading: true })
    const viewReq = api.post(path.path.findViewApplyPage + '?pageNo=1&pageSize=20', {}).catch(() => null)
    const rentReq = api.post(path.path.findRentApplyPage + '?pageNo=1&pageSize=20', {}).catch(() => null)
    Promise.all([viewReq, rentReq]).then(([view, rent]) => {
      const pending = (res, type) => {
        const rows = (res && res.data && res.data.list) || []
        return rows.filter(item => Number(item.state) === 0).map(item => this.mapApply(item, type))
      }
      const applies = pending(view, 'view').concat(pending(rent, 'rent'))
      applies.sort((a, b) => b._stamp - a._stamp)
      this.setData({ applies, applyLoading: false })
    }).catch(err => {
      console.log(err)
      this.setData({ applies: [], applyLoading: false })
    })
  },

  mapApply(item, type) {
    const h = item.houseResource || {}
    const addr = [h.province, h.city, h.county, h.address].filter(Boolean).join('')
    let time = '待确认'
    if (type === 'view') {
      time = item.viewTime || '待确认'
    } else {
      const start = (item.startTime || '').slice(0, 10)
      const end = (item.endTime || '').slice(0, 10)
      time = start && end ? start + ' 至 ' + end : '未填写'
    }
    const created = this.formatTime(item.createDate || item.createTime)
    return Object.assign({}, item, {
      _type: type,
      _typeText: TYPE_TEXT[type],
      _title: (Number(h.rentType) === 0 ? '整租' : '合租') + ' · ' + (h.houseType || '房源'),
      _addr: addr || '地址待补充',
      _time: time,
      _create: created ? '申请于 ' + created : '',
      _stamp: this.timeStamp(item.createDate || item.createTime)
    })
  },

  // iOS 不认 "2026-12-02 19:45:31"，统一转成 "2026/12/02 19:45:31"
  timeStamp(value) {
    if (!value) return 0
    const str = String(value).replace('T', ' ').replace(/-/g, '/').slice(0, 19)
    const stamp = new Date(str).getTime()
    return isNaN(stamp) ? 0 : stamp
  },

  // 房东审批：state=1 通过；拒绝必须填原因（[UI-08] 走自定义弹窗）
  handleApply(e) {
    const ds = e.currentTarget.dataset
    const type = ds.type
    const id = ds.id
    const state = Number(ds.state)
    if (state !== 1) {
      this.setData({ rejectVisible: true, rejectType: type, rejectId: id, rejectText: '' })
      return
    }
    wx.showModal({
      title: (TYPE_TEXT[type] || '申请') + '处理',
      content: '确定通过这条' + (TYPE_TEXT[type] || '申请') + '吗？',
      success: res => {
        if (!res.confirm) return
        // [P0-07] 租房申请改走独立审批端点；看房申请仍走 save（本期未改其状态机）
        const url = type === 'view'
          ? path.path.saveViewApply
          : path.path.approveRentApply + id + '/approve'
        api.post(url, type === 'view' ? { id, state } : {}).then(res2 => {
          if (!(res2.code === '200' || res2.code === 200)) {
            throw new Error((res2 && res2.message) || '操作失败')
          }
          wx.showToast({ title: '已通过', icon: 'success' })
          this.loadApplies()
        }).catch(err => {
          console.log(err)
          wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' })
        })
      }
    })
  },

  rejectInput(e) {
    this.setData({ rejectText: e.detail.value })
  },

  rejectCancel() {
    this.setData({ rejectVisible: false, rejectId: '', rejectText: '' })
  },

  rejectConfirm() {
    if (this.data.rejectSubmitting) return
    const reason = (this.data.rejectText || '').trim()
    if (!reason) {
      wx.showToast({ title: '请填写拒绝原因', icon: 'none' })
      return
    }
    if (reason.length > 100) {
      wx.showToast({ title: '拒绝原因不能超过 100 字', icon: 'none' })
      return
    }
    const type = this.data.rejectType
    const id = this.data.rejectId
    this.setData({ rejectSubmitting: true })
    // [UI-08] 跨线契约：view 走 save(state=3)+rejectReason；rent 走 {id}/reject+rejectReason
    const req = type === 'view'
      ? api.post(path.path.saveViewApply, { id, state: 3, rejectReason: reason })
      : api.post(path.path.rejectRentApply + id + '/reject', { rejectReason: reason })
    req.then(res2 => {
      this.setData({ rejectSubmitting: false })
      if (!(res2.code === '200' || res2.code === 200)) {
        throw new Error((res2 && res2.message) || '操作失败')
      }
      this.rejectCancel()
      wx.showToast({ title: '已拒绝', icon: 'success' })
      this.loadApplies()
    }).catch(err => {
      this.setData({ rejectSubmitting: false })
      console.log(err)
      wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' })
    })
  },

  formatTime(value) {
    if (!value) return ''
    return String(value).replace('T', ' ').slice(0, 16)
  },

  toggle(e) {
    const index = Number(e.currentTarget.dataset.index)
    const item = this.data.list[index]
    if (!item) return
    const list = this.data.list.map((row, i) => i === index
      ? Object.assign({}, row, { open: !row.open })
      : row)
    this.setData({ list })
    if (!item._read) this.markRead(item.id)
  },

  markRead(id) {
    api.post(path.path.changeMessage, { id: id, state: 1 }).then(res => {
      if (!(res.code === '200' || res.code === 200)) return
      const list = this.data.list.map(row => row.id === id
        ? Object.assign({}, row, { _read: true, state: 1 })
        : row)
      this.setData({
        list,
        unread: list.filter(row => !row._read).length
      })
    }).catch(err => console.log(err))
  },

  // [UI-06] 「···」更多操作弹层（删除），长按保留
  showMore(e) {
    const id = e.currentTarget.dataset.id
    wx.showActionSheet({
      itemList: ['删除这条消息'],
      success: res => {
        if (res.tapIndex === 0) this.removeById(id)
      }
    })
  },

  remove(e) {
    this.removeById(e.currentTarget.dataset.id)
  },

  removeById(id) {
    const self = this
    wx.showModal({
      title: '删除消息',
      content: '这条消息删除后不找回',
      confirmText: '删除',
      confirmColor: themeColors.colorDangerText,
      success(res) {
        if (!res.confirm) return
        api.remove('message/delete?id=' + id).then(res2 => {
          if (!(res2.code === '200' || res2.code === 200)) {
            throw new Error((res2 && res2.message) || '删除失败')
          }
          const list = self.data.list.filter(row => row.id !== id)
          self.setData({
            list,
            unread: list.filter(row => !row._read).length
          })
          wx.showToast({ title: '已删除', icon: 'success' })
        }).catch(err => {
          console.log(err)
          wx.showToast({ title: '删除失败', icon: 'none' })
        })
      }
    })
  },

  toApplyManage() {
    wx.navigateTo({ url: '/pages/apply/apply' })
  }
})
