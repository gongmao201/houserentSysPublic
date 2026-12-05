// app.js
// [P1-10] 后端地址唯一出口改为 config/host.js（develop/trial/release 三套），
// 这里不再写死任何地址；缺配置时 env.resolve 会 fail-fast 抛错。
var hosts = require('./config/host')
var env = require('./config/env').resolve(hosts)
var format = require('./utils/format')
var theme = require('./app.vant-theme')

App({
  onLaunch() {
    // 展示本地存储能力
    const logs = wx.getStorageSync('logs') || []
    logs.unshift(Date.now())
    wx.setStorageSync('logs', logs)

    // 登录
    wx.login({
      success: res => {
        // 发送 res.code 到后台换取 openId, sessionKey, unionId
      }
    })
  },
  globalData: {
    userInfo: null,
    // 地址来自 config/env.js，按 develop/trial/release 自动切换
    env: env.env,
    theme: theme,
    baseUrl: env.baseUrl,
    picLocal: env.picLocal,
    // 图片地址统一工具，新页面优先使用；存量页面继续使用 picLocal 拼接，行为不变
    fmtImg: format.fmtImg
  }
})
