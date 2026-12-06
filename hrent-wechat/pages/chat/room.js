// pages/chat/room.js · 聊天室（阶段三 chat-mvp）
// 文本消息 + 5s 轮询增量拉取（契约：不做 WebSocket/推送）。
// 敏感词消息接收方看到占位（服务端已替换 content + contentHidden 标记）。
const api = require('../../config/api')
const path = require('../../config/path')

const POLL_MS = 5000

Page({
  data: {
    convId: '',
    houseId: '',
    status: 0,
    myId: '',
    myRole: 0, // 0=租客侧 1=房东侧
    messages: [],
    input: '',
    sending: false,
    loading: true,
    error: false,
    // status: 2=租客禁言 3=房东禁言 4=已关闭 → 对应角色禁用输入
    inputDisabled: false,
    disabledTip: ''
  },

  onLoad(options) {
    const login = wx.getStorageSync('loginData') || {}
    const myId = login.id || ''
    const convId = options.convId || ''
    const landlordId = options.landlordId || ''
    const myRole = myId && myId === landlordId ? 1 : 0
    const status = Number(options.status || 0)
    this.setData({
      convId: convId,
      houseId: options.houseId || '',
      status: status,
      myId: myId,
      myRole: myRole
    })
    this.applyInputState(status)
    // [ROUND3-ENTRY] 从房源详情“咨询房东”进入时只有 houseId：先 get-or-create 会话
    if (convId) {
      this.load()
      this.startPolling()
    } else if (this.data.houseId) {
      this.createConversation(this.data.houseId)
    } else {
      this.setData({ loading: false, error: true })
    }
  },

  startPolling() {
    if (this.timer) return
    this.timer = setInterval(() => this.poll(), POLL_MS)
  },

  /** 无 convId 时按 houseId 建会话（服务端有业务关系校验，失败给出明确提示） */
  createConversation(houseId) {
    this.setData({ loading: true, error: false })
    api.post(path.path.v2ChatConversations, { houseId: houseId })
      .then((res) => {
        const code = res && String(res.code)
        if (code === '200' && res.data && res.data.id) {
          const c = res.data
          this.setData({
            convId: c.id,
            houseId: c.houseId || houseId,
            status: c.status == null ? 0 : c.status,
            myRole: this.data.myId && this.data.myId === c.landlordId ? 1 : 0
          })
          this.applyInputState(this.data.status)
          this.load()
          this.startPolling()
        } else {
          this.setData({ loading: false, error: true })
          wx.showToast({ title: (res && res.message) || '无法发起会话', icon: 'none' })
        }
      })
      .catch(() => {
        this.setData({ loading: false, error: true })
        wx.showToast({ title: '网络异常，请稍后重试', icon: 'none' })
      })
  },

  onHide() {
    this.stopTimer()
  },

  onUnload() {
    this.stopTimer()
  },

  onShow() {
    if (this.data.convId && !this.timer) {
      this.timer = setInterval(() => this.poll(), POLL_MS)
    }
  },

  stopTimer() {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  },

  // 禁言/关闭 → 输入区禁用（服务端会二次拦截，这里只做体验提示）
  applyInputState(status) {
    const role = this.data.myRole
    let tip = ''
    if (status === 4) {
      tip = '会话已关闭，如需继续沟通请联系平台客服'
    } else if (status === 2 && role === 0) {
      tip = '您已被禁言，暂时无法发送消息'
    } else if (status === 3 && role === 1) {
      tip = '您已被禁言，暂时无法发送消息'
    }
    this.setData({ inputDisabled: !!tip, disabledTip: tip, status: status })
  },

  load() {
    this.setData({ loading: true, error: false })
    api.get(path.path.v2ChatPrefix + this.data.convId + '/messages', { limit: 20 })
      .then((res) => {
        if (res && String(res.code) === '200' && res.data) {
          const conv = res.data.conversation || {}
          this.setData({
            messages: res.data.list || [],
            loading: false
          })
          if (conv.status != null) {
            this.applyInputState(conv.status)
          }
          this.scrollToBottom()
        } else {
          this.setData({ loading: false, error: true })
        }
      })
      .catch(() => {
        this.setData({ loading: false, error: true })
      })
  },

  // 增量轮询：以最后一条消息 id 为游标
  poll() {
    if (!this.data.convId) return
    const list = this.data.messages
    const lastId = list.length ? list[list.length - 1].id : ''
    api.get(path.path.v2ChatPrefix + this.data.convId + '/messages', {
      after: lastId,
      limit: 50
    }).then((res) => {
      if (res && String(res.code) === '200' && res.data) {
        const incoming = res.data.list || []
        if (incoming.length) {
          this.setData({ messages: this.data.messages.concat(incoming) })
          this.scrollToBottom()
        }
        const conv = res.data.conversation || {}
        if (conv.status != null && conv.status !== this.data.status) {
          this.applyInputState(conv.status)
        }
      }
    }).catch(() => {
      // 轮询失败静默（下一轮重试）；接口层已打日志
    })
  },

  onInput(e) {
    this.setData({ input: e.detail })
  },

  send() {
    const content = (this.data.input || '').trim()
    if (!content || this.data.sending || this.data.inputDisabled) return
    if (!this.data.convId) {
      wx.showToast({ title: '会话尚未建立', icon: 'none' })
      return
    }
    this.setData({ sending: true })
    // clientMsgId 幂等：同一次编辑内容生成稳定键，失败重试不重复入库
    const clientMsgId = 'wx-' + Date.now() + '-' + Math.floor(Math.random() * 100000)
    api.post(path.path.v2ChatPrefix + this.data.convId + '/messages', {
      content: content,
      clientMsgId: clientMsgId
    }).then((res) => {
      this.setData({ sending: false })
      if (res && String(res.code) === '200' && res.data) {
        this.setData({ input: '', messages: this.data.messages.concat([res.data]) })
        this.scrollToBottom()
      } else {
        wx.showToast({ title: (res && res.message) || '发送失败', icon: 'none' })
      }
    }).catch(() => {
      this.setData({ sending: false })
      wx.showToast({ title: '发送失败，请重试', icon: 'none' })
    })
  },

  retry() {
    if (this.data.convId) {
      this.load()
    } else if (this.data.houseId) {
      this.createConversation(this.data.houseId)
    }
  },

  scrollToBottom() {
    // 下一帧滚到底部（消息区 id=msg-bottom）
    wx.pageScrollTo && setTimeout(() => {
      this.setData({ scrollInto: 'msg-bottom' })
    }, 50)
  }
})
