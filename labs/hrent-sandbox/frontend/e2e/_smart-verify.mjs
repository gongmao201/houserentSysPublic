import { chromium } from 'playwright-core'

const BASE = 'http://127.0.0.1:5173'
const API = 'http://127.0.0.1:8000/api/v1'
const SHOTS = 'C:/Users/Administrator/Doubao/chats/2026-12-06/new-chat/landlord-sandbox/docs/screenshots'
const LAYOUT_ID = 'wutong-co-living-02'
const results = []
const check = (name, ok, extra = '') => {
  results.push({ name, ok, extra })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` · ${extra}` : ''}`)
}

async function snapshotLayout() {
  const response = await fetch(`${API}/layouts/${LAYOUT_ID}`)
  if (!response.ok) throw new Error(`backup failed ${response.status}`)
  return response.json()
}

async function restoreLayout(backup) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const latest = await snapshotLayout()
    const response = await fetch(`${API}/layouts/${LAYOUT_ID}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: latest.version,
        data: { ...backup.data, version: latest.version, updatedAt: new Date().toISOString() },
      }),
    })
    if (response.ok) return true
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
  return false
}

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
const backup = await snapshotLayout()
const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 })
const page = await context.newPage()
const consoleErrors = []
page.on('pageerror', (error) => consoleErrors.push(error.message))
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text())
})

try {
  await page.goto(`${BASE}/#/floorplan`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.floorplan-canvas', { timeout: 20000 })
  await page.waitForTimeout(700)

  await page.locator('.tool', { hasText: '智能' }).click()
  await page.waitForSelector('.smart-palette')
  check('智能工具与调色板可见', await page.locator('.smart-palette').count() > 0)

  const templates = await page.locator('.smart-template').count()
  check('三套模板入口', templates === 3, `${templates} 个`)

  await page.locator('.smart-template', { hasText: '回家模式' }).click()
  await page.waitForTimeout(600)
  const afterTemplate = await page.evaluate(() => window.__floorplanSmart())
  await page.locator('.save-button').click()
  await page.waitForTimeout(900)
  const savedTemplate = await snapshotLayout()
  check('模板已写入后端', savedTemplate.data.smart.nodes.length === 2 && savedTemplate.data.smart.edges.length === 1, JSON.stringify({
    nodes: savedTemplate.data.smart.nodes.length,
    edges: savedTemplate.data.smart.edges.length,
  }))
  check('回家模板生成 2 节点 1 连线', afterTemplate.nodes.length === 2 && afterTemplate.edges.length === 1, JSON.stringify({
    nodes: afterTemplate.nodes.map((node) => node.subtype),
    edges: afterTemplate.edges.length,
  }))
  check('模板节点带房间与标签', afterTemplate.nodes.every((node) => node.roomId && node.config?.label))
  await page.screenshot({ path: `${SHOTS}/130-smart-home-template.png` })

  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('.floorplan-canvas', { timeout: 20000 })
  await page.waitForTimeout(700)
  const afterReload = await page.evaluate(() => window.__floorplanSmart())
  check('智能逻辑刷新后仍在', afterReload.nodes.length === 2 && afterReload.edges.length === 1)

  await page.locator('.tool', { hasText: '智能' }).click()
  await page.waitForSelector('.smart-palette')
  const canvas = await page.locator('.floorplan-canvas__surface').boundingBox()
  if (!canvas) throw new Error('no canvas')
  const view = await page.evaluate(() => window.__floorplanView())
  const existingScreens = afterReload.nodes.map((node) => ({
    x: canvas.x + view.offsetX + node.x * view.scale,
    y: canvas.y + view.offsetY + node.y * view.scale,
  }))
  const candidate = [
    [0.45, 0.18],
    [0.3, 0.12],
    [0.62, 0.16],
  ]
    .map(([rx, ry]) => ({ x: canvas.x + canvas.width * rx, y: canvas.y + canvas.height * ry }))
    .find((spot) => existingScreens.every((node) => Math.hypot(node.x - spot.x, node.y - spot.y) > 150))
  if (!candidate) throw new Error('no free spot')
  const point1 = candidate
  const point2 = { x: point1.x + 230, y: point1.y }

  await page.locator('.smart-chip', { hasText: 'AND' }).click()
  await page.mouse.click(point1.x, point1.y)
  await page.waitForTimeout(300)
  await page.locator('.smart-chip', { hasText: 'OR' }).click()
  await page.mouse.click(point2.x, point2.y)
  await page.waitForTimeout(350)
  const placed = await page.evaluate(() => window.__floorplanSmart())
  check('手动放置两个逻辑门', placed.nodes.length === 4, `${placed.nodes.length} 节点`)
  if (placed.nodes.length !== 4) throw new Error('logic nodes not placed')

  const nodes = placed.nodes.filter((node) => node.subtype === 'AND' || node.subtype === 'OR')
  const toScreen = (x, y) => ({
    x: canvas.x + view.offsetX + x * view.scale,
    y: canvas.y + view.offsetY + y * view.scale,
  })
  const from = nodes.find((node) => node.subtype === 'AND')
  const to = nodes.find((node) => node.subtype === 'OR')
  const andPos = toScreen(from.x, from.y)
  const orPos = toScreen(to.x, to.y)
  const andOut = { x: andPos.x + 104, y: andPos.y + 20 }
  const orIn = { x: orPos.x + 40, y: orPos.y + 20 }
  const orOut = { x: orPos.x + 104, y: orPos.y + 20 }
  const andIn = { x: andPos.x + 40, y: andPos.y + 20 }

  await page.mouse.move(andOut.x, andOut.y)
  await page.mouse.down()
  await page.mouse.move(orIn.x, orIn.y, { steps: 10 })
  await page.mouse.up()
  await page.waitForTimeout(400)
  const afterEdge = await page.evaluate(() => window.__floorplanSmart())
  check('拖拽建立 AND → OR 连线', afterEdge.edges.length === 2, `${afterEdge.edges.length} 连线`)

  await page.mouse.move(orOut.x, orOut.y)
  await page.mouse.down()
  await page.mouse.move(andIn.x, andIn.y, { steps: 10 })
  await page.mouse.up()
  await page.waitForTimeout(250)
  const afterCycle = await page.evaluate(() => window.__floorplanSmart())
  const toastText = (await page.locator('.toast').allInnerTexts().catch(() => [])).join(' | ')
  check('成环连线被拒绝', afterCycle.edges.length === 2, `${afterCycle.edges.length} 连线`)
  check('成环提示说明闭环', toastText.includes('闭环') || toastText.includes('成环'), toastText.replace(/\n/g, ' ').slice(0, 80))
  await page.screenshot({ path: `${SHOTS}/131-smart-cycle-rejected.png` })

  const sensor = afterTemplate.nodes.find((node) => node.subtype === 'door_magnet')
  const lamp = afterTemplate.nodes.find((node) => node.subtype === 'light')
  if (!sensor || !lamp) throw new Error('template nodes missing')
  await page.goto(`${BASE}/#/viewer`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.viewer-view', { timeout: 20000 })
  await page.waitForTimeout(800)
  await page.evaluate(
    ({ doorId, roomId }) => {
      const probe = window.__viewerSmart()
      probe.setLight(roomId, false)
      probe.setDoor(doorId, 0)
    },
    { doorId: sensor.config.doorId, roomId: lamp.roomId },
  )
  await page.waitForTimeout(500)
  const beforeOpen = await page.evaluate(() => window.__viewerSmart())
  await page.evaluate(({ doorId }) => window.__viewerSmart().setDoor(doorId, 72), { doorId: sensor.config.doorId })
  await page.waitForTimeout(600)
  const afterOpen = await page.evaluate(() => window.__viewerSmart())
  check('开门前灯是灭的', beforeOpen.lights[`light-${lamp.roomId}`] === false)
  check('3D 开门后门磁输出 true', afterOpen.values[sensor.id] === true, JSON.stringify(afterOpen.values))
  check('3D 开门后灯已点亮', afterOpen.lights[`light-${lamp.roomId}`] === true)
  await page.screenshot({ path: `${SHOTS}/132-smart-3d-door-light.png` })

  await page.setViewportSize({ width: 547, height: 567 })
  await page.goto(`${BASE}/#/floorplan`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.floorplan-canvas', { timeout: 20000 })
  await page.locator('.tool', { hasText: '智能' }).click()
  await page.waitForSelector('.smart-palette')
  await page.waitForTimeout(600)
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  check('547×567 无横向溢出', overflow.scrollWidth <= overflow.clientWidth + 1, JSON.stringify(overflow))
  await page.screenshot({ path: `${SHOTS}/133-smart-compact.png` })

  check('页面无运行时错误', consoleErrors.length === 0, consoleErrors.join(' | ').slice(0, 120))
} finally {
  const restored = await restoreLayout(backup)
  check('演示户型已恢复', restored)
  await browser.close()
}

const failed = results.filter((item) => !item.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exitCode = 1
