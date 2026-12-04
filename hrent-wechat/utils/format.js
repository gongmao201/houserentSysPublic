/**
 * 统一图片地址。
 * - 绝对地址原样返回；
 * - v2 接口返回的 /images/xxx 走 baseUrl（不再重复拼接 /images）；
 * - 存量接口返回的 /upload/... 等相对路径沿用 picLocal，保持原有页面行为。
 * 页面 WXML 可绑定本方法，或在 JS 中通过 app.globalData.fmtImg 调用。
 */
function fmtImg(url) {
  if (!url) return ''
  if (/^https?:\/\//i.test(url)) return url

  var app = getApp()
  var globalData = (app && app.globalData) || {}
  var baseUrl = globalData.baseUrl || ''
  var picLocal = globalData.picLocal || ''

  var path = String(url).replace(/^\/+/, '')
  if (/^images\//i.test(path)) {
    return baseUrl.replace(/\/$/, '') + '/' + path
  }
  return picLocal.replace(/\/$/, '') + '/' + path
}

module.exports = {
  fmtImg: fmtImg
}
