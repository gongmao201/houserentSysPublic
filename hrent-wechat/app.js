// 后端实际地址：真机预览用测试机局域网 IP，发布时换 HTTPS 域名。
// 真机上 localhost 指向手机自身，写死 localhost 必然连不上；只改这一行即可换环境。
// TODO: 按测试机实际 IP 修改
const HOST = 'http://192.168.1.100:8888'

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
