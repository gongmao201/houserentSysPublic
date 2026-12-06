// pages/chat/list.js · 聊天会话列表（阶段三 chat-mvp）
// 仅展示本人参与的会话；点击进入 room 页轮询收发文本消息。
const api = require('../../config/api')
const path = require('../../config/path')

const STATUS = {
  0: { text: '正常', type: 'success' },
  1: { text: '已警告', type: 'warning' },
  2: { text: '租客禁言', type: 'danger' },
  3: { text: '房东禁言', type: 'danger' },
  4: { text: '已关闭', type: 'default' }
}

Page({
  data: {
    list: [],
    loading: true,
    error: false,
    loadedOnce: false,
    pageNo: 1,
    pageSize: 10,
    count: 0
  },

  onLoad() {
    this.load(true)
  },

  onShow() {
    // 从聊天室返回时刷新（可能有新消息/状态变化）
    if (this.data.loadedOnce) this.load(true)
  },

  onPullDownRefresh() {
    this.load(true, () => wx.stopPullDownRefresh())
  },

  decorate(c) {
    const st = STATUS[c.status] || { text: c.statusText || '未知', type: 'default' }
    return Object.assign({}, c, {
      statusText: st.text,
      tagType: st.type
    })
  },

  load(reset, done) {
    const pageNo = reset ? 1 : this.data.pageNo + 1
    this.setData({ loading: true, error: false })
    api.get(path.path.v2ChatConversations, { page: pageNo, pageSize: this.data.pageSize })
      .then((res) => {
        if (res && String(res.code) === '200' && res.data) {
          const rows = (res.data.list || []).map((c) => this.decorate(c))
          this.setData({
            list: reset ? rows : this.data.list.concat(rows),
            count: res.data.count || 0,
            pageNo: pageNo,
            loadedOnce: true,
            loading: false
          })
        } else {
          this.setData({ loading: false, error: true })
        }
        if (done) done()
      })
      .catch(() => {
        this.setData({ loading: false, error: true })
        if (done) done()
      })
  },

  retry() {
    this.load(true)
  },

  onOpen(e) {
    const c = e.currentTarget.dataset.item
    if (!c || !c.id) return
    // 会话 id/house/状态带入 room 页，避免 room 再拉会话详情
    wx.navigateTo({
      url: '/pages/chat/room?convId=' + c.id +
        '&houseId=' + (c.houseId || '') +
        '&status=' + (c.status == null ? 0 : c.status) +
        '&landlordId=' + (c.landlordId || '') +
        '&tenantId=' + (c.tenantId || '')
    })
  }
})
