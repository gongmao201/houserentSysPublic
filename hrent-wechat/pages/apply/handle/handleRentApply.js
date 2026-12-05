const app = getApp()
import api from '../../../config/api'
import path from '../../../config/path'

const STATUS = {
  0: '申请中', 1: '房东已通过', 2: '未通过',
  3: '押金已付', 4: '押金未付', 5: '已完成'
}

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
    api.post(path.path.findRentApplyPage + '?pageNo=1&pageSize=50', {}).then(res => {
      const body = res.data || {}
      const list = (body.list || []).filter(item => Number(item.state) === 0 || Number(item.state) === 1).map(item => {
        const h = item.houseResource || {}
        const addr = [h.province, h.city, h.county, h.address].filter(Boolean).join('')
        const start = (item.startTime || '').slice(0, 10)
        const end = (item.endTime || '').slice(0, 10)
        return Object.assign({}, item, {
          _title: (Number(h.rentType) === 0 ? '整租' : '合租') + ' · ' + (h.houseType || '房源'),
          _addr: addr || '地址待补充',
          _time: start && end ? start + ' 至 ' + end : '未填写',
          _status: STATUS[item.state] || '状态未知',
          _pic: h.picList && h.picList.length ? this.data.picLocal + h.picList[0].url : '/images/icon/icon_home.png',
          _deposit: item.deposit == null ? '未设置' : item.deposit + ' 元'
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
    const actionMap = { 1: '通过', 2: '拒绝', 3: '确认押金已付', 4: '标记押金未付' }
    // [P0-07] 不再用通用 save 提交 state（那等于前端自证审批）：
    // 通过/拒绝走独立端点，押金登记走 deposit 端点，均由服务端校验房源归属
    const urlFor = () => {
      if (state === 1) return path.path.approveRentApply + id + '/approve'
      if (state === 2) return path.path.rejectRentApply + id + '/reject'
      return path.path.rentApplyDeposit + id + '/deposit'
    }
    const bodyFor = () => (state === 1 || state === 2 ? {} : { state })
    wx.showModal({
      title: '处理租房申请',
      content: '确定' + (actionMap[state] || '处理') + '这条申请吗？',
      success: res => {
        if (!res.confirm) return
        api.post(urlFor(), bodyFor()).then(res => {
          if (!(res.code === '200' || res.code === 200)) {
            throw new Error((res && res.message) || '操作失败')
          }
          wx.showToast({ title: '已处理', icon: 'success' })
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

