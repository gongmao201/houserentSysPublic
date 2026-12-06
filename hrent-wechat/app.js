// app.js
// [P1-10] 后端地址唯一出口改为 config/host.js（develop/trial/release 三套），
// 这里不再写死任何地址；缺配置时 env.resolve 会 fail-fast 抛错。
var hosts = require('./config/host')
var envConfig
var envError = ''
try {
  envConfig = require('./config/env').resolve(hosts)
} catch (e) {
  // [P2] 不在模块顶层直接崩掉（白屏无线索）：接住 fail-fast，启动后弹窗说明缺哪项配置。
  // 仍然不静默回退到 127.0.0.1，避免体验版/正式版“看起来能用但实际上连本机”。
  envError = (e && e.message) || '后端地址未配置'
  envConfig = { env: 'unknown', baseUrl: '', picLocal: '' }
}
var format = require('./utils/format')
var theme = require('./app.vant-theme')

App({
  onLaunch() {
    // [UI-15] 移除模板遗留的 logs 存储写入（pages/logs 已解除注册）
    // 登录统一由请求层 401 重试处理（config/api.js loginWithWxCode）：
    // 原来这里再调一次 wx.login 拿到 code 后什么都不做，属于无效调用，已移除。
    if (envError) {
      wx.showModal({
        title: '后端地址未配置',
        content: envError + '。请在 config/host.js 填写当前环境地址后重新编译。',
        showCancel: false
      })
    }
  },

  // [P2] 全局异常兜底：避免真机上报错只在控制台一闪而过
  onError(err) {
    console.error('[app:onError]', err)
  },
  onUnhandledRejection(res) {
    console.error('[app:onUnhandledRejection]', res && res.reason ? res.reason : res)
  },

  globalData: {
    userInfo: null,
    // 地址来自 config/env.js，按 develop/trial/release 自动切换
    env: envConfig.env,
    theme: theme,
    baseUrl: envConfig.baseUrl,
    picLocal: envConfig.picLocal,
    // 配置缺失时页面可据此展示“待配置”空态，而不是反复发失败请求
    configError: envError,
    // 图片地址统一工具，新页面优先使用；存量页面继续使用 picLocal 拼接，行为不变
    fmtImg: format.fmtImg
  }
})
