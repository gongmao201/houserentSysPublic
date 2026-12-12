#!/usr/bin/env node
/**
 * 小程序页面烟测（无开发者工具也能跑）：
 * 用桩替掉 wx / getApp / Page，直接跑页面 onLoad，验证
 *   1) 接口路径能解析（不再出现 "Cannot read properties of undefined (reading 'indexOf')"）
 *   2) 数据装饰、排序、角色判定、状态分支的输出正确
 *   3) 600 未登录时走登录指引而不是空列表
 *
 * 用法：node scripts/smoke-wechat-pages.js   （有失败退出码 1，可挂 CI / pre-commit）
 */
const path = require('path')
const fs = require('fs')
const Module = require('module')
const ROOT = path.join(__dirname, '..', 'hrent-wechat')

let captured = null
global.Page = (o) => { captured = o }
global.getApp = () => ({ globalData: { baseUrl: 'http://stub/', fmtImg: (u) => 'IMG(' + u + ')' } })

const store = {}
const calls = []
const reply = { mode: 'ok' }
global.wx = {
  getStorageSync: (k) => store[k],
  setStorageSync: (k, v) => { store[k] = v },
  request: (opt) => {
    calls.push(opt.url.replace('http://stub/', ''))
    const url = opt.url
    let data
    if (reply.mode === 'unauthorized') data = { code: 600, message: '未登录' }
    else if (url.indexOf('api/v2/house/hot') >= 0) {
      data = { code: 200, data: { weights: '收藏×3 + 看房申请×2 + 租房申请×5', list: [
        { houseId: 11, rank: 1, address: '锦官苑 1栋101', area: 88, money: 3200, moneyFen: 320000, heatScore: 21, favoriteCount: 3, viewApplyCount: 6, rentApplyCount: 0, coverUrl: '/images/a.jpg', houseTypeStr: '两室一厅', rentType: 1 },
        { houseId: 12, rank: 2, address: '望江花园 3栋202', area: 120, money: 5000, moneyFen: 500000, heatScore: 14, favoriteCount: 2, viewApplyCount: 4, rentApplyCount: 0, houseTypeStr: '三室两厅', rentType: 2 }
      ] } }
    } else if (url.indexOf('findCollectionHousePage') >= 0) {
      data = { code: 200, data: { list: [{ id: 12 }], count: 1 } }
    } else if (url.indexOf('api/v2/contract/mine') >= 0) {
      data = { code: 200, data: { list: [{ id: 'c1', contractNo: 'HT-001', status: 'PENDING_TENANT', tenantId: 'u-1', landlordId: 'u-2', rentFen: 320000, depositFen: 640000, startDate: '2026-12-01', endDate: '2027-11-30', houseTitle: '锦官苑 1栋101' }], count: 1 } }
    } else if (url.indexOf('api/v2/contract/') >= 0) {
      data = { code: 200, data: { id: 'c1', contractNo: 'HT-001', status: 'PENDING_TENANT', tenantId: 'u-1', landlordId: 'u-2', rentFen: 320000, depositFen: 640000, payDay: 5, startDate: '2026-12-01', endDate: '2027-11-30', houseTitle: '锦官苑 1栋101', tenantName: '张三', landlordName: '李四', logs: [{ id: 1, action: 'SUBMIT', toStatus: 'PENDING_TENANT', createTime: '2026-12-11 10:00:00' }] } }
    } else data = { code: 200, data: {} }
    setTimeout(() => opt.success({ data }), 0)
  },
  showToast: (o) => calls.push('toast:' + o.title),
  showModal: () => {},
  navigateTo: (o) => calls.push('nav:' + o.url),
  switchTab: (o) => calls.push('tab:' + o.url),
  stopPullDownRefresh: () => {},
  // 请求层与页面还会用到的 API：缺一个桩，401/未登录分支就会以「桩不全」的形式炸掉整轮烟测
  removeStorageSync: (k) => { delete store[k] },
  showLoading: () => {},
  hideLoading: () => {},
  navigateBack: () => calls.push('back'),
  getSetting: (o) => setTimeout(() => o.success && o.success({ authSetting: {} }), 0),
  authorize: (o) => setTimeout(() => o.success && o.success(), 0),
  // wx.login 走 fail：让 loginWithWxCode 落到失败分支，验证 clearLogin 不炸、页面进引导态
  login: (o) => setTimeout(() => o.fail && o.fail({ errMsg: 'login:fail stub' }), 0)
}

const out = []
;(async () => {
  // 页面里 require 和 ESM import 两种写法都有；Node 的 require(esm) 不给相对路径补 .js，
  // 直接把 import 机械转成 require 后按 CJS 编译，被测代码保持原样。
  const load = (rel) => {
    captured = null
    const abs = path.join(ROOT, rel)
    delete require.cache[abs]
    const src = fs.readFileSync(abs, 'utf8')
      .replace(/^import\s+([\w$]+)\s+from\s+['"]([^'"]+)['"];?/gm, "const $1 = require('$2');")
    const m = new Module(abs, null)
    m.filename = abs
    m.paths = Module._nodeModulePaths(path.dirname(abs))
    m._compile(src, abs)
    return captured
  }

  // 1) 热榜：正常数据
  store.token = 'T'; store.loginData = { id: 'u-1', role: 0 }
  let page = load('pages/index/hotRank/hotRank.js')
  const ctx = Object.assign({}, page, { data: JSON.parse(JSON.stringify(page.data)), setData (d) { Object.assign(this.data, d) } })
  await ctx.load()  // onLoad 不返回 promise，直接调 load 才能等结果
  out.push(['hotRank', 'list=' + ctx.data.list.length, 'rank1=' + (ctx.data.list[0] || {}).rank, 'money=' + (ctx.data.list[0] || {}).moneyYuan, 'unit=' + (ctx.data.list[0] || {}).unitPrice, 'myBest=' + ctx.data.myBest, 'error=' + ctx.data.error])
  ctx.onSort({ currentTarget: { dataset: { key: 'priceDesc' } } })
  out.push(['hotRank.sort', ctx.data.list.map((x) => x.moneyYuan).join('>')])

  // 2) 热榜：600 未登录
  reply.mode = 'unauthorized'
  page = load('pages/index/hotRank/hotRank.js')
  const ctx2 = Object.assign({}, page, { data: JSON.parse(JSON.stringify(page.data)), setData (d) { Object.assign(this.data, d) } })
  await ctx2.load()
  out.push(['hotRank.600', 'needLogin=' + ctx2.data.needLogin, 'error=' + ctx2.data.error])
  reply.mode = 'ok'

  // 3) 合同列表
  // 上一轮 401 自动重登失败会走 clearLogin 清掉 token，这里恢复登录态再测正常数据链路
  store.token = 'T'; store.loginData = { id: 'u-1', role: 0 }
  page = load('pages/contract/list/list.js')
  const ctx3 = Object.assign({}, page, { data: JSON.parse(JSON.stringify(page.data)), setData (d) { Object.assign(this.data, d) } })
  ctx3.onLoad()
  await new Promise((r) => setTimeout(r, 10))
  out.push(['contract.list', 'list=' + ctx3.data.list.length, 'side=' + (ctx3.data.list[0] || {}).sideText, 'status=' + (ctx3.data.list[0] || {}).statusText, 'tabs=' + ctx3.data.tabs.length])

  // 4) 合同详情
  page = load('pages/contract/detail/detail.js')
  const ctx4 = Object.assign({}, page, { data: JSON.parse(JSON.stringify(page.data)), setData (d) { Object.assign(this.data, d) } })
  ctx4.onLoad({ id: 'c1' })
  await new Promise((r) => setTimeout(r, 10))
  out.push(['contract.detail', 'status=' + ctx4.data.statusText, 'actions=' + ctx4.data.actions.map((a) => a.key).join(','), 'logs=' + ctx4.data.logs.length, 'rent=' + ((ctx4.data.detail || {}).rentYuan)])

  // 5) 空路径守卫
  const api = require(path.join(ROOT, 'config/api.js'))
  await api.get(undefined).catch((e) => out.push(['guard', e.message.slice(0, 30)]))

  // 6) 房源卡归一化：接口原始对象 + 首页装饰对象两种入参
  let card = null
  global.Component = (o) => { card = o }
  delete require.cache[require.resolve(path.join(ROOT, 'components/house-card/index.js'))]
  require(path.join(ROOT, 'components/house-card/index.js'))
  const cardCtx = {
    data: {
      item: { id: 7, rentType: 0, houseType: '3室1厅', area: 88, money: 3200, officialScore: 4.5, province: '广东省', city: '广州市', county: '天河区', address: '某小区', tagList: [{ name: '近地铁' }], buildTime: 2015, picList: [{ url: '/a.jpg' }] },
      picBase: 'https://img',
      variant: 'list'
    },
    setData (d) { Object.assign(this.data, d) }
  }
  card.methods.build.call(cardCtx)
  const vm = cardCtx.data.vm
  out.push(['house-card', 'title=' + vm.title, 'unit=' + vm.unit, 'verified=' + vm.verified, 'cover=' + vm.cover])
  if (vm.title !== '整租 · 3室1厅 · 88㎡' || vm.unit !== '36.4 元/㎡/月' || !vm.verified) {
    throw new Error('house-card 归一化结果不符')
  }

  // 7) [D-01/D-02/D-03] 本轮测试报告缺陷的回归断言
  const mk = (p) => Object.assign({}, p, {
    data: JSON.parse(JSON.stringify(p.data)),
    setData (d) { Object.assign(this.data, d) }
  })
  const tick = () => new Promise((r) => setTimeout(r, 12))
  const anon = () => { delete store.token; delete store.loginData; store.isLogin = false }
  const logged = () => { store.token = 'T'; store.loginData = { id: 'u-1', role: 0 } }
  const checks = []
  const check = (label, cond, got) => {
    checks.push((cond ? '✓ ' : '✗ ') + label + ' → ' + got)
    if (!cond) throw new Error(label + ' 断言失败，实得 ' + got)
  }

  // 7.1 我正在租：未登录 = 引导态，且一个请求都不发（原来是发请求→拿到 600→渲染成「暂无正在租的房源」）
  anon()
  const before = calls.length
  let rc = mk(load('pages/userInfo/renting/renting.js'))
  rc.onShow(); await tick()
  check('D02 renting.needLogin', rc.data.needLogin === true, 'needLogin=' + rc.data.needLogin)
  check('D02 renting.noRequest', calls.length === before, '多发 ' + (calls.length - before) + ' 个请求')
  logged(); rc.onShow(); await tick()
  check('D02 renting.afterLogin', rc.data.needLogin === false, 'needLogin=' + rc.data.needLogin)

  // 7.2 我的收藏 / 账单 / 合同列表：同口径
  anon()
  let cc = mk(load('pages/userInfo/collection/collection.js')); cc.onLoad(); await tick()
  check('D02 collection.needLogin', cc.data.needLogin === true, 'needLogin=' + cc.data.needLogin)
  let bc = mk(load('pages/bill/list.js')); bc.onLoad(); await tick()
  check('D02 bill.needLogin', bc.data.needLogin === true, 'needLogin=' + bc.data.needLogin)
  let kt = mk(load('pages/contract/list/list.js')); kt.onLoad(); await tick()
  check('D02 contract.needLogin', kt.data.needLogin === true, 'needLogin=' + kt.data.needLogin)

  // 7.3 报修提交：未登录先引导；已登录但无生效租约直接空态，不再让用户填完表单才被拦
  anon()
  let sc = mk(load('pages/repair/submit.js')); sc.onLoad({}); await tick()
  check('D03 submit.needLogin', sc.data.needLogin === true, 'needLogin=' + sc.data.needLogin)
  logged()
  sc = mk(load('pages/repair/submit.js')); sc.onLoad({}); await tick()
  check('D03 submit.noLease', sc.data.noLease === true && sc.data.needLogin === false, 'noLease=' + sc.data.noLease)
  // 登录后回到本页要自动补拉（页面在栈里不会重新 onLoad）
  anon(); sc = mk(load('pages/repair/submit.js')); sc.onLoad({}); await tick(); logged(); sc.onShow(); await tick()
  check('D03 submit.recheckOnShow', sc.data.needLogin === false && sc.data.noLease === true, 'needLogin=' + sc.data.needLogin + ' noLease=' + sc.data.noLease)

  // 7.4 房源详情：默认不申请定位（app.json 已声明 scope.userLocation），点开关才授权
  logged()
  let hc = mk(load('pages/index/houseInfo/houseInfo.js')); hc.onLoad({ id: 'H1' }); await tick()
  check('D01 houseInfo.locDefaultOff', hc.data.showMyLocation === false, 'showMyLocation=' + hc.data.showMyLocation)
  hc.toggleMyLocation(); await tick()
  check('D01 houseInfo.locToggleOn', hc.data.showMyLocation === true, 'showMyLocation=' + hc.data.showMyLocation)

  out.forEach((r) => console.log('✓ ' + r.join(' | ')))
  console.log(checks.join('\n'))
  console.log('请求路径:', calls.filter((c) => c.indexOf('http') < 0).join(' ; '))
})().catch((e) => { console.error('✗ SMOKE FAIL:', e && e.message); process.exitCode = 1 })
