const app = getApp()

// 登录失效业务码：600 为新统一鉴权；50000 兼容历史后端
const isUnauthorized = (data) => {
  return data == '50000' || (data && (data.code === '600' || data.code === 600))
}

// 用 wx.login 的 code 换取 token（替代已停用的 openId 直接登录）
const loginWithWxCode = () => {
  return new Promise((resolve, reject) => {
    wx.login({
      success(loginRes) {
        if (!loginRes.code) {
          reject(new Error('wx.login 未返回 code'))
          return
        }
        const cached = wx.getStorageSync('loginData') || {}
        const name = cached.name || (cached.loginUser && cached.loginUser.name) || ''
        wx.request({
          url: `${app.globalData.baseUrl}wechat/login`,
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
}

const request = (url, options) => {
  return new Promise((resolve, reject) => {
    const doRequest = (token) => {
      wx.request({
        url: `${app.globalData.baseUrl}${url}`,
        method: options.method,
        data: JSON.stringify(options.data),
        header: Object.assign({
          'Content-Type': 'application/json; charset=UTF-8',
          'token': token || ''
        }, options.header || {}),
        success(request) {
          const data = request.data
          if (isUnauthorized(data) && !options.__retried) {
            // 自动重新登录一次，成功后重放原请求；仍失败则引导用户去“我的”页面登录
            options.__retried = true
            loginWithWxCode().then((newToken) => {
              doRequest(newToken)
            }).catch(() => {
              wx.setStorageSync('isLogin', false)
              // 未登录/登录失效时不再强制跳「我的」（会把当前页面直接卸载掉），
              // 由页面自己展示空态或错误态，用户点按钮再去登录
              wx.showToast({ title: '请先登录', icon: 'none' })
              resolve(data)
            })
            return
          }
          resolve(data)
        },
        fail(error) {
          console.log(error)
          reject(error.data)
        }
      })
    }
    doRequest(wx.getStorageSync('token') || '')
  })
}

// GET 参数拼进 query，避免 JSON body 被当成查询串
const toQuery = (options = {}) => {
  return Object.keys(options)
    .filter((k) => options[k] !== undefined && options[k] !== null && options[k] !== '')
    .map((k) => k + '=' + encodeURIComponent(options[k]))
    .join('&')
}

const get = (url, options = {}) => {
  const qs = toQuery(options)
  const full = qs ? url + (url.indexOf('?') >= 0 ? '&' : '?') + qs : url
  return request(full, { method: 'GET' })
}

const post = (url, options, header) => {
  return request(url, { method: 'POST', data: options, header: header })
}

const put = (url, options) => {
  return request(url, { method: 'PUT', data: options })
}

// 不能声明DELETE（关键字）
const remove = (url, options) => {
  return request(url, { method: 'DELETE', data: options })
}

// 图片上传（multipart），返回 { url, thumbUrl } 等
const upload = (filePath) => {
  return new Promise((resolve, reject) => {
    wx.uploadFile({
      url: `${app.globalData.baseUrl}api/v2/file/upload`,
      filePath: filePath,
      name: 'file',
      header: { 'token': wx.getStorageSync('token') || '' },
      success(res) {
        let body = {}
        try {
          body = JSON.parse(res.data)
        } catch (e) {
          reject(new Error('上传返回解析失败'))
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
}

module.exports = {
  get,
  post,
  put,
  remove,
  upload
}
