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

  loadList() {
    if (this.data.loading) return
    this.setData({ loading: true })
    api.post(path.path.findViewApplyPage + '?pageNo=1&pageSize=50', {}).then(res => {
      const body = res.data || {}
      const list = (body.list || []).filter(item => Number(item.state) === 0).map(item => {
        const h = item.houseResource || {}
        const addr = [h.province, h.city, h.county, h.address].filter(Boolean).join('')
        return Object.assign({}, item, {
          _title: (Number(h.rentType) === 0 ? '整租' : '合租') + ' · ' + (h.houseType || '房源'),
          _addr: addr || '地址待补充',
          _time: item.viewTime || '待确认',
          _pic: h.picList && h.picList.length ? this.data.picLocal + h.picList[0].url : '/images/icon/icon_home.png'
        })
      })
      this.setData({ list, loading: false })
    }).catch(err => {
      console.log(err)
      this.setData({ list: [], loading: false })
    })
  },

  handle(e) {
    const id = e.currentTarget.dataset.id
    const state = Number(e.currentTarget.dataset.state)
    const action = state === 1 ? '通过' : '拒绝'
    wx.showModal({
      title: '处理看房申请',
      content: '确定' + action + '这条看房申请吗？',
      success: res => {
        if (!res.confirm) return
        api.post(path.path.saveViewApply, { id, state }).then(res => {
          if (!(res.code === '200' || res.code === 200)) {
            throw new Error((res && res.message) || '操作失败')
          }
          wx.showToast({ title: '已' + action, icon: 'success' })
          this.loadList()
        }).catch(err => {
          console.log(err)
          wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' })
        })
      }
    })
  },

  toHouse(e) {
    const id = e.currentTarget.dataset.house
    if (id) wx.navigateTo({ url: '/pages/index/houseInfo/houseInfo?id=' + id })
  }
})

