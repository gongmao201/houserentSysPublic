/**
 * 户型编辑器 API 封装。
 *
 * [A-S2] 两处收口：
 *   1. 删掉 baseUrl 参数：以前它可由页面 query 传入（`...editor?baseUrl=https://evil`），
 *      等于把「请求发到哪台服务器」交给外部链接决定——既有 SSRF 面，也会把用户的
 *      token 送到第三方域名。后端地址只允许来自 config/host.js（app.globalData.baseUrl）。
 *   2. 改走主请求层 config/api.js：分包自写请求绕过了 401/600 处理，token 过期时
 *      页面拿到的是 code 600 的错误体，编辑器会「以空布局正常渲染」，用户一点保存
 *      就可能覆盖真实数据。主请求层已统一 reject（见 A-C3），页面据此进未登录态。
 */
const path = require('../../../config/path').path
const http = require('../../../config/api')

function layoutUrl(houseId) {
  return path.v2HouseLayoutPrefix + encodeURIComponent(houseId) + '/layout'
}

function getLayout(houseId) {
  if (!houseId) return Promise.reject(new Error('缺少房源 ID'))
  return http.get(layoutUrl(houseId))
}

function putLayout(houseId, version, layout) {
  if (!houseId) return Promise.reject(new Error('缺少房源 ID'))
  return http.put(layoutUrl(houseId), { version, layout })
}

module.exports = {
  getLayout,
  putLayout
}
