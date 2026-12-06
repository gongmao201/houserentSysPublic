// bill/detail.js · 账单详情与标记已缴（设计文档 §4.6）
const api = require('../../config/api')
const path = require('../../config/path')
const app = getApp()

const STATUS = {
  // [UI-D6] 状态 tag 面性小图标，颜色跟随 tag 文字色
  UNPAID: { text: '待缴', type: 'warning', icon: 'clock-o' },
  MARKED: { text: '待房东确认', type: 'primary', icon: 'chat-o' },
  PAID: { text: '已缴', type: 'success', icon: 'checked' },
  OVERDUE: { text: '逾期', type: 'danger', icon: 'warning' }
}

const ITEM = { RENT: '月租', WATER: '水费', ELECTRIC: '电费', PROPERTY: '物业费', OTHER: '其他' }

const money = (fen) => {
  const v = (Number(fen) || 0) / 100
  return v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

const day = (s) => String(s || '').slice(0, 10)

Page({
  data: {
    id: '',
    bill: null,
    items: [],
    loading: true,
    error: false,
    canMark: false,
    voucherUrl: '',
    voucherKey: '',
    paidYuan: '',
    submitting: false
  },

  onLoad(opts) {
    this.setData({ id: (opts && opts.id) || '' })
    this.load()
  },

  load() {
    if (!this.data.id) {
      this.setData({ loading: false, error: true })
      return
    }
    this.setData({ loading: true, error: false })
    api.get(path.path.v2BillGet + this.data.id).then((res) => {
      const b = (res && res.data) || null
      if (!b) {
        this.setData({ loading: false, error: true })
        return
      }
      const st = STATUS[b.billStatus] || { text: b.billStatus || '未知', type: 'default' }
      const items = (b.items || []).map((it) => ({
        name: (ITEM[it.itemType] || it.itemType || '其他') + (it.remark ? '（' + it.remark + '）' : ''),
        amountYuan: money(it.amountFen)
      }))
      const canMark = b.billStatus === 'UNPAID' || b.billStatus === 'OVERDUE'
      this.setData({
        bill: Object.assign({}, b, {
          amountYuan: money(b.amountFen),
          payoutYuan: money(b.paidFen),
          payableDateText: day(b.payableDate),
          statusText: st.text,
          statusIcon: st.icon,
          tagType: st.type
        }),
        items: items,
        canMark: canMark,
        voucherUrl: b.voucherPic ? app.globalData.fmtImg(b.voucherPic) : '',
        voucherKey: b.voucherPic || '',
        paidYuan: canMark ? money(b.amountFen).replace(/,/g, '') : '',
        loading: false
      })
    }).catch(() => {
      this.setData({ loading: false, error: true })
    })
  },

  retry() {
    this.load()
  },

  onPaidInput(e) {
    this.setData({ paidYuan: e.detail.value })
  },

  pickVoucher() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['compressed'],
      success: (res) => {
        const file = res.tempFiles[0]
        if (!file) return
        this.setData({ submitting: true })
        api.upload(file.tempFilePath).then((data) => {
          this.setData({
            voucherUrl: app.globalData.fmtImg(data.url),
            voucherKey: data.url,
            submitting: false
          })
        }).catch(() => {
          this.setData({ submitting: false })
          wx.showToast({ title: '凭证上传失败', icon: 'none' })
        })
      }
    })
  },

  delVoucher() {
    this.setData({ voucherUrl: '', voucherKey: '' })
  },

  markPaid() {
    if (this.data.submitting) return
    if (!this.data.voucherKey) {
      wx.showToast({ title: '请先上传转账凭证', icon: 'none' })
      return
    }
    const yuan = Number(this.data.paidYuan)
    if (!(yuan > 0)) {
      wx.showToast({ title: '请填写实付金额', icon: 'none' })
      return
    }
    const paidFen = Math.round(yuan * 100)
    const amountFen = Number(this.data.bill && this.data.bill.amountFen) || 0
    if (paidFen > amountFen) {
      wx.showToast({ title: '实付金额不能超过应缴金额', icon: 'none' })
      return
    }
    this.setData({ submitting: true })
    api.post(path.path.v2BillMarkPaid + this.data.id + '/mark-paid', {
      paidFen: paidFen,
      channel: 'offline_wechat',
      voucherPic: this.data.voucherKey
    }).then((res) => {
      this.setData({ submitting: false })
      if (res && (res.code === '200' || res.code === 200)) {
        wx.showToast({ title: '已标记，等待房东确认', icon: 'none' })
        setTimeout(() => wx.navigateBack(), 800)
      } else {
        wx.showToast({ title: (res && res.message) || '标记失败', icon: 'none' })
      }
    }).catch(() => {
      this.setData({ submitting: false })
      wx.showToast({ title: '网络异常，请重试', icon: 'none' })
    })
  }
})
