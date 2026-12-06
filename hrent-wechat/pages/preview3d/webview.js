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
    const base = table[env] || table.develop || ''
    if (!base) {
      this.setData({
        enabled: false,
        reason: '3D H5 地址未配置：请在 config/host.js 填写 ' + env + ' 环境地址'
      })
      return
    }

    const houseId = options && options.houseId ? String(options.houseId) : ''
    const sep = base.indexOf('?') >= 0 ? '&' : '?'
    const url = base + (houseId ? sep + 'houseId=' + encodeURIComponent(houseId) : '')
    this.setData({ enabled: true, url: url, reason: '' })
  }
})
