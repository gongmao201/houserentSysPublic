/**
 * [P1-10] 后端地址配置（唯一出口）
 *
 * 背景：原来地址写死在 app.js 的 DEV_HOST = 'http://127.0.0.1:8888/hrent/'，
 * 真机上 127.0.0.1 指向手机自身，体验版/正式版必然全站请求失败。
 *
 * 用法：
 *   - develop：开发者工具本机后端；
 *   - trial / release：部署时填已备案的 HTTPS 域名，并在小程序后台配置 request 合法域名；
 *   - 真机临时调试：在「我的」页执行 wx.setStorageSync('__host_override', 'http://<局域网IP>:8888/hrent/')。
 *
 * 留空即视为未配置：env.js 会 fail-fast 抛错，不会静默回退到 127.0.0.1。
 */
module.exports = {
  develop: 'http://127.0.0.1:8888/hrent/',
  trial: '',
  release: ''
}
