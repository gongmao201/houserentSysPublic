// utils/auth.js · [D-02] 登录态统一判定
// 背景：请求层（config/api.js）在鉴权失效且自动重登失败时是 resolve 业务体而不是 reject，
// 页面拿到 code 600/401 后 if (!body.list) 就渲染成「暂无数据」，用户分不清是没数据还是没登录。
// 因此每个需要登录的页面都必须显式区分 needLogin / error / 真空态 三种状态。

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

// 账号登录入口在「我的」tab 的登录卡（小程序无独立登录页），所以引导回那里而不是跳不存在的页面
const goLogin = () => {
  wx.switchTab({ url: '/pages/userInfo/myInfo' })
}

module.exports = {
  hasLogin,
  isAuthFail,
  goLogin
}
