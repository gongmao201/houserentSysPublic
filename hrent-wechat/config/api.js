// 注意：不要在模块顶层缓存 getApp()。本模块会在 app.js 的 onLaunch 内被首次 require
// （订阅鉴权失效事件），此时 App 实例可能尚未就绪，顶层 getApp() 得到 undefined，
// 之后所有请求读 app.globalData.baseUrl 都会抛 TypeError（模拟器实测：首页「房源加载失败」）。
// 统一在每次调用时惰性获取 baseUrl。
const getBaseUrl = () => {
  const app = typeof getApp === 'function' ? getApp() : null
  return (app && app.globalData && app.globalData.baseUrl) || ''
}

// 登录失效判定：新统一鉴权 600 / 标准 401 / 历史 50000（历史上只比较了字符串 '50000'，
// 而接口返回的是 {code:'50000'}，宽松比较对象与字符串永远 false，等于这条分支从未生效）
const CODE_UNAUTHORIZED = ['401', '600', '50000']
const isUnauthorized = (data, statusCode) => {
  if (statusCode === 401) return true
  if (!data || typeof data !== 'object') return false
  if (data.code === undefined || data.code === null) return false
  return CODE_UNAUTHORIZED.indexOf(String(data.code)) >= 0
}

// 幂等方法才允许自动重放：POST/PUT/DELETE 重放会造成重复下单、重复申请、重复支付
const IDEMPOTENT_METHODS = { GET: 1, HEAD: 1, OPTIONS: 1 }

/**
 * [A-C3] 鉴权失败统一错误对象。
 *
 * 历史实现把 code 600/401 的响应体直接 resolve 给页面，正确性完全依赖每个页面
 * 自觉判断 `auth.isAuthFail(res)`——漏判一次就是「暂无数据」假空态（A-C2 即实例），
 * 且每新增一个页面都是新的风险点。现在请求层一律 reject：
 *   - 页面只要写了 catch，就一定会进入错误/未登录分支，不可能冒充空数据；
 *   - 未登录与网络异常靠 err.isAuthFail 区分，页面据此渲染登录引导而非「加载失败」。
 * 配套的全局订阅见 utils/auth.onUnauthorized（app.js 里做去重提示与登录态清理）。
 */
class AuthError extends Error {
  constructor(message, code) {
    super(message || '登录已过期，请重新登录')
    this.name = 'AuthError'
    this.isAuthFail = true
    this.code = code === undefined || code === null ? '600' : String(code)
  }
}

const newAuthError = (data, fallbackMessage) => new AuthError(
  (data && data.message) || fallbackMessage,
  data && data.code
)

// 自动重登失败时，把 wx.login / wechat/login 的真实原因带出来（例如服务端未配置
// WECHAT_APP_ID / WECHAT_APP_SECRET 返回 500），否则页面只会看到笼统的「请先登录」。
const explainLoginError = (authErr, loginErr) => {
  const reason = (loginErr && (loginErr.message || loginErr.errMsg)) || ''
  if (!reason) return authErr
  authErr.loginError = reason
  if (/微信登录未配置/.test(reason)) {
    authErr.message = '微信登录未配置：请在服务器 .env 填写 WECHAT_APP_ID / WECHAT_APP_SECRET 后重启；本地可先用账号密码登录'
  } else if (/^request:fail/i.test(reason)) {
    authErr.message = '连不上后端（' + reason + '），请检查后端是否启动、baseUrl 是否可从当前设备访问'
  }
  return authErr
}

// 鉴权失效事件总线（同一次请求风暴内只广播一次）
const unauthorizedListeners = []
let lastBroadcastAt = 0
const BROADCAST_THROTTLE_MS = 3000

const broadcastUnauthorized = (err) => {
  const now = Date.now()
  if (now - lastBroadcastAt < BROADCAST_THROTTLE_MS) return
  lastBroadcastAt = now
  unauthorizedListeners.slice().forEach((fn) => {
    try {
      fn(err)
    } catch (e) {
      console.error('[api] unauthorized listener 异常', e)
    }
  })
}

const onUnauthorized = (fn) => {
  if (typeof fn !== 'function') return () => {}
  unauthorizedListeners.push(fn)
  return () => {
    const i = unauthorizedListeners.indexOf(fn)
    if (i >= 0) unauthorizedListeners.splice(i, 1)
  }
}

// 单飞锁：并发 401 只触发一次 wx.login，其余请求复用同一个 Promise
let loginTask = null

const clearLogin = () => {
  wx.removeStorageSync('token')
  wx.setStorageSync('isLogin', false)
}

// 用 wx.login 的 code 换取 token（替代已停用的 openId 直接登录）
const loginWithWxCode = () => {
  if (loginTask) return loginTask
  loginTask = new Promise((resolve, reject) => {
    wx.login({
      success(loginRes) {
        if (!loginRes.code) {
          reject(new Error('wx.login 未返回 code'))
          return
        }
        const cached = wx.getStorageSync('loginData') || {}
        const name = cached.name || (cached.loginUser && cached.loginUser.name) || ''
        wx.request({
          url: `${getBaseUrl()}wechat/login`,
          method: 'POST',
          data: JSON.stringify({ code: loginRes.code, name: name }),
          header: {
            'Content-Type': 'application/json; charset=UTF-8'
          },
          success(res) {
            const body = res.data || {}
            if ((body.code === '200' || body.code === 200) && body.data && body.data.token) {
              wx.setStorageSync('loginData', body.data.loginUser)
              wx.setStorageSync('token', body.data.token)
              wx.setStorageSync('isLogin', true)
              resolve(body.data.token)
            } else {
              reject(new Error(body.message || '微信登录失败'))
            }
          },
          fail(err) {
            reject(err)
          }
        })
      },
      fail(err) {
        reject(err)
      }
    })
  })
  // 无论成功失败都要释放锁，否则一次登录失败会让后续请求永远拿到 rejected 的 Promise
  const release = () => { loginTask = null }
  loginTask.then(release, release)
  return loginTask
}

const request = (url, options) => {
  const method = String(options.method || 'GET').toUpperCase()
  return new Promise((resolve, reject) => {
    const doRequest = (token, isRetry) => {
      wx.request({
        url: `${getBaseUrl()}${url}`,
        method: method,
        data: JSON.stringify(options.data),
        header: Object.assign({
          'Content-Type': 'application/json; charset=UTF-8',
          'token': token || ''
        }, options.header || {}),
        success(request) {
          const data = request.data
          const statusCode = request.statusCode
          if (isUnauthorized(data, statusCode)) {
            // 非幂等请求不重放：重新登录只为让用户下次点击可用，本次明确告知失败
            if (!IDEMPOTENT_METHODS[method]) {
              const err = newAuthError(data, '登录已过期，请重试')
              loginWithWxCode().catch((loginErr) => {
                clearLogin()
                broadcastUnauthorized(explainLoginError(err, loginErr))
              })
              reject(err)
              return
            }
            if (isRetry) {
              // 换了新 token 仍失效：不再循环，落回未登录态
              clearLogin()
              const err = newAuthError(data, '请先登录')
              broadcastUnauthorized(err)
              reject(err)
              return
            }
            loginWithWxCode().then((newToken) => {
              doRequest(newToken, true)
            }).catch((loginErr) => {
              clearLogin()
              // 不再强制跳「我的」（会把当前页面直接卸载掉），也不再 resolve 假数据：
              // reject 给页面登录态错误，由页面渲染 needLogin 引导卡（utils/auth.isAuthError）
              const err = explainLoginError(newAuthError(data, '请先登录'), loginErr)
              broadcastUnauthorized(err)
              reject(err)
            })
            return
          }
          // 网关/容器异常页（HTML、纯文本）不能让页面拿到一个字符串当业务对象用
          if (statusCode >= 400 && (typeof data === 'string' || data === null || data === undefined)) {
            reject(new Error('服务异常(' + statusCode + ')，请稍后重试'))
            return
          }
          resolve(data)
        },
        fail(error) {
          console.log(error)
          reject(error.data || error)
        }
      })
    }
    doRequest(wx.getStorageSync('token') || '', false)
  })
}

// GET 参数拼进 query，避免 JSON body 被当成查询串
const toQuery = (options = {}) => {
  return Object.keys(options)
    .filter((k) => options[k] !== undefined && options[k] !== null && options[k] !== '')
    .map((k) => k + '=' + encodeURIComponent(options[k]))
    .join('&')
}

// 路径守卫：把 undefined 的接口路径变成一句能看懂的报错，而不是 "undefined 上读 indexOf"。
// 用 reject 而不是 throw：页面 onLoad 里同步抛出会直接白屏，reject 能落到页面自己的 catch 里显示错误态
const rejectBadUrl = (name) => {
  const err = new Error(
    '[api.' + name + '] 接口路径为空。检查页面是否写成 const path = require(配置) —— ' +
    'path 模块导出的是 { path }，必须 const { path } = require(...)'
  )
  console.error(err.message)
  return Promise.reject(err)
}

const get = (url, options = {}) => {
  if (typeof url !== 'string' || !url) return rejectBadUrl('get')
  const qs = toQuery(options)
  const full = qs ? url + (url.indexOf('?') >= 0 ? '&' : '?') + qs : url
  return request(full, { method: 'GET' })
}

const post = (url, options, header) => {
  if (typeof url !== 'string' || !url) return rejectBadUrl('post')
  return request(url, { method: 'POST', data: options, header: header })
}

const put = (url, options) => {
  if (typeof url !== 'string' || !url) return rejectBadUrl('put')
  return request(url, { method: 'PUT', data: options })
}

// 不能声明DELETE（关键字）
const remove = (url, options) => {
  if (typeof url !== 'string' || !url) return rejectBadUrl('remove')
  return request(url, { method: 'DELETE', data: options })
}

// 图片上传（multipart），返回 { url, thumbUrl } 等
const upload = (filePath) => {
  const doUpload = (token, isRetry) => new Promise((resolve, reject) => {
    wx.uploadFile({
      url: `${getBaseUrl()}api/v2/file/upload`,
      filePath: filePath,
      name: 'file',
      header: { 'token': token || '' },
      success(res) {
        let body = {}
        try {
          body = JSON.parse(res.data)
        } catch (e) {
          // 401 时有些网关返回空体/HTML，先按登录失效处理，别再报「解析失败」误导用户
          if (res.statusCode === 401 && !isRetry) {
            loginWithWxCode().then((t) => doUpload(t, true)).then(resolve, reject)
            return
          }
          reject(new Error('上传返回解析失败'))
          return
        }
        if (isUnauthorized(body, res.statusCode) && !isRetry) {
          loginWithWxCode()
            .then((t) => doUpload(t, true))
            .then(resolve)
            .catch((err) => {
              clearLogin()
              const authErr = err && err.isAuthFail ? err : newAuthError(body, '登录已过期，请重新登录后上传')
              broadcastUnauthorized(authErr)
              reject(authErr)
            })
          return
        }
        if (isUnauthorized(body, res.statusCode)) {
          // [A-C3] 重传一次仍失效：同样按登录态错误抛出，不再落进「上传失败」
          clearLogin()
          const authErr = newAuthError(body, '登录已过期，请重新登录后上传')
          broadcastUnauthorized(authErr)
          reject(authErr)
          return
        }
        if (body && (body.code === '200' || body.code === 200) && body.data) {
          resolve(body.data)
        } else {
          reject(new Error((body && body.message) || '上传失败'))
        }
      },
      fail(err) {
        reject(err)
      }
    })
  })
  return doUpload(wx.getStorageSync('token') || '', false)
}

module.exports = {
  get,
  post,
  put,
  remove,
  upload,
  // [A-C3] 供 app.js 订阅全局失效事件、供 utils/auth.js 判定错误类型
  AuthError,
  onUnauthorized
}
