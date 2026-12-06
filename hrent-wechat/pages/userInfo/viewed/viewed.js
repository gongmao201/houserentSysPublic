const app = getApp()
import api from '../../../config/api'
import path from '../../../config/path'

Page({
  data: {
    list: [],
    loading: false,
    picLocal: app.globalData.picLocal
  },

  onShow() {
    this.loadList()
  },

  // [UI-D8] 空态「去逛逛」回首页
  toIndex() {
    wx.switchTab({ url: '/pages/index/index' })
  },

  loadList() {
    if (this.data.loading) return
    this.setData({ loading: true })
    api.post(path.path.findViewedHousePage, { pageNo: 1, pageSize: 20 }).then(res => {
      const body = res.data || {}
      const list = (body.list || []).map(item => this.decorate(item))
      this.setData({ list, loading: false })
    }).catch(err => {
      console.log(err)
      this.setData({ list: [], loading: false })
    })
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

