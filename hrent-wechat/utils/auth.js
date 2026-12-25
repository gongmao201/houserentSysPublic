// utils/auth.js · [D-02] 登录态统一判定
// 背景：请求层（config/api.js）历史上在鉴权失效时 resolve 业务体，页面拿到 code 600/401 后
// if (!body.list) 就渲染成「暂无数据」，用户分不清是没数据还是没登录。
// [A-C3] 请求层已改为统一 reject 带 isAuthFail 标记的 AuthError，本文件同时保留两种判定入口：
//   - isAuthError(err)：新代码在 catch 里用（reject 模式）
//   - isAuthFail(res) ：存量代码在 then 里用（resolve 模式），保留以兼容未迁移调用方
// 页面仍需显式区分 needLogin / error / 真空态 三种状态，模板见 pages/userInfo/renting。

const AUTH_FAIL_CODES = ['401', '600', '50000']

// 本地是否有可用登录态：以 token 为准（退出登录与请求层 clearLogin 都会清掉它）。
// 不要求 loginData 同时存在：token 有效但本地用户信息缺失时仍应发请求，由请求层/页面自行补齐。
const hasLogin = () => !!wx.getStorageSync('token')

// 响应体是否属于「未登录 / 登录已过期」
const isAuthFail = (res) => {
  if (!res || typeof res !== 'object') return false
  const code = res.code
  if (code === undefined || code === null || code === '') return false
  return AUTH_FAIL_CODES.indexOf(String(code)) >= 0
}

/**
 * [A-C3] catch 里判定是否登录态问题。
 * 同时认三件事：请求层抛的 AuthError（isAuthFail 标记）、分包/工具透传的业务体、
 * 以及只有文案的旧 Error（防止漏标记时又把登录态渲染成「加载失败」）。
 */
const isAuthError = (err) => {
  if (!err) return false
  if (err.isAuthFail === true) return true
  if (isAuthFail(err)) return true
  const msg = typeof err === 'string' ? err : (err.message || '')
  return msg === '请先登录' || msg.indexOf('登录已过期') >= 0
}

// 账号登录入口在「我的」tab 的登录卡（小程序无独立登录页），所以引导回那里而不是跳不存在的页面
const goLogin = () => {
  wx.switchTab({ url: '/pages/userInfo/myInfo' })
}

module.exports = {
  hasLogin,
  isAuthFail,
  isAuthError,
  goLogin
}
