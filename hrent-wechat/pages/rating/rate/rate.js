// pages/rating/rate/rate.js · 评价提交：房源 / 房东，1~5 星 + 最多 500 字
// 入参来自「我的评价」列表：leaseId、targetType(HOUSE|LANDLORD)、targetId、name
const api = require('../../../config/api')
const { path } = require('../../../config/path')
const auth = require('../../../utils/auth')
const { $Toast } = require('../../../dist/base/index')

const MAX_LEN = 500

const safeDecode = (s) => {
  try { return decodeURIComponent(s || '') } catch (e) { return s || '' }
}

Page({
  data: {
    leaseId: '',
    targetType: 'HOUSE',
    targetId: '',
    targetName: '',
    isHouse: true,
    stars: [1, 2, 3, 4, 5],
    score: 5,
    content: '',
    maxLen: MAX_LEN,
    submitting: false,
    needLogin: false
  },

  onLoad(options) {
    const targetType = options.targetType === 'LANDLORD' ? 'LANDLORD' : 'HOUSE'
    const name = safeDecode(options.name)
    this.setData({
      leaseId: options.leaseId || '',
      targetType: targetType,
      targetId: options.targetId || '',
      targetName: name || (targetType === 'HOUSE' ? '房源' : '房东'),
      isHouse: targetType === 'HOUSE',
      needLogin: !auth.hasLogin()
    })
  },

  goLogin() {
    auth.goLogin()
  },

  onStar(e) {
    const v = Number(e.currentTarget.dataset.v)
    if (v >= 1 && v <= 5) this.setData({ score: v })
  },

  onContent(e) {
    this.setData({ content: String((e.detail && e.detail.value) || '').slice(0, MAX_LEN) })
  },

  submit() {
    if (this.data.submitting) return
    const leaseId = this.data.leaseId
    const targetType = this.data.targetType
    const targetId = this.data.targetId
    const score = Number(this.data.score)
    const content = (this.data.content || '').trim()
    if (!leaseId || !targetId) {
      $Toast({ content: '评价信息不完整，请返回重试', icon: 'warning_fill' })
      return
    }
    if (!(score >= 1 && score <= 5)) {
      $Toast({ content: '请先选择 1~5 星评分', icon: 'warning_fill' })
      return
    }
    if (content.length > MAX_LEN) {
      $Toast({ content: '评价内容最多 ' + MAX_LEN + ' 字', icon: 'warning_fill' })
      return
    }
    this.setData({ submitting: true })
    // 后端业务失败（409 重复评价 / 422 窗口已过 / 403 非本人租约）走 resolve 业务体，需自行判 code
    api.post(path.ratingSubmit, {
      leaseId: leaseId,
      targetType: targetType,
      targetId: targetId,
      score: score,
      content: content
    }).then((res) => {
      const ok = res && (res.code === 200 || res.code === '200')
      if (!ok) {
        $Toast({ content: (res && res.message) || '提交失败，请稍后重试', icon: 'warning_fill' })
        this.setData({ submitting: false })
        return
      }
      $Toast({ content: '评价提交成功', type: 'success' })
      this.setData({ submitting: false })
      setTimeout(() => wx.navigateBack({ delta: 1 }), 800)
    }).catch((err) => {
      const msg = (err && err.message) || '提交失败，请检查网络后重试'
      $Toast({ content: msg, icon: 'warning_fill' })
      this.setData({ submitting: false, needLogin: !!(err && err.isAuthFail) })
    })
  }
})
