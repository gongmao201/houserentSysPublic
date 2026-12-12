// pages/contract/detail/detail.js · 合同详情与关键操作
// 状态机（后端 LeaseContractService 权威）：
//   DRAFT → PENDING_TENANT → PENDING_LANDLORD → PENDING_SIGN → SIGNED
//   签约前任一状态可 → CANCELLED；SIGNED 后只能「续租」
// 权限：后端 assertParty / assertLandlord 兜底；前端只按角色隐藏按钮，不作为安全边界。
const api = require('../../../config/api')
// path.js 导出的是 { path }，必须解构，否则 path.contractDetail 为 undefined
const { path } = require('../../../config/path')

const STATUS = {
  DRAFT: { text: '草稿', type: 'default', hint: '房东还在编辑条款，提交后才进入确认流程' },
  PENDING_TENANT: { text: '待租客确认', type: 'warning', hint: '等待租客确认租期、租金与押金' },
  PENDING_LANDLORD: { text: '待房东确认', type: 'warning', hint: '租客已确认，等待房东最后确认' },
  PENDING_SIGN: { text: '待签署', type: 'primary', hint: '双方已确认，签署后合同生效并生成租约' },
  SIGNED: { text: '已签署', type: 'success', hint: '合同已生效，可在「我的租约」查看履约信息' },
  CANCELLED: { text: '已取消', type: 'default', hint: '合同已取消，可让房东重新发起' }
}

// 操作日志中文口径：与后端 action 枚举一一对应
const ACTIONS = {
  CREATE: '创建草稿',
  UPDATE: '修改条款',
  SUBMIT: '提交租客确认',
  TENANT_CONFIRM: '租客确认',
  LANDLORD_CONFIRM: '房东确认',
  SIGN: '签署完成',
  CANCEL: '取消合同',
  RENEW: '发起续租'
}

const money = (fen) => {
  const v = (Number(fen) || 0) / 100
  return v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

const day = (s) => String(s || '').slice(0, 10)

const dt = (s) => String(s || '').slice(0, 16)

Page({
  data: {
    id: '',
    detail: null,
    statusText: '',
    statusType: 'default',
    statusHint: '',
    logs: [],
    actions: [],
    loading: true,
    error: false,
    acting: false
  },

  onLoad(options) {
    this.setData({ id: options.id || '' })
    this.load()
  },

  onPullDownRefresh() {
    // [D-04] 成功/失败都要停掉下拉动画，两条分支各写一次
    this.load().then(
      () => wx.stopPullDownRefresh(),
      () => wx.stopPullDownRefresh()
    )
  },

  load() {
    if (!this.data.id) {
      this.setData({ loading: false, error: true })
      return Promise.resolve()
    }
    this.setData({ loading: true, error: false })
    return api.get(path.contractDetail + this.data.id)
      .then((res) => {
        const d = (res && res.data) || null
        if (!d) {
          this.setData({ loading: false, error: true })
          return
        }
        const st = STATUS[d.status] || { text: d.status || '未知', type: 'default', hint: '' }
        const login = wx.getStorageSync('loginData') || {}
        // 统一转字符串比较：Long 与字符串 id 混用会让"我是租客"永远判 false
        const uid = login.id == null ? '' : String(login.id)
        const isTenant = !!uid && uid === String(d.tenantId == null ? '' : d.tenantId)
        const isLandlord = !!uid && uid === String(d.landlordId == null ? '' : d.landlordId)
        // 管理员只读：不提供签署/取消入口，避免越位操作
        const isAdmin = Number(login.role || 0) === 2

        this.setData({
          loading: false,
          detail: Object.assign({}, d, {
            rentYuan: money(d.rentFen),
            depositYuan: money(d.depositFen),
            startText: day(d.startDate),
            endText: day(d.endDate),
            createText: dt(d.createTime),
            addressText: d.houseTitle || '房源已下架',
            isTenant,
            isLandlord
          }),
          statusText: st.text,
          statusType: st.type,
          statusHint: st.hint,
          logs: (d.logs || []).map((l) => Object.assign({}, l, {
            actionText: ACTIONS[l.action] || l.action,
            timeText: dt(l.createTime),
            toText: STATUS[l.toStatus] ? STATUS[l.toStatus].text : l.toStatus
          })),
          actions: this.buildActions(d, { isTenant, isLandlord, isAdmin })
        })
      })
      .catch((err) => {
        console.error('[contract detail] load fail', err)
        this.setData({ loading: false, error: true })
      })
  },

  // 只返回「当前角色 + 当前状态」真正能点的按钮；服务端仍会二次校验
  buildActions(d, ctx) {
    const list = []
    if (ctx.isAdmin) return list
    const status = d.status
    if (status === 'PENDING_TENANT' && ctx.isTenant) {
      list.push({ key: 'tenant', text: '确认合同', type: 'primary', plain: false })
    }
    if (status === 'PENDING_LANDLORD' && ctx.isLandlord) {
      list.push({ key: 'landlord', text: '确认合同', type: 'primary', plain: false })
    }
    if (status === 'PENDING_SIGN' && (ctx.isTenant || ctx.isLandlord)) {
      list.push({ key: 'sign', text: '签署合同', type: 'primary', plain: false })
    }
    if (['DRAFT', 'PENDING_TENANT', 'PENDING_LANDLORD', 'PENDING_SIGN'].indexOf(status) >= 0) {
      list.push({ key: 'cancel', text: '取消合同', type: 'danger', plain: true })
    }
    return list
  },

  onAction(e) {
    if (this.data.acting) return
    const key = e.currentTarget.dataset.key
    const map = {
      tenant: { url: '/tenant-confirm', text: '确认合同', confirm: '确认接受这份合同的租期、租金与押金？' },
      landlord: { url: '/landlord-confirm', text: '确认合同', confirm: '确认租客已确认的条款并进入待签署？' },
      sign: { url: '/sign', text: '签署合同', confirm: '模拟签署后合同立即生效并生成租约，确认继续？' }
    }

    if (key === 'cancel') return this.cancelContract()
    const cfg = map[key]
    if (!cfg) return

    wx.showModal({
      title: cfg.text,
      content: cfg.confirm,
      confirmText: cfg.text,
      success: (r) => {
        if (!r.confirm) return
        this.doAction(cfg.url, {}, cfg.text)
      }
    })
  },

  cancelContract() {
    wx.showModal({
      title: '取消合同',
      content: '取消后合同不可恢复，需要重新发起。可填写取消原因（选填）',
      editable: true,
      placeholderText: '例如：租期调整，重新协商',
      confirmText: '确认取消',
      success: (r) => {
        if (!r.confirm) return
        this.doAction('/cancel', { reason: (r.content || '').trim() || '用户主动取消' }, '取消合同')
      }
    })
  },

  // 三个写操作共用一条链路：统一 loading / 状态码分支 / 成功后重拉
  doAction(suffix, body, label) {
    this.setData({ acting: true })
    api.post(path.contractDetail + this.data.id + suffix, body)
      .then((res) => {
        const code = res && res.code
        this.setData({ acting: false })
        if (code === 200) {
          wx.showToast({ title: label + '成功', icon: 'success' })
          this.load()
          return
        }
        this.handleBizError(code, res && res.message)
      })
      .catch((err) => {
        console.error('[contract detail] action fail', label, err)
        // [D-04] 解锁与提示都落在 catch 里，不再拖一条没有兜底的 .then
        this.setData({ acting: false })
        // 网络层拒绝（超时/断网）与业务失败分开提示，避免"操作成功"的错觉
        wx.showToast({ title: '网络异常，请稍后重试', icon: 'none' })
      })
  },

  // 409 是本项目最常见的冲突：别人先改了状态；403 是无权；其余按服务端 message 透传
  handleBizError(code, message) {
    if (code === 409) {
      wx.showToast({ title: '合同状态已变化，已为你刷新', icon: 'none' })
      this.load()
      return
    }
    if (code === 403) {
      wx.showToast({ title: message || '无权操作该合同', icon: 'none' })
      return
    }
    wx.showToast({ title: message || '操作失败，请重试', icon: 'none' })
  },

  retry() {
    this.load()
  },

  toLease() {
    wx.navigateTo({ url: '/pages/userInfo/renting/renting' })
  }
})
