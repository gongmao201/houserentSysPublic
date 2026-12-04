// 后端实际地址，只改这一行就能换环境：
//   开发者工具模拟器 → http://127.0.0.1:8888（工具和 jar 在同一台机器，project.config.json 已关 urlCheck）
//   真机预览/体验版  → http://<测试机局域网IP>:8888（手机上的 127.0.0.1 是手机自己，必然连不上）
//   正式发布        → https://<备案域名>（微信要求 HTTPS + 配置 request 合法域名）
const HOST = 'http://127.0.0.1:8888'

// app.js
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
    baseUrl: HOST + '/hrent/',
    picLocal: HOST + '/hrent/images'
  }
})
