// repair/submit.js · 报修提交（设计文档 §4.5）
const api = require('../../config/api')
const path = require('../../config/path')
const auth = require('../../utils/auth')
const app = getApp()

const TYPES = [
  { value: 'WATER', label: '水暖' },
  { value: 'ELECTRIC', label: '电路' },
  { value: 'DOOR_WINDOW', label: '门窗' },
  { value: 'APPLIANCE', label: '家电' },
  { value: 'OTHER', label: '其他' }
]

const MAX_IMAGES = 3
const ONE_MB = 1024 * 1024

const newKey = () => 'repair-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8)

Page({
  data: {
    types: TYPES,
    typeValue: 'WATER',
    description: '',
    descLen: 0,
    images: [],
    leases: [],
    leaseTitles: [],
    leaseIndex: 0,
    houseTitle: '',
    expectDate: '',
    expectClock: '',
    loadingLease: true,
    // [D-03] 无生效租约、未登录、租约加载失败各自单独成态，表单不进这些分支就不渲染
    noLease: false,
    needLogin: false,
    leaseError: false,
    submitting: false,
    idemKey: ''
  },

  onLoad(opts) {
    this.setData({ idemKey: newKey() })
    this._preferHouseId = (opts && opts.houseId) || ''
    this.loadLeases(this._preferHouseId)
  },

  loadLeases(preferHouseId) {
    // [D-02] 未登录先给登录引导，不展示可填的报修表单
    if (!auth.hasLogin()) {
      this.setData({
        loadingLease: false, needLogin: true, noLease: false, leaseError: false,
        leases: [], leaseTitles: [], houseTitle: ''
      })
      return
    }
    this.setData({ loadingLease: true, needLogin: false, noLease: false, leaseError: false })
    api.get(path.path.v2LeaseMine, { status: 'ACTIVE', pageNo: 1, pageSize: 20 }).then((res) => {
      if (auth.isAuthFail(res)) {
        this.setData({
          loadingLease: false, needLogin: true, leases: [], leaseTitles: [], houseTitle: ''
        })
        return
      }
      const body = (res && res.data) || {}
      const list = (body.list || []).filter((l) => l.status === 'ACTIVE')
      let index = 0
      if (preferHouseId) {
        const hit = list.findIndex((l) => l.houseId === preferHouseId)
        if (hit >= 0) index = hit
      }
      this.setData({
        leases: list,
        leaseTitles: list.map((l) => l.houseTitle || l.houseId),
        leaseIndex: index,
        houseTitle: list[index] ? (list[index].houseTitle || '') : '',
        loadingLease: false,
        // [D-03] 没有生效租约直接进空态：原来表单照常可填，点提交才提示「暂无生效租约」
        noLease: list.length === 0
      })
    }).catch((err) => {
      // [A-C3] 登录态失效给登录引导，别让用户以为「没有租约」
      if (auth.isAuthError(err)) {
        this.setData({
          loadingLease: false, needLogin: true, leaseError: false, noLease: false,
          leases: [], leaseTitles: [], houseTitle: ''
        })
        return
      }
      // [D-04] 拉取失败不能等同于「没有租约」，给可重试的错误态
      this.setData({ loadingLease: false, leaseError: true, noLease: false })
    })
  },

  onShow() {
    // [D-03] 去「我的」登录后返回本页：页面还在栈里不会重新 onLoad，需要自己补一次租约拉取
    if (this.data.needLogin && auth.hasLogin()) this.loadLeases(this._preferHouseId)
  },

  goLogin() {
    auth.goLogin()
  },

  // 空态引导：先看租约状态（申请通过并签约后才会出现生效租约）
  toLease() {
    wx.navigateTo({ url: '/pages/userInfo/renting/renting' })
  },

  retryLease() {
    this.loadLeases(this._preferHouseId)
  },

  onLeaseChange(e) {
    const i = Number(e.detail.value) || 0
    const lease = this.data.leases[i]
    this.setData({ leaseIndex: i, houseTitle: lease ? (lease.houseTitle || '') : '' })
  },

  onTypeTap(e) {
    this.setData({ typeValue: e.currentTarget.dataset.v })
  },

  onDescInput(e) {
    const v = e.detail.value || ''
    this.setData({ description: v, descLen: v.length })
  },

  onDateChange(e) {
    this.setData({ expectDate: e.detail.value })
  },

  onClockChange(e) {
    this.setData({ expectClock: e.detail.value })
  },

  chooseImages() {
    const rest = MAX_IMAGES - this.data.images.length
    if (rest <= 0) return
    wx.chooseMedia({
      count: rest,
      mediaType: ['image'],
      sizeType: ['compressed'],
      success: (res) => {
        const files = res.tempFiles || []
        files.forEach((f) => this.uploadOne(f))
      }
    })
  },

  // 前端压缩：超过 1MB 走 wx.compressImage，再上传
  uploadOne(file) {
    const doUpload = (filePath) => {
      api.upload(filePath).then((data) => {
        const images = this.data.images.concat([{ url: app.globalData.fmtImg(data.url), key: data.url }])
        this.setData({ images: images })
      }).catch(() => {
        wx.showToast({ title: '图片上传失败', icon: 'none' })
      })
    }
    if (file.size && file.size > ONE_MB && wx.compressImage) {
      wx.compressImage({
        src: file.tempFilePath,
        quality: 60,
        success: (r) => doUpload(r.tempFilePath),
        fail: () => doUpload(file.tempFilePath)
      })
    } else {
      doUpload(file.tempFilePath)
    }
  },

  delImage(e) {
    const i = Number(e.currentTarget.dataset.i)
    const images = this.data.images.slice()
    images.splice(i, 1)
    this.setData({ images: images })
  },

  preview(e) {
    const i = Number(e.currentTarget.dataset.i)
    wx.previewImage({
      current: this.data.images[i].url,
      urls: this.data.images.map((img) => img.url)
    })
  },

  submit() {
    if (this.data.submitting) return
    const lease = this.data.leases[this.data.leaseIndex]
    if (!lease) {
      wx.showToast({ title: '暂无生效租约，无法报修', icon: 'none' })
      return
    }
    if (!this.data.description.trim()) {
      wx.showToast({ title: '请填写问题描述', icon: 'none' })
      return
    }
    if (this.data.description.length > 300) {
      wx.showToast({ title: '描述最多 300 字', icon: 'none' })
      return
    }
    const expectTime = this.data.expectDate && this.data.expectClock
      ? this.data.expectDate + ' ' + this.data.expectClock
      : undefined

    this.setData({ submitting: true })
    api.post(path.path.v2RepairCreate, {
      houseId: lease.houseId,
      leaseId: lease.id,
      type: this.data.typeValue,
      description: this.data.description.trim(),
      images: this.data.images.map((img) => img.key),
      expectTime: expectTime
    }, { 'Idempotency-Key': this.data.idemKey }).then((res) => {
      this.setData({ submitting: false })
      if (res && (res.code === '200' || res.code === 200)) {
        wx.showToast({ title: '提交成功', icon: 'success' })
        setTimeout(() => wx.navigateBack(), 800)
      } else {
        wx.showToast({ title: (res && res.message) || '提交失败', icon: 'none' })
      }
    }).catch(() => {
      this.setData({ submitting: false })
      wx.showToast({ title: '网络异常，请重试', icon: 'none' })
    })
  }
})
