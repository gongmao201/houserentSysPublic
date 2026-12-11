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

  const rooms = await page.evaluate(() => window.__floorplanRooms())
  const target = rooms
    .filter((room) => (room.functionType ?? 'other') !== 'corridor' && room.area > 8)
    .sort((left, right) => right.area - left.area)[0]
  check('找到可布管房间', Boolean(target), target ? `${target.name} ${target.area.toFixed(1)}㎡` : 'none')
  if (!target) throw new Error('no room')

  const view = await page.evaluate(() => window.__floorplanView())
  const canvas = await page.locator('.floorplan-canvas__surface').boundingBox()
  const toScreen = (x, y) => ({
    x: canvas.x + view.offsetX + x * view.scale,
    y: canvas.y + view.offsetY + y * view.scale,
  })
  const p1 = toScreen(target.x + target.width * 0.24, target.y + target.height * 0.35)
  const p2 = toScreen(target.x + target.width * 0.72, target.y + target.height * 0.68)

  await page.locator('.tool', { hasText: '管线' }).click()
  await page.waitForSelector('.utility-palette')
  await page.locator('.utility-chip', { hasText: '给水' }).click()
  await page.mouse.click(p1.x, p1.y)
  await page.waitForTimeout(300)
  await page.mouse.click(p2.x, p2.y)
  await page.waitForTimeout(450)

  const routePanel = page.locator('.selection-body', { hasText: '给水管' })
  check('2D 两点自动生成给水管', await routePanel.count() > 0)
  const routeMeta = await page.evaluate(() => {
    const utility = window.__floorplanUtility?.() ?? { points: [], routes: [] }
    return { points: utility.points.length, routes: utility.routes.length }
  })
  check('内存管线数量', routeMeta.points === 2 && routeMeta.routes === 1, JSON.stringify(routeMeta))

  await page.screenshot({ path: `${SHOTS}/124-utility-2d-lpipe.png` })

  if (await routePanel.count()) {
    await routePanel.getByRole('button', { name: '泄漏' }).click()
    await page.waitForTimeout(300)
    const activeLeak = await routePanel.locator('button.is-active', { hasText: '泄漏' }).count()
    check('管段状态可改为泄漏', activeLeak === 1)
  }

  await page.locator('.save-button').click()
  await page.waitForTimeout(700)
  const saved = await snapshotLayout()
  const route = saved.data.utility.routes[0]
  const axisAligned = route.path.slice(1).every((point, index) => {
    const previous = route.path[index]
    return Math.abs(point.x - previous.x) < 0.01 || Math.abs(point.y - previous.y) < 0.01
  })
  check(
    '管线保存且正交',
    Boolean(route) && saved.data.schemaVersion === 5 && axisAligned,
    route ? `${route.kind} ${route.status} ${route.path.length}点` : 'no route',
  )
  check('保存后状态为 LEAK', route?.status === 'LEAK', route?.status)

  // 3D：LEAK 闪红停流；屋顶关闭时管线可见。
  await page.goto(`${BASE}/#/viewer`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.scene-stage__canvas canvas', { timeout: 25000 }).catch(() => null)
  await page.waitForTimeout(1600)
  await page.screenshot({ path: `${SHOTS}/125-utility-3d-leak.png` })
  check('3D 场景已渲染', await page.locator('.scene-stage__canvas canvas').count() > 0)
  const stage = await page.locator('.scene-stage').boundingBox()
  if (stage) {
    await page.mouse.move(stage.x + stage.width * 0.58, stage.y + stage.height * 0.52)
    for (let index = 0; index < 4; index += 1) {
      await page.mouse.wheel(0, -360)
      await page.waitForTimeout(250)
    }
    await page.waitForTimeout(900)
    await page.screenshot({ path: `${SHOTS}/128-utility-3d-leak-close.png` })
  }

  // BROKEN：直接走 API，验证 3D 断管表达。
  const broken = await snapshotLayout()
  broken.data.utility.routes[0].status = 'BROKEN'
  await fetch(`${API}/layouts/${LAYOUT_ID}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      version: broken.version,
      data: { ...broken.data, version: broken.version, updatedAt: new Date().toISOString() },
    }),
  })
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForTimeout(1600)
  await page.screenshot({ path: `${SHOTS}/126-utility-3d-broken.png` })
  const brokenStage = await page.locator('.scene-stage').boundingBox()
  if (brokenStage) {
    await page.mouse.move(
      brokenStage.x + brokenStage.width * 0.58,
      brokenStage.y + brokenStage.height * 0.52,
    )
    for (let index = 0; index < 4; index += 1) {
      await page.mouse.wheel(0, -360)
      await page.waitForTimeout(250)
    }
    await page.waitForTimeout(900)
    await page.screenshot({ path: `${SHOTS}/129-utility-3d-broken-close.png` })
  }

  // 2D 刷新后仍能读到 LEAK/BROKEN 状态与完整度项。
  await page.goto(`${BASE}/#/floorplan`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.floorplan-canvas')
  await page.waitForTimeout(700)
  const health = await page.locator('.health-item', { hasText: '管线覆盖' }).innerText().catch(() => '')
  check('完整度出现管线覆盖', health.includes('管线覆盖'), health.replace(/\s+/g, ' ').slice(0, 80))

  // 547×567：工具栏 + 管线面板不横向溢出。
  await page.setViewportSize({ width: 547, height: 567 })
  await page.waitForTimeout(700)
  await page.locator('.tool', { hasText: '管线' }).click()
  await page.waitForTimeout(500)
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    palette: document.querySelector('.utility-palette')?.getBoundingClientRect().right ?? 0,
  }))
  check(
    '547×567 无横向溢出',
    overflow.scrollWidth <= overflow.innerWidth + 1 && overflow.palette <= overflow.innerWidth,
    JSON.stringify(overflow),
  )
  await page.screenshot({ path: `${SHOTS}/127-utility-compact.png` })
} finally {
  try {
    await context.close()
    const restored = await restoreLayout(backup)
    check('演示户型已恢复', restored)
  } finally {
    await browser.close()
  }
  if (consoleErrors.length) {
    console.log('CONSOLE_ERRORS')
    consoleErrors.slice(0, 10).forEach((item) => console.log(item))
  }
  console.log(`RESULT ${results.filter((item) => item.ok).length}/${results.length}`)
  if (results.some((item) => !item.ok)) process.exitCode = 1
}
