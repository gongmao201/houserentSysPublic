const app = getApp()
import api from '../../../config/api'
import path from '../../../config/path'

Page({
  data: {
    list: [],
    loading: false,
    picLocal: app.globalData.picLocal,
    // [UI-08] 拒绝原因弹窗：必填、≤100 字、带计数器
    rejectVisible: false,
    rejectId: '',
    rejectText: '',
    rejectSubmitting: false
  },

  onShow() {
    this.loadList()
  },

  loadList() {
    if (this.data.loading) return
    this.setData({ loading: true })
    api.post(path.path.findViewApplyPage + '?pageNo=1&pageSize=50', {}).then(res => {
      const body = res.data || {}
      const list = (body.list || []).filter(item => Number(item.state) === 0).map(item => {
        const h = item.houseResource || {}
        const addr = [h.province, h.city, h.county, h.address].filter(Boolean).join('')
        // [UI-09] 申请人显示姓名+脱敏电话（wechatGet 已回 name），不再用 openId 前缀
        const u = item.applyUser || {}
        const name = item.applyUserName || u.name || ''
        const phone = String(item.applyUserPhone || u.phone || '')
        const masked = phone.length >= 7 ? phone.slice(0, 3) + '****' + phone.slice(-4) : ''
        const user = name
          ? (masked ? name + ' · ' + masked : name)
          : (item.applyUserId ? String(item.applyUserId).slice(0, 8) + '…' : '租客')
        return Object.assign({}, item, {
          _title: (Number(h.rentType) === 0 ? '整租' : '合租') + ' · ' + (h.houseType || '房源'),
          _addr: addr || '地址待补充',
          _time: item.viewTime || '待确认',
          _user: user,
          // [UI-13] 无图置空，由 wxml 统一插画兜底
          _pic: h.picList && h.picList.length ? this.data.picLocal + h.picList[0].url : ''
        })
      })
      this.setData({ list, loading: false })
    }).catch(err => {
      console.log(err)
      this.setData({ list: [], loading: false })
    })
  },

  handle(e) {
    const id = e.currentTarget.dataset.id
    const state = Number(e.currentTarget.dataset.state)
    // [UI-08] 拒绝必须填原因，走自定义弹窗；通过保留原逻辑
    if (state === 3) {
      this.setData({ rejectVisible: true, rejectId: id, rejectText: '' })
      return
    }
    wx.showModal({
      title: '处理看房申请',
      content: '确定通过的这条看房申请吗？',
      success: res => {
        if (!res.confirm) return
        api.post(path.path.saveViewApply, { id, state }).then(res => {
          if (!(res.code === '200' || res.code === 200)) {
            throw new Error((res && res.message) || '操作失败')
          }
          wx.showToast({ title: '已通过', icon: 'success' })
          this.loadList()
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
    this.setData({ rejectSubmitting: true })
    // [UI-08] 跨线契约：拒绝走现有 save 路径（state=3 已拒绝），带 rejectReason
    api.post(path.path.saveViewApply, {
      id: this.data.rejectId,
      state: 3,
      rejectReason: reason
    }).then(res => {
      this.setData({ rejectSubmitting: false })
      if (!(res.code === '200' || res.code === 200)) {
        throw new Error((res && res.message) || '操作失败')
      }
      this.rejectCancel()
      wx.showToast({ title: '已拒绝', icon: 'success' })
      this.loadList()
    }).catch(err => {
      this.setData({ rejectSubmitting: false })
      console.log(err)
      wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' })
    })
  },

  toHouse(e) {
    const id = e.currentTarget.dataset.house
    if (id) wx.navigateTo({ url: '/pages/index/houseInfo/houseInfo?id=' + id })
  }
})

