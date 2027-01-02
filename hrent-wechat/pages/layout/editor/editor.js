const model = require('./layout-model')
const api = require('./api')
const auth = require('../../../utils/auth')
const themeColors = require('../../../utils/theme-colors')
const app = getApp()

const MODE_LABEL = {
  select: '选择',
  wall: '画墙',
  door: '门',
  window: '窗',
  delete: '删除',
  comment: '留言'
}

Page({
  data: {
    houseId: '',
    mode: 'select',
    doorWidth: 90,
    version: 0,
    layout: null,
    status: '输入房源 ID 后加载户型',
    selectedLabel: '未选中',
    canUndo: false,
    canRedo: false,
    loading: false,
    saving: false,
    hasToken: false,
    needLogin: false,
    commentVisible: false,
    commentText: '',
    pendingPoint: null
  },

  onLoad(options) {
    // [A-S2] 不再接受 query 传入的 baseUrl：后端地址只认 config/host.js，
    // 外部链接无法把请求（连同 token）指向任意域名。
    const houseId = options && options.houseId ? decodeURIComponent(options.houseId) : ''
    this.setData({
      houseId,
      hasToken: !!wx.getStorageSync('token')
    })
    this.history = null
    this.selected = null
    this.touchStart = null
    this.preview = null
    this.ready = false
    if (houseId) this.loadLayout()
  },

  onReady() {
    this.initCanvas()
  },

  onShow() {
    this.setData({ hasToken: !!wx.getStorageSync('token') })
  },

  initCanvas() {
    const query = wx.createSelectorQuery().in(this)
    query.select('#layoutCanvas').fields({ node: true, size: true, rect: true }).exec((res) => {
      const item = res && res[0]
      if (!item || !item.node) {
        this.setData({ status: 'canvas 初始化失败，请退出页面重进' })
        return
      }
      const canvas = item.node
      const ctx = canvas.getContext('2d')
      const info = wx.getSystemInfoSync()
      const dpr = info.pixelRatio || 1
      const width = item.width || 320
      const height = item.height || 420
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.scale(dpr, dpr)
      this.canvas = canvas
      this.ctx = ctx
      this.canvasW = width
      this.canvasH = height
      this.canvasRect = { left: item.left || 0, top: item.top || 0 }
      this.computeViewport()
      this.ready = true
      this.redraw()
    })
  },

  computeViewport() {
    const pad = 22
    const bw = model.BOUNDS[2] - model.BOUNDS[0]
    const bh = model.BOUNDS[3] - model.BOUNDS[1]
    const scale = Math.min((this.canvasW - pad * 2) / bw, (this.canvasH - pad * 2) / bh)
    this.scale = Math.max(scale, 0.05)
    this.offsetX = (this.canvasW - bw * this.scale) / 2
    this.offsetY = (this.canvasH - bh * this.scale) / 2
  },

  loadLayout() {
    const houseId = (this.data.houseId || '').trim()
    if (!houseId) {
      wx.showToast({ title: '请输入房源 ID', icon: 'none' })
      return
    }
    this.setData({ loading: true, status: '正在读取户型…', needLogin: false })
    this.history = null
    this.selected = null
    this.preview = null
    this.setData({
      layout: null,
      version: 0,
      selectedLabel: '未选中',
      canUndo: false,
      canRedo: false
    }, () => this.redraw())
    api.getLayout(houseId).then((res) => {
      const code = Number(res && res.code)
      if (code === 200 && res.data) {
        const layout = res.data.layout || model.emptyLayout()
        this.history = new model.LayoutHistory(layout)
        this.selected = null
        this.setData({
          layout,
          version: Number(res.data.version) || 0,
          loading: false,
          canUndo: false,
          canRedo: false,
          selectedLabel: '未选中',
          status: `已加载 ${houseId}，版本 v${Number(res.data.version) || 0}`
        }, () => this.redraw())
      } else {
        this.setData({
          loading: false,
          status: (res && res.message) || '读取失败'
        })
        wx.showToast({ title: (res && res.message) || '读取失败', icon: 'none' })
      }
    }).catch((err) => {
      // [A-S2/A-C3] 登录态失效必须显式进未登录态：以前分包请求层把 code 600 当成功返回，
      // 编辑器会以「空户型」照常渲染，用户点保存就可能覆盖房东真实数据。
      const authFail = auth.isAuthError(err)
      this.setData({
        loading: false,
        needLogin: authFail,
        hasToken: !!wx.getStorageSync('token'),
        status: authFail ? '登录已过期，请重新登录后再编辑' : '网络错误，读取失败'
      }, () => this.redraw())
      if (authFail) {
        wx.showModal({
          title: '登录已过期',
          content: '户型数据需要登录后才能读取，是否前往登录？',
          confirmText: '去登录',
          success(r) {
            if (r.confirm) auth.goLogin()
          }
        })
        return
      }
      wx.showToast({ title: (err && (err.errMsg || err.message)) || '网络错误', icon: 'none' })
    })
  },

  onHouseInput(e) {
    this.setData({ houseId: e.detail.value })
  },

  // [A-S2] 未登录引导：小程序没有独立登录页，账号入口在「我的」tab
  goLogin() {
    auth.goLogin()
  },

  setMode(e) {
    const mode = e.currentTarget.dataset.mode
    this.setData({
      mode,
      status: mode === 'wall'
        ? '在网格上拖拽画一个房间，松手生成四面墙'
        : (mode === 'door' || mode === 'window')
          ? '先点选墙段，再点墙上的位置放门/窗'
          : mode === 'comment'
            ? '点击画布添加留言标注'
            : mode === 'delete'
              ? '点击墙/门窗/房间/留言删除；删墙会级联删除门窗'
              : '点击选择墙、门窗、房间或留言'
    })
    this.preview = null
    this.redraw()
  },

  setDoorWidth(e) {
    this.setData({ doorWidth: Number(e.currentTarget.dataset.width) || 90 })
  },

  readPoint(e, useChanged) {
    if (!this.scale) return null
    const list = useChanged && e.changedTouches && e.changedTouches.length
      ? e.changedTouches
      : (e.touches || [])
    if (!list.length) return null
    const t = list[0]
    let x = t.x
    let y = t.y
    if (typeof x !== 'number') x = (t.clientX || 0) - (this.canvasRect ? this.canvasRect.left : 0)
    if (typeof y !== 'number') y = (t.clientY || 0) - (this.canvasRect ? this.canvasRect.top : 0)
    const raw = [
      model.clamp((x - this.offsetX) / this.scale, model.BOUNDS[0], model.BOUNDS[2]),
      model.clamp((y - this.offsetY) / this.scale, model.BOUNDS[1], model.BOUNDS[3])
    ]
    return {
      x,
      y,
      cm: raw,
      snapped: [model.snap(raw[0]), model.snap(raw[1])]
    }
  },

  onTouchStart(e) {
    if (!this.data.layout) return
    const p = this.readPoint(e)
    if (!p) return
    this.touchStart = p
    if (this.data.mode === 'wall') {
      this.preview = {
        x1: p.snapped[0],
        y1: p.snapped[1],
        x2: p.snapped[0],
        y2: p.snapped[1]
      }
      this.redraw()
    }
  },

  onTouchMove(e) {
    if (!this.preview || !this.touchStart) return
    const p = this.readPoint(e)
    if (!p) return
    this.preview = {
      x1: this.touchStart.snapped[0],
      y1: this.touchStart.snapped[1],
      x2: p.snapped[0],
      y2: p.snapped[1]
    }
    this.redraw()
  },

  onTouchEnd(e) {
    if (!this.data.layout) return
    const start = this.touchStart
    const p = this.readPoint(e, true) || start
    this.touchStart = null
    if (!p || !start) return

    if (this.data.mode === 'wall') {
      const preview = this.preview
      this.preview = null
      if (!preview) {
        this.redraw()
        return
      }
      const result = model.createRoom(
        this.data.layout,
        preview.x1, preview.y1, preview.x2, preview.y2
      )
      if (result.error) {
        this.setData({ status: result.error })
        wx.showToast({ title: result.error, icon: 'none' })
        this.redraw()
        return
      }
      this.commitLayout(result.layout, { type: 'room', id: result.roomId }, '已生成房间与四面墙')
      return
    }

    if (this.data.mode === 'comment') {
      this.setData({
        commentVisible: true,
        commentText: '',
        pendingPoint: [model.snap(p.cm[0]), model.snap(p.cm[1])]
      })
      return
    }

    const hit = model.hitTest(this.data.layout, p.cm, this.toleranceCm())
    if (!hit) {
      this.selected = null
      this.setData({ selectedLabel: '未选中' })
      this.redraw()
      return
    }

    if (this.data.mode === 'delete') {
      const next = model.deleteEntity(this.data.layout, hit.type, hit.id)
      const extra = hit.type === 'wall' ? '，关联门窗已级联删除' : ''
      this.selected = null
      this.commitLayout(next, null, `已删除${this.hitLabel(hit.type)}${extra}`)
      return
    }

    if (this.data.mode === 'door' || this.data.mode === 'window') {
      this.placeOpening(hit, p)
      return
    }

    this.selected = { type: hit.type, id: hit.id, wallId: hit.wallId }
    this.setData({ selectedLabel: `${this.hitLabel(hit.type)} · ${hit.id}` })
    this.redraw()
  },

  placeOpening(hit, point) {
    let wallId = this.selected && this.selected.type === 'wall' ? this.selected.id : null
    if (hit && hit.type === 'wall') wallId = hit.id
    if (hit && (hit.type === 'door' || hit.type === 'window')) wallId = hit.wallId
    if (!wallId) {
      wx.showToast({ title: '请先点选一面墙', icon: 'none' })
      return
    }
    const wall = model.findWall(this.data.layout, wallId)
    if (!wall) return
    const width = this.data.doorWidth
    const offset = model.projectOffset(wall, point.cm) - width / 2
    const result = model.addOpening(this.data.layout, wallId, this.data.mode, offset, width)
    if (result.error) {
      this.setData({ status: result.error })
      wx.showToast({ title: result.error, icon: 'none' })
      return
    }
    this.commitLayout(result.layout, { type: this.data.mode, id: result.id, wallId }, `已放置${MODE_LABEL[this.data.mode]} ${width / 100}m`)
  },

  toleranceCm() {
    if (!this.scale) return 25
    return Math.max(18, Math.min(60, 11 / this.scale))
  },

  hitLabel(type) {
    return { wall: '墙段', door: '门', window: '窗', room: '房间', comment: '留言' }[type] || '图元'
  },

  commitLayout(layout, selected, status) {
    if (!this.history) {
      this.history = new model.LayoutHistory(layout)
    }
    this.history.push(layout)
    this.selected = selected || null
    this.setData({
      layout,
      selectedLabel: selected ? `${this.hitLabel(selected.type)} · ${selected.id}` : '未选中',
      canUndo: this.history.canUndo(),
      canRedo: this.history.canRedo(),
      status: status || '已修改'
    }, () => this.redraw())
  },

  undo() {
    if (!this.history) return
    const layout = this.history.undo()
    if (!layout) return
    this.selected = null
    this.setData({
      layout,
      selectedLabel: '未选中',
      canUndo: this.history.canUndo(),
      canRedo: this.history.canRedo(),
      status: '已撤销'
    }, () => this.redraw())
  },

  redo() {
    if (!this.history) return
    const layout = this.history.redo()
    if (!layout) return
    this.selected = null
    this.setData({
      layout,
      selectedLabel: '未选中',
      canUndo: this.history.canUndo(),
      canRedo: this.history.canRedo(),
      status: '已重做'
    }, () => this.redraw())
  },

  onCommentInput(e) {
    this.setData({ commentText: e.detail.value || '' })
  },

  cancelComment() {
    this.setData({ commentVisible: false, commentText: '', pendingPoint: null })
  },

  confirmComment() {
    const text = (this.data.commentText || '').trim()
    if (!text) {
      wx.showToast({ title: '请输入留言内容', icon: 'none' })
      return
    }
    const point = this.data.pendingPoint || [0, 0]
    const next = model.clone(this.data.layout)
    next.comments.push({
      id: model.newId('c'),
      position: point,
      height: 120,
      author: this.currentAuthor(),
      text,
      createdAt: new Date().toISOString()
    })
    this.setData({ commentVisible: false, commentText: '', pendingPoint: null })
    this.commitLayout(next, null, '已添加留言')
  },

  currentAuthor() {
    const loginData = wx.getStorageSync('loginData') || {}
    const uid = loginData.id || loginData.userId || ''
    return uid ? `user:${uid}` : 'user:editor'
  },

  saveLayout() {
    if (!this.data.layout) {
      wx.showToast({ title: '请先加载户型', icon: 'none' })
      return
    }
    if (!wx.getStorageSync('token')) {
      wx.showToast({ title: '请先登录房东账号', icon: 'none' })
      return
    }
    this.setData({ saving: true, status: '正在保存…' })
    api.putLayout(
      this.data.houseId,
      this.data.version,
      this.data.layout
    ).then((res) => {
      const code = Number(res && res.code)
      if (code === 200 && res.data) {
        const version = Number(res.data.version) || (this.data.version + 1)
        this.setData({
          version,
          saving: false,
          status: `已保存，版本 v${version}`
        })
        wx.showToast({ title: '保存成功', icon: 'success' })
      } else if (code === 409) {
        this.setData({ saving: false, status: '版本冲突，请重新加载' })
        wx.showModal({
          title: '版本冲突',
          content: '户型已被其他窗口修改，请点“重载”后重新编辑。',
          showCancel: false
        })
      } else if (code === 403) {
        this.setData({ saving: false, status: '无保存权限' })
        wx.showToast({ title: '仅房东或管理员可保存', icon: 'none' })
      } else {
        this.setData({ saving: false, status: (res && res.message) || '保存失败' })
        wx.showToast({ title: (res && res.message) || '保存失败', icon: 'none' })
      }
    }).catch((err) => {
      // [A-S2] 保存走到这里可能是登录态失效（请求层 reject），要显示 needLogin 而不是「网络错误」；
      // 此时绝不能清掉本地编辑结果，用户登录后改完仍可直接再保存。
      const authFail = auth.isAuthError(err)
      this.setData({
        saving: false,
        needLogin: authFail,
        hasToken: !!wx.getStorageSync('token'),
        status: authFail ? '登录已过期，请重新登录后重试保存' : '网络错误，保存失败'
      })
      if (authFail) {
        wx.showModal({
          title: '登录已过期',
          content: '本次改动仍在页面上，登录后请再点一次「保存」。',
          confirmText: '去登录',
          success(r) {
            if (r.confirm) auth.goLogin()
          }
        })
        return
      }
      wx.showToast({ title: (err && (err.errMsg || err.message)) || '网络错误', icon: 'none' })
    })
  },

  toCanvas(point) {
    return [
      this.offsetX + point[0] * this.scale,
      this.offsetY + point[1] * this.scale
    ]
  },

  redraw() {
    if (!this.ready || !this.ctx) return
    const ctx = this.ctx
    const w = this.canvasW
    const h = this.canvasH
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = themeColors.bgPage
    ctx.fillRect(0, 0, w, h)
    this.drawGrid(ctx)

    const layout = this.data.layout
    if (!layout) {
      ctx.fillStyle = themeColors.textMuted
      ctx.font = '14px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('输入房源 ID 并加载后开始编辑', w / 2, h / 2)
      return
    }

    this.drawRooms(ctx, layout)
    this.drawWalls(ctx, layout)
    this.drawOpenings(ctx, layout)
    this.drawComments(ctx, layout)
    this.drawPreview(ctx)
    ctx.textAlign = 'left'
    ctx.fillStyle = themeColors.textMuted
    ctx.font = '11px sans-serif'
    ctx.fillText(`0.5m 网格 · ${layout.walls.length} 墙 / ${layout.rooms.length} 房间`, 12, h - 12)
  },

  drawGrid(ctx) {
    const step = model.SNAP
    const maxX = model.BOUNDS[2]
    const maxY = model.BOUNDS[3]
    ctx.lineWidth = 1
    for (let x = 0; x <= maxX; x += step) {
      const p = this.toCanvas([x, 0])
      const q = this.toCanvas([x, maxY])
      ctx.strokeStyle = x % 100 === 0 ? themeColors.borderBase : themeColors.borderHairline
      ctx.beginPath()
      ctx.moveTo(p[0], p[1])
      ctx.lineTo(q[0], q[1])
      ctx.stroke()
    }
    for (let y = 0; y <= maxY; y += step) {
      const p = this.toCanvas([0, y])
      const q = this.toCanvas([maxX, y])
      ctx.strokeStyle = y % 100 === 0 ? themeColors.borderBase : themeColors.borderHairline
      ctx.beginPath()
      ctx.moveTo(p[0], p[1])
      ctx.lineTo(q[0], q[1])
      ctx.stroke()
    }
  },

  drawRooms(ctx, layout) {
    for (const room of layout.rooms || []) {
      if (!room.polygon || room.polygon.length < 3) continue
      const selected = this.selected && this.selected.type === 'room' && this.selected.id === room.id
      ctx.beginPath()
      room.polygon.forEach((pt, i) => {
        const p = this.toCanvas(pt)
        if (i === 0) ctx.moveTo(p[0], p[1])
        else ctx.lineTo(p[0], p[1])
      })
      ctx.closePath()
      ctx.fillStyle = selected ? themeColors.rgba(themeColors.brandPrimary, 0.16) : themeColors.rgba(themeColors.brandPrimary, 0.06)
      ctx.fill()
      if (selected) {
        ctx.strokeStyle = themeColors.brandPrimary
        ctx.lineWidth = 2
        ctx.stroke()
      }
      const cx = room.polygon.reduce((sum, pt) => sum + pt[0], 0) / room.polygon.length
      const cy = room.polygon.reduce((sum, pt) => sum + pt[1], 0) / room.polygon.length
      const center = this.toCanvas([cx, cy])
      ctx.fillStyle = themeColors.colorInfo
      ctx.font = '11px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(room.name || '房间', center[0], center[1])
    }
  },

  drawWalls(ctx, layout) {
    for (const wall of layout.walls || []) {
      const a = this.toCanvas(wall.from)
      const b = this.toCanvas(wall.to)
      const selected = this.selected && this.selected.type === 'wall' && this.selected.id === wall.id
      ctx.lineCap = 'round'
      ctx.lineWidth = selected ? 8 : 5
      ctx.strokeStyle = selected ? themeColors.brandPrimary : themeColors.textBody
      ctx.beginPath()
      ctx.moveTo(a[0], a[1])
      ctx.lineTo(b[0], b[1])
      ctx.stroke()
    }
  },

  drawOpenings(ctx, layout) {
    const drawOne = (item, type) => {
      const wall = model.findWall(layout, item.wallId)
      if (!wall) return
      const from = model.pointOnWall(wall, item.offset)
      const to = model.pointOnWall(wall, item.offset + item.width)
      const a = this.toCanvas(from)
      const b = this.toCanvas(to)
      const selected = this.selected && this.selected.type === type && this.selected.id === item.id
      const gap = Math.max(8, (wall.thickness || 24) * this.scale + 4)
      ctx.lineCap = 'butt'
      ctx.lineWidth = gap
      ctx.strokeStyle = themeColors.bgPage
      ctx.beginPath()
      ctx.moveTo(a[0], a[1])
      ctx.lineTo(b[0], b[1])
      ctx.stroke()

      ctx.lineWidth = selected ? 6 : 4
      ctx.strokeStyle = type === 'door' ? themeColors.colorWarning : themeColors.brandPrimary
      ctx.beginPath()
      ctx.moveTo(a[0], a[1])
      ctx.lineTo(b[0], b[1])
      ctx.stroke()

      if (type === 'door') {
        const dx = b[0] - a[0]
        const dy = b[1] - a[1]
        const radius = Math.max(8, Math.hypot(dx, dy))
        const angle = Math.atan2(dy, dx)
        ctx.strokeStyle = themeColors.colorWarning
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.arc(a[0], a[1], radius, angle, angle + Math.PI / 2)
        ctx.stroke()
      }
    }
    ;(layout.doors || []).forEach((item) => drawOne(item, 'door'))
    ;(layout.windows || []).forEach((item) => drawOne(item, 'window'))
  },

  drawComments(ctx, layout) {
    for (const comment of layout.comments || []) {
      const p = this.toCanvas(comment.position || [0, 0])
      const selected = this.selected && this.selected.type === 'comment' && this.selected.id === comment.id
      ctx.beginPath()
      ctx.arc(p[0], p[1], selected ? 10 : 8, 0, Math.PI * 2)
      ctx.fillStyle = selected ? themeColors.brandPrimary : themeColors.colorWarning
      ctx.fill()
      ctx.strokeStyle = themeColors.textInverse
      ctx.lineWidth = 2
      ctx.stroke()
      ctx.fillStyle = themeColors.textInverse
      ctx.font = 'bold 10px sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('C', p[0], p[1] + 3)
    }
  },

  drawPreview(ctx) {
    if (!this.preview || this.data.mode !== 'wall') return
    const a = this.toCanvas([this.preview.x1, this.preview.y1])
    const b = this.toCanvas([this.preview.x2, this.preview.y2])
    const left = Math.min(a[0], b[0])
    const top = Math.min(a[1], b[1])
    const width = Math.abs(b[0] - a[0])
    const height = Math.abs(b[1] - a[1])
    ctx.fillStyle = themeColors.rgba(themeColors.brandPrimary, 0.10)
    ctx.fillRect(left, top, width, height)
    ctx.setLineDash([6, 4])
    ctx.strokeStyle = themeColors.brandPrimary
    ctx.lineWidth = 2
    ctx.strokeRect(left, top, width, height)
    ctx.setLineDash([])
  }
})
