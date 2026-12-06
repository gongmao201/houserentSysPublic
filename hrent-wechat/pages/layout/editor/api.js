/**
 * 户型编辑器 API 封装：不依赖业务 utils，避免改动共享 app.js / config。
 * baseUrl 可由页面 query 传入，便于隔离环境 18091 验收；默认走 app.globalData.baseUrl。
 */
const app = getApp()
const path = require('../../../config/path').path

function normalizeBase(baseUrl) {
  const base = (baseUrl || (app && app.globalData && app.globalData.baseUrl) || '').trim()
  if (!base) throw new Error('后端地址未配置')
  return base.charAt(base.length - 1) === '/' ? base : base + '/'
}

function request(method, path, data, baseUrl) {
  return new Promise((resolve, reject) => {
    const token = wx.getStorageSync('token') || ''
    wx.request({
      url: normalizeBase(baseUrl) + path,
      method,
      data: method === 'GET' ? undefined : JSON.stringify(data),
      header: {
        'Content-Type': 'application/json; charset=UTF-8',
        'token': token
      },
      success(res) {
        resolve(res.data || {})
      },
      fail(err) {
        reject(err)
      }
    })
  })
}

function getLayout(houseId, baseUrl) {
  return request('GET', path.v2HouseLayoutPrefix + encodeURIComponent(houseId) + '/layout', null, baseUrl)
}

function putLayout(houseId, version, layout, baseUrl) {
  return request('PUT', path.v2HouseLayoutPrefix + encodeURIComponent(houseId) + '/layout', {
    version,
    layout
  }, baseUrl)
}

module.exports = {
  getLayout,
  putLayout
}
