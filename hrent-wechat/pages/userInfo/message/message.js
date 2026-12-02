import api from '../../../config/api'
import path from '../../../config/path'

Page({
  data: {
    list: [],
    loading: false
  },

  onShow() {
    this.loadList()
  },

  loadList() {
    if (this.data.loading) return
    this.setData({ loading: true })
    api.post(path.path.findMessage, { pageNo: 1, pageSize: 20 }).then(res => {
      const body = res.data || {}
      const list = (body.list || []).map(item => Object.assign({}, item, {
        _read: Number(item.state) === 1,
        _time: this.formatTime(item.createDate)
      }))
      this.setData({ list, loading: false })
    }).catch(err => {
      console.log(err)
      this.setData({ list: [], loading: false })
    })
  },

  formatTime(value) {
    if (!value) return ''
    return String(value).replace('T', ' ').slice(0, 16)
  },

  openMessage(e) {
    const index = Number(e.currentTarget.dataset.index)
    const item = this.data.list[index]
    if (!item) return
    wx.showModal({
      title: item.title || '消息',
      content: item.text || '',
      showCancel: false,
      confirmText: '知道了'
    })
    if (!item._read) {
      api.post(path.path.changeMessage, { id: item.id, state: 1 }).then(res => {
        if (!(res.code === '200' || res.code === 200)) return
        const list = this.data.list.map(row => row.id === item.id
          ? Object.assign({}, row, { _read: true, state: 1 })
          : row)
        this.setData({ list })
      }).catch(err => console.log(err))
    }
  },

  deleteMessage(e) {
    const id = e.currentTarget.dataset.id
    wx.showModal({
      title: '删除消息',
      content: '确定删除这条消息吗？',
      success: res => {
        if (!res.confirm) return
        api.remove('message/delete?id=' + id).then(res => {
          if (!(res.code === '200' || res.code === 200)) {
            throw new Error((res && res.message) || '删除失败')
          }
          const list = this.data.list.filter(row => row.id !== id)
          this.setData({ list })
          wx.showToast({ title: '已删除', icon: 'success' })
        }).catch(err => {
          console.log(err)
          wx.showToast({ title: (err && err.message) || '删除失败', icon: 'none' })
        })
      }
    })
  }
})
