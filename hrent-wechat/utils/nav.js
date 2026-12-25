// utils/nav.js · [A-U2] 页面跳转统一兜底
//
// 现状：全项目 31 处 wx.navigateTo 只有 1 处写了 fail 回调。路径写错、页面未注册、
// 分包未注入时，用户点了没有任何反馈，也留不下排障线索。
// 做法：给 wx 的四个跳转 API 装上默认 fail（调用方自带 fail 时优先走调用方的），
// 存量调用点无需逐个改写即可获得「失败可见」；新页面建议直接调用本模块导出的方法。
//
// 注意：这里只补反馈，不吞错误——console.warn 保留原始 errMsg，真机 vconsole 可查。

const NAV_APIS = ['navigateTo', 'redirectTo', 'switchTab', 'reLaunch']

const FALLBACK_TEXT = {
  navigateTo: '页面打开失败，请稍后重试',
  redirectTo: '页面跳转失败，请稍后重试',
  switchTab: '切换失败，请稍后重试',
  reLaunch: '页面加载失败，请重新进入小程序'
}

let installed = false

const patchOne = (name) => {
  const raw = wx[name]
  if (typeof raw !== 'function') return
  // 防重复打补丁（热重载/多入口调用）
  if (raw.__navGuarded) return
  const wrapped = function (opts) {
    const options = Object.assign({}, opts || {})
    const userFail = options.fail
    options.fail = function (err) {
      console.warn('[nav] ' + name + ' 失败：' + ((err && err.errMsg) || err) + ' url=' + (options.url || ''))
      if (typeof userFail === 'function') return userFail.call(this, err)
      wx.showToast({ title: FALLBACK_TEXT[name], icon: 'none' })
    }
    return raw.call(wx, options)
  }
  wrapped.__navGuarded = true
  wx[name] = wrapped
}

/** 在 app.js onLaunch 里调用一次即可，幂等。 */
const install = () => {
  NAV_APIS.forEach(patchOne)
  installed = true
}

const ensureInstalled = () => {
  if (!installed) install()
}

const navigateTo = (url, extra) => {
  ensureInstalled()
  return wx.navigateTo(Object.assign({ url: url }, extra || {}))
}

const redirectTo = (url, extra) => {
  ensureInstalled()
  return wx.redirectTo(Object.assign({ url: url }, extra || {}))
}

const switchTab = (url) => {
  ensureInstalled()
  return wx.switchTab({ url: url })
}

const reLaunch = (url) => {
  ensureInstalled()
  return wx.reLaunch({ url: url })
}

/** 返回上一页；页面栈只有一层（分享/扫码直达）时回落首页，避免无反应。 */
const back = (delta) => {
  const pages = getCurrentPages()
  if (pages.length <= 1) {
    ensureInstalled()
    return wx.switchTab({ url: '/pages/index/index' })
  }
  return wx.navigateBack({ delta: delta || 1 })
}

module.exports = {
  install,
  navigateTo,
  redirectTo,
  switchTab,
  reLaunch,
  back
}
