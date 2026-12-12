'use strict'
// Template version: 1.3.1
// see http://vuejs-templates.github.io/webpack for documentation.

const path = require('path')

// 开发代理的后端地址：只认 HRENT_API_BASE，缺省回环。
const apiTarget = process.env.HRENT_API_BASE || 'http://127.0.0.1:8888'

/**
 * 代理错误兜底：后端没起、IP 填错、网段不通时，http-proxy-middleware 默认
 * 既不回包也不断开，浏览器只能一直转圈（线上表现为 504，本地表现为无限 Loading）。
 * 这里立刻返回 502 + 明确原因，让页面直接显示「连不上谁、为什么」。
 */
function proxyErrorHandler(err, req, res) {
  if (res.headersSent) {
    try { res.end() } catch (e) { /* 已开始回包，无法再改写 */ }
    return
  }
  res.writeHead(502, { 'Content-Type': 'application/json;charset=UTF-8' })
  res.end(JSON.stringify({
    code: '502',
    message: '前端代理连不上后端 ' + apiTarget + '（' + ((err && (err.code || err.message)) || '未知错误') +
      '）。请确认后端已启动，或把 HRENT_API_BASE 指向正确的地址。',
    data: null
  }))
}

module.exports = {
  dev: {

    // Paths
    assetsSubDirectory: 'static',
    assetsPublicPath: '/',
    // 前端代码统一用相对路径 /hrent/**（见 src/config.js），开发模式由这里转发到
    // 后端，因此不需要在每个请求里写死 host/port。目标地址可用 HRENT_API_BASE 覆盖。
    // 键的先后顺序就是匹配优先级：SSE 必须放在 /hrent 之前，
    // 否则会被 30s 的普通超时掐断。
    // [UI-P2] 开发代理改写 Origin：浏览器 Origin 是本地 dev 端口（如 18087），
    // 后端 CORS 白名单默认只认 8080，透传过去会 403。代理本身就是服务端转发，
    // 把 Origin 改成目标后端自身地址即可正常联调，不影响生产（生产为同源部署）。
    proxyTable: {
      '/hrent/api/v2/ai/reason/stream': {
        target: apiTarget,
        changeOrigin: true,
        headers: { Origin: apiTarget },
        proxyTimeout: 300000,
        timeout: 300000,
        onError: proxyErrorHandler
      },
      // 普通接口：30s 内没回就明确报错，不再无限挂起
      '/hrent': {
        target: apiTarget,
        changeOrigin: true,
        headers: { Origin: apiTarget },
        proxyTimeout: 30000,
        timeout: 30000,
        onError: proxyErrorHandler
      }
    },

    // Various Dev Server settings
    host: '0.0.0.0', // 改为监听所有网卡，IPv4/IPv6/局域网均可访问（原 'localhost' 在 Windows 上只绑定 [::1]）
    port: 8080, // can be overwritten by process.env.PORT, if port is in use, a free one will be determined
    autoOpenBrowser: false,
    errorOverlay: true,
    notifyOnErrors: true,
    poll: false, // https://webpack.js.org/configuration/dev-server/#devserver-watchoptions-


    /**
     * Source Maps
     */

    // https://webpack.js.org/configuration/devtool/#development
    devtool: 'cheap-module-eval-source-map',

    // If you have problems debugging vue-files in devtools,
    // set this to false - it *may* help
    // https://vue-loader.vuejs.org/en/options.html#cachebusting
    cacheBusting: true,

    cssSourceMap: true
  },

  build: {
    // Template for index.html
    index: path.resolve(__dirname, '../dist/index.html'),

    // Paths
    assetsRoot: path.resolve(__dirname, '../dist'),
    assetsSubDirectory: 'static',
    // 站点根为 /（deploy/nginx.conf 的 root /opt/hrent/web，API 走 /hrent 前缀）。
    // 原来 './' 是相对路径：hash 路由下深链接或 CDN 回源会把 static/js 解析到错误目录，
    // 且无法做「/static/** 长缓存 + 发版换 hash」这套缓存策略。
    // 若将来部署到子路径（如 /web/），只需改这一处为 '/web/'。
    assetsPublicPath: '/',

    /**
     * Source Maps
     */

    // [SEC-16] 生产不暴露 source map，避免源码泄漏
    productionSourceMap: false,
    // https://webpack.js.org/configuration/devtool/#production
    devtool: '#source-map',

    // Gzip off by default as many popular static hosts such as
    // Surge or Netlify already gzip all static assets for you.
    // Before setting to `true`, make sure to:
    // npm install --save-dev compression-webpack-plugin
    // 预压缩插件未列入依赖，保持 false；传输压缩由 Spring server.compression 与 Nginx gzip 承担
    productionGzip: false,
    productionGzipExtensions: ['js', 'css'],

    // Run the build command with an extra argument to
    // View the bundle analyzer report after build finishes:
    // `npm run build --report`
    // Set to `true` or `false` to always turn it on or off
    bundleAnalyzerReport: process.env.npm_config_report
  }
}
