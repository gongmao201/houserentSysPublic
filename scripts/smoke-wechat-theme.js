#!/usr/bin/env node
/**
 * 小程序主题/连接配置专项烟测（无需微信开发者工具）：
 *  1) config/env.js：develop 回退、trial/release 缺地址 fail-fast、非法 override 报错、合法 override 生效
 *  2) utils/theme-colors.js：生成物与 styles/tokens.wxss 一致，rgba() 派生正确
 *  3) custom-tab-bar：route 规范化、按当前页高亮、房东/管理员隐藏 AI tab
 * 用法：node scripts/smoke-wechat-theme.js
 */
const fs = require('fs')
const path = require('path')
const assert = require('assert')

const ROOT = path.resolve(__dirname, '..')
const WX = path.join(ROOT, 'hrent-wechat')
let passed = 0
function ok(name, fn) {
  fn()
  passed++
  console.log('  [PASS] ' + name)
}

// ---------- 1) env.js ----------
let storage = {}
global.wx = {
  getStorageSync: (k) => storage[k] || '',
  setStorageSync: (k, v) => { storage[k] = v },
  removeStorageSync: (k) => { delete storage[k] }
}
const env = require(path.join(WX, 'config/env.js'))
const HOSTS = { develop: 'http://127.0.0.1:8888/hrent/', trial: '', release: '' }

ok('develop 正常解析 baseUrl / picLocal', () => {
  global.__wxConfig = { envVersion: 'develop' }
  storage = {}
  const r = env.resolve(HOSTS)
  assert.strictEqual(r.env, 'develop')
  assert.strictEqual(r.baseUrl, 'http://127.0.0.1:8888/hrent/')
  assert.strictEqual(r.picLocal, 'http://127.0.0.1:8888/hrent/images')
})

ok('release 缺地址不再静默回退 127.0.0.1（fail-fast）', () => {
  global.__wxConfig = { envVersion: 'release' }
  storage = {}
  assert.throws(() => env.resolve(HOSTS), /后端地址未配置.*release/)
})

ok('trial 缺地址 fail-fast', () => {
  global.__wxConfig = { envVersion: 'trial' }
  storage = {}
  assert.throws(() => env.resolve(HOSTS), /后端地址未配置.*trial/)
})

ok('非法 __host_override 给出格式错误提示', () => {
  global.__wxConfig = { envVersion: 'develop' }
  storage = { __host_override: '127.0.0.1:8888' }
  assert.throws(() => env.resolve(HOSTS), /格式不正确/)
})

ok('合法 __host_override 覆盖并自动补尾斜杠', () => {
  storage = { __host_override: ' https://api.example.com/hrent ' }
  const r = env.resolve(HOSTS)
  assert.strictEqual(r.baseUrl, 'https://api.example.com/hrent/')
})

// ---------- 2) theme-colors.js 与 tokens.wxss 一致 ----------
const tokensText = fs.readFileSync(path.join(WX, 'styles/tokens.wxss'), 'utf8')
const tokens = {}
tokensText.replace(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g, (_, k, v) => { tokens[k] = v.trim() })
const C = require(path.join(WX, 'utils/theme-colors.js'))
ok('theme-colors 主色/价格/文字色与 tokens.wxss 同值', () => {
  assert.strictEqual(C.brandPrimary, tokens['--brand-primary'])
  assert.strictEqual(C.colorPrice, tokens['--color-price'])
  assert.strictEqual(C.bgPage, tokens['--bg-page'])
  assert.strictEqual(C.textMuted, tokens['--text-muted'])
  assert.strictEqual(C.textInverse, tokens['--text-inverse'])
})
ok('theme-colors.rgba() 正确派生透明色', () => {
  assert.strictEqual(C.rgba('#0B6EF8', 0.16), 'rgba(11, 110, 248, 0.16)')
  assert.strictEqual(C.rgba(C.brandDanger, 0.5), 'rgba(192, 57, 43, 0.5)')
})

// ---------- 3) custom-tab-bar ----------
let compDef = null
global.Component = (def) => { compDef = def }
global.getCurrentPages = () => [{ route: 'pages/ai/recommend' }]
require(path.join(WX, 'custom-tab-bar/index.js'))

function makeInst(role) {
  storage = role === undefined ? {} : { loginData: { role: role } }
  const inst = {
    data: { list: [], current: '' },
    setData(obj) { Object.assign(this.data, obj) }
  }
  Object.keys(compDef.methods).forEach((m) => { inst[m] = compDef.methods[m].bind(inst) })
  return inst
}

ok('attached 按真实路由高亮 AI 选房（不依赖页面漏调 sync）', () => {
  const inst = makeInst(0)
  compDef.lifetimes.attached.call(inst)
  assert.strictEqual(inst.data.current, '/pages/ai/recommend')
  assert.strictEqual(inst.data.list.length, 4)
  const ai = inst.data.list.find((t) => t.pagePath === '/pages/ai/recommend')
  assert.strictEqual(ai.src, 'icon_ai_select.png')
  assert.strictEqual(inst.data.list.find((t) => t.pagePath === '/pages/index/index').src, 'icon_home.png')
})

ok('sync 规范化无前导斜杠/带 query 的路径', () => {
  const inst = makeInst(0)
  inst.sync('pages/userInfo/message/message?from=push')
  assert.strictEqual(inst.data.current, '/pages/userInfo/message/message')
  assert.strictEqual(inst.data.list.find((t) => t.pagePath === '/pages/userInfo/message/message').src, 'icon_message_select.png')
})

ok('房东/管理员隐藏 AI 选房 tab，当前页仍高亮', () => {
  const inst = makeInst(1)
  inst.sync('/pages/index/index')
  assert.strictEqual(inst.data.list.length, 3)
  assert.ok(!inst.data.list.some((t) => t.pagePath === '/pages/ai/recommend'))
  assert.strictEqual(inst.data.list.find((t) => t.pagePath === '/pages/index/index').src, 'icon_home_select.png')
})

ok('4 个 tab 的图标文件齐全（含 _select）', () => {
  ;['home', 'ai', 'message', 'my'].forEach((n) => {
    ;['', '_select'].forEach((s) => {
      assert.ok(fs.existsSync(path.join(WX, 'images/icon', 'icon_' + n + s + '.png')), 'icon_' + n + s + '.png')
    })
  })
})

console.log('SMOKE-WECHAT-THEME PASSED: ' + passed + ' 项')
