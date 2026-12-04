/**
 * 小程序环境配置（只做环境判定，不持有任何固定地址）
 *
 * 后端地址由 app.js 顶部的 HOST/DEV_HOST 常量统一注入，保证小程序只有一个地址出口：
 *   develop -> 开发者工具 / 真机调试（本机后端）
 *   trial   -> 体验版
 *   release -> 正式版
 *
 * 注意：trial / release 域名需换成已备案 HTTPS 域名，并在小程序后台配置
 * request / downloadFile 合法域名。未配置时回退到 develop，避免真机白屏。
 */

/**
 * @param {string} devHost 开发环境后端地址，由 app.js 传入
 */
function resolve(devHost) {
  var env = 'develop'
  if (typeof __wxConfig !== 'undefined' && __wxConfig && __wxConfig.envVersion) {
    env = __wxConfig.envVersion
  }

  // 体验版/正式版域名后续在此补充；未配置时回退开发地址
  var TRIAL_HOST = ''
  var RELEASE_HOST = ''
  var host = env === 'trial' ? TRIAL_HOST : (env === 'release' ? RELEASE_HOST : devHost)
  if (!host) {
    host = devHost
  }

  var baseUrl = host.charAt(host.length - 1) === '/' ? host : host + '/'
  var picLocal = baseUrl.replace(/\/$/, '') + '/images'

  return {
    env: env,
    baseUrl: baseUrl,
    picLocal: picLocal
  }
}

module.exports = {
  resolve: resolve
}
