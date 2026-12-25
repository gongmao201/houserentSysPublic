const app = getApp()
import api from '../../../config/api'
import path from '../../../config/path'
const auth = require('../../../utils/auth')

Page({
  data: {
    list: [],
    loading: false,
    // [docs61-a11y] 失败不再落成「暂无正在租的房源」空态
    error: false,
    // [D-02] 未登录单独成态，别用数据空态冒充
    needLogin: false,
    picLocal: app.globalData.picLocal
  },

  onShow() {
    // [D-02] 未登录直接进引导态，连请求都不发（发了也只会被请求层补一次静默重登）
    if (!auth.hasLogin()) {
      this.setData({ list: [], loading: false, error: false, needLogin: true })
      return
    }
    this.setData({ needLogin: false })
    this.loadList()
  },

  loadList() {
    if (this.data.loading) return
    this.setData({ loading: true, error: false, needLogin: false })
    api.post(path.path.findRentingHousePage, { pageNo: 1, pageSize: 20 }).then(res => {
      // [D-02] 鉴权失效时请求层是 resolve 业务体，必须比空列表先判
      if (auth.isAuthFail(res)) {
        this.setData({ list: [], loading: false, needLogin: true })
        return
      }
      const body = res.data || {}
      const list = (body.list || []).map(item => this.decorate(item))
      this.setData({ list, loading: false, error: false })
    }).catch(err => {
      console.log(err)
      // [A-C3] 登录态失效进 needLogin，与「加载失败」分开
      const needLogin = auth.isAuthError(err)
      this.setData({ loading: false, error: !needLogin, needLogin })
    })
  },

  retry() {
    this.loadList()
  },

  goLogin() {
    auth.goLogin()
  },

  decorate(h) {
    const addr = [h.province, h.city, h.county, h.address].filter(Boolean).join('')
    return Object.assign({}, h, {
      _title: (Number(h.rentType) === 0 ? '整租' : '合租') + ' · ' + (h.houseType || '房源'),
      _addr: addr || '地址待补充',
      _price: h.rentPrice != null ? h.rentPrice : (h.price != null ? h.price : ''),
      // [UI-13] 无图置空，由 wxml 统一插画兜底
      _pic: h.picList && h.picList.length ? this.data.picLocal + h.picList[0].url : ''
    })
  },

  toHouse(e) {
    const id = e.currentTarget.dataset.id
    if (id) wx.navigateTo({ url: '/pages/index/houseInfo/houseInfo?id=' + id })
  }
})

