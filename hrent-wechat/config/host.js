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
  release: '',
  // [ROUND3-C] 3D H5 地址：nginx 独立托管 /preview3d/ 时填写 https 域名；
  // 本地单进程模式由 Spring 托管 dist，实际文件在 dist/static/preview3d/index.html。
  // trial/release 留空时由 pages/preview3d/webview.js 从后端 baseUrl 自动推导，
  // 避免「配了后端域名但 3D 忘配」导致功能假死。
  preview3d: {
    develop: 'http://127.0.0.1:8888/hrent/web/static/preview3d/index.html',
    trial: '',
    release: ''
  },
  // [ROUND3] 前端入口开关：与 FEATURE_PREVIEW3D_ENABLED 保持一致。
  // 第三轮验收后改为默认开启（入口已接线）；不需要 3D 时显式置 false。
  features: {
    preview3dEnabled: true
  }
}
