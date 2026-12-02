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
        header: {
          'Content-Type': 'application/json; charset=UTF-8',
          'token': token || ''
        },
        success(request) {
          const data = request.data
          if (isUnauthorized(data) && !options.__retried) {
            // 自动重新登录一次，成功后重放原请求；仍失败则引导用户去“我的”页面登录
            options.__retried = true
            loginWithWxCode().then((newToken) => {
              doRequest(newToken)
            }).catch(() => {
              wx.setStorageSync('isLogin', false)
              wx.switchTab({
                url: '/pages/userInfo/myInfo'
              })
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

const get = (url, options = {}) => {
  return request(url, { method: 'GET', data: options })
}

const post = (url, options) => {
  return request(url, { method: 'POST', data: options })
}

const put = (url, options) => {
  return request(url, { method: 'PUT', data: options })
}

// 不能声明DELETE（关键字）
const remove = (url, options) => {
  return request(url, { method: 'DELETE', data: options })
}

module.exports = {
  get,
  post,
  put,
  remove
}
