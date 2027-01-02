/**
 * 小程序环境配置（只做环境判定 + 地址选择）
 *
 * [P1-10] 地址来源改为 config/host.js（唯一出口），不再写死在 app.js；
 * 缺配置直接抛错（fail-fast），避免真机上悄悄回退到 127.0.0.1 导致「白屏但看不出原因」。
 *
 * @param {object} hosts 形如 { develop, trial, release } 的后端地址表
 */
function resolve(hosts) {
  var env = 'develop'
  if (typeof __wxConfig !== 'undefined' && __wxConfig && __wxConfig.envVersion) {
    env = __wxConfig.envVersion
  }

  // 真机临时调试覆盖（控制台执行 wx.setStorageSync('__host_override', 'http://<局域网IP>:8888/hrent/')）
  var override = ''
  try {
    override = wx.getStorageSync('__host_override') || ''
  } catch (e) {
    override = ''
  }

  var table = hosts || {}
  override = String(override || '').trim()
  var host = override || table[env]
  // 仅 develop 环境允许显式回退到 hosts.develop；trial/release 缺地址必须 fail-fast，
  // 否则会悄悄用 127.0.0.1 发起请求，真机上表现为「连不上后端」却没有任何配置提示。
  if (!host && env === 'develop') host = table.develop
  host = String(host || '').trim()
  if (!host) {
    throw new Error('后端地址未配置：请在 config/host.js 填写 ' + env + ' 环境地址')
  }
  if (!/^https?:\/\//i.test(host)) {
    throw new Error('后端地址格式不正确（需以 http:// 或 https:// 开头）：' + host)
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
