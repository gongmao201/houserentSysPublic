// [ROUND3-C] 3D H5 容器页：feature flag 默认 false，未开启时不加载 web-view。
const host = require('../../config/host')

Page({
  data: {
    enabled: false,
    url: '',
    reason: ''
  },

  onLoad(options) {
    const features = host.features || {}
    if (!features.preview3dEnabled) {
      this.setData({
        enabled: false,
        reason: '3D 预览未启用（FEATURE_PREVIEW3D_ENABLED=false）'
      })
      return
    }

    const app = getApp()
    const env = (app && app.globalData && app.globalData.env) || 'develop'
    const table = host.preview3d || {}
    // trial/release 未单独配置时，从后端 baseUrl 推导（Spring 托管 dist 的固定路径），
    // 避免“配了后端域名但 3D 忘配”导致功能假死。
    const base = table[env] || table.develop ||
      (app && app.globalData && app.globalData.baseUrl
        ? app.globalData.baseUrl + 'web/static/preview3d/index.html'
        : '')
    if (!base) {
      this.setData({
        enabled: false,
        reason: '3D H5 地址未配置：请在 config/host.js 填写 ' + env + ' 环境地址'
      })
      return
    }

    const houseId = options && options.houseId ? String(options.houseId) : ''
    const apiBase = (app && app.globalData && app.globalData.baseUrl) || ''
    const params = []
    if (houseId) params.push('houseId=' + encodeURIComponent(houseId))
    if (apiBase) params.push('apiBase=' + encodeURIComponent(apiBase))
    const sep = base.indexOf('?') >= 0 ? '&' : '?'
    const url = base + (params.length ? sep + params.join('&') : '')
    this.setData({ enabled: true, url: url, reason: '' })
  }
})
