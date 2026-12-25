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
var nav = require('./utils/nav')

// [A-M4] 生产日志收敛：历史上 47 处 console.log 直接把接口响应（含手机号、账单、租约）
// 打到真机 vconsole。非开发环境屏蔽 log/info，保留 warn/error 以便线上排障；
// 需要临时排查时在开发者工具存储里加 debugLog=1，无需改代码。
var debugEnabled = envConfig.env === 'develop'
try {
  debugEnabled = debugEnabled || !!wx.getStorageSync('debugLog')
} catch (e) {
  // 存储读取异常（隐私模式等）按关闭处理，宁可少日志
}
if (!debugEnabled) {
  var logNoop = function () {}
  console.log = logNoop
  console.info = logNoop
}

App({
  onLaunch() {
    // [A-U2] 给 wx 跳转 API 装默认 fail 兜底（幂等），存量 31 处调用即刻获得失败反馈
    nav.install()

    // [A-C3] 订阅请求层的鉴权失效事件：记录失效时刻 + 统一提示。
    // 页面若已渲染 needLogin 引导卡，这条 toast 是兜底反馈；未迁移的页面靠它避免「点了没反应」。
    try {
      var api = require('./config/api')
      api.onUnauthorized(function (err) {
        this.globalData.authFailAt = Date.now()
        wx.showToast({ title: (err && err.message) || '登录已过期，请重新登录', icon: 'none' })
      }.bind(this))
    } catch (e) {
      console.error('[app] 鉴权失效事件订阅失败', e)
    }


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
    // [A-C3] 最近一次鉴权失效的时间戳（0=从未）。页面可用它与自身加载时刻比较，
    // 判断「本次数据是不是因为没登录才拿不到」。
    authFailAt: 0,
    // 图片地址统一工具，新页面优先使用；存量页面继续使用 picLocal 拼接，行为不变
    fmtImg: format.fmtImg
  }
})
