import { chromium } from 'playwright-core'

const BASE = 'http://127.0.0.1:5173'
const API = 'http://127.0.0.1:8000/api/v1'
const SHOTS = 'C:/Users/Administrator/Doubao/chats/2026-12-06/new-chat/landlord-sandbox/docs/screenshots'
const LAYOUT_ID = 'wutong-co-living-02'
const bookingName = `验收租客-${Date.now().toString().slice(-4)}`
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
    const payload = {
      version: latest.version,
      data: { ...backup.data, version: latest.version, updatedAt: new Date().toISOString() },
    }
    const response = await fetch(`${API}/layouts/${LAYOUT_ID}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (response.ok) return true
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
  return false
}

async function readUnderlay(page) {
  return page.evaluate((layoutId) => {
    const key = `landlord-sandbox:underlay:${layoutId}`
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  }, LAYOUT_ID)
}

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})

const backup = await snapshotLayout()
const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 })
const page = await context.newPage()
let createdBookingId = ''

try {
  await page.goto(`${BASE}/#/floorplan`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.floorplan-canvas', { timeout: 20000 })
  await page.waitForTimeout(500)

  // 1. 底图：拖动 + 滚轮缩放 + 两点校准
  await page.getByRole('button', { name: '描图', exact: true }).click()
  await page.locator('.underlay-file').setInputFiles('e2e/sample-floorplan.png')
  await page.waitForSelector('.underlay-controls', { timeout: 15000 })
  await page.waitForTimeout(500)

  const beforeDrag = await readUnderlay(page)
  await page.getByRole('button', { name: '画布拖动' }).click()
  const canvasBox = await page.locator('.floorplan-canvas__surface').boundingBox()
  const dragStartX = canvasBox.x + canvasBox.width * 0.42
  const dragStartY = canvasBox.y + canvasBox.height * 0.4
  await page.mouse.move(dragStartX, dragStartY)
  await page.mouse.down()
  await page.mouse.move(dragStartX + 120, dragStartY + 80, { steps: 12 })
  await page.mouse.up()
  await page.waitForTimeout(500)
  const afterDrag = await readUnderlay(page)
  check(
    '底图可整张拖动',
    Boolean(afterDrag) && Math.abs(afterDrag.x - beforeDrag.x) > 30 && Math.abs(afterDrag.y - beforeDrag.y) > 20,
    `Δx=${(afterDrag?.x - beforeDrag?.x).toFixed(0)}cm Δy=${(afterDrag?.y - beforeDrag?.y).toFixed(0)}cm`,
  )

  const beforeZoom = await readUnderlay(page)
  await page.mouse.move(dragStartX + 120, dragStartY + 80)
  await page.mouse.wheel(0, -140)
  await page.waitForTimeout(450)
  const afterZoom = await readUnderlay(page)
  check(
    '滚轮以光标为锚点缩放底图',
    Boolean(afterZoom) && afterZoom.width > beforeZoom.width * 1.05,
    `${beforeZoom.width.toFixed(0)} → ${afterZoom.width.toFixed(0)}cm`,
  )

  await page.getByRole('button', { name: '两点校准' }).click()
  const view = await page.evaluate(() => window.__floorplanView())
  const toScreen = (x, y) => ({
    x: canvasBox.x + view.offsetX + x * view.scale,
    y: canvasBox.y + view.offsetY + y * view.scale,
  })
  const a = { x: canvasBox.x + canvasBox.width * 0.34, y: canvasBox.y + canvasBox.height * 0.42 }
  const b = { x: a.x + 200, y: a.y }
  await page.mouse.click(a.x, a.y)
  await page.waitForTimeout(200)
  await page.mouse.click(b.x, b.y)
  await page.waitForTimeout(250)
  const calibrationText = await page.locator('.underlay-calibrate__state').innerText()
  check('两点校准记录图上线段', calibrationText.includes('已选'), calibrationText)
  await page.screenshot({ path: `${SHOTS}/109-underlay-calibrate.png` })

  const beforeCalibrate = await readUnderlay(page)
  await page.locator('.underlay-calibrate input[type="number"]').fill('2')
  await page.getByRole('button', { name: '应用比例' }).click()
  await page.waitForTimeout(500)
  const afterCalibrate = await readUnderlay(page)
  check(
    '按真实米数改写底图比例',
    Boolean(afterCalibrate) && Math.abs(afterCalibrate.width / beforeCalibrate.width - view.scale) < 0.08,
    `${beforeCalibrate.width.toFixed(0)} → ${afterCalibrate.width.toFixed(0)}cm，期望比 ${view.scale.toFixed(2)}`,
  )

  // 2. 四段墙自动闭合
  await page.locator('.tool', { hasText: '墙体' }).click()
  await page.locator('.wall-mode-switch button', { hasText: '单段墙' }).click()
  const rect = [
    { x: 250, y: 1100, w: 400, h: 0 },
    { x: 650, y: 1100, w: 0, h: 300 },
    { x: 650, y: 1400, w: -400, h: 0 },
    { x: 250, y: 1400, w: 0, h: -300 },
  ]
  console.log('view', JSON.stringify(view), 'canvas', JSON.stringify(canvasBox))
  const wallCounts = [await page.evaluate(() => window.__floorplanWalls().length)]
  for (const edge of rect) {
    const start = toScreen(edge.x, edge.y)
    const end = toScreen(edge.x + edge.w, edge.y + edge.h)
    if (edge === rect[0]) {
      console.log('start', JSON.stringify(start), 'hit', await page.evaluate(({ x, y }) => {
        const el = document.elementFromPoint(x, y)
        return el ? `${el.tagName}.${el.className}` : 'none'
      }, start))
    }
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(end.x, end.y, { steps: 10 })
    await page.mouse.up()
    await page.waitForTimeout(400)
    wallCounts.push(await page.evaluate(() => window.__floorplanWalls().length))
  }
  console.log('wall counts', wallCounts.join(' → '))
  await page.waitForTimeout(600)
  const roomsBefore = await page.evaluate(() => window.__floorplanRooms().length)
  await page.getByRole('button', { name: '闭合墙线' }).click()
  await page.waitForTimeout(1000)
  const roomsAfter = await page.evaluate(() => window.__floorplanRooms().length)
  const closedToast = await page.locator('.toast').last().innerText().catch(() => '')
  const closedNow = await page.evaluate(() =>
    window.__floorplanRooms().some((room) => room.x === 250 && room.y === 1100 && room.width === 400 && room.height === 300),
  )
  check(
    '四段外墙闭合为房间',
    roomsAfter > roomsBefore && closedNow,
    `${roomsBefore} → ${roomsAfter} 间 · ${closedToast.replace(/\s+/g, ' ')}`,
  )
  await page.screenshot({ path: `${SHOTS}/110-close-wall-room.png` })

  // 3. 租客预约状态回显 / 房东确认
  const guest = await browser.newPage({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 })
  await guest.goto(`${BASE}/#/viewer?guest=1`, { waitUntil: 'networkidle' })
  await guest.waitForSelector('.tour-panel', { timeout: 20000 })
  await guest.locator('.tour-tabs button', { hasText: '预约看房' }).click()
  await guest.waitForTimeout(350)
  const slots = guest.locator('.tour-slots button')
  const slotCount = await slots.count()
  for (let i = 0; i < slotCount; i += 1) {
    const button = slots.nth(i)
    if (!(await button.isDisabled())) {
      await button.click()
      break
    }
  }
  await guest.locator('.tour-name input').fill(bookingName)
  await guest.locator('.tour-book__submit').click()
  await guest.waitForSelector('.tour-book__status', { timeout: 8000 })
  const pendingText = await guest.locator('.tour-book__status').innerText()
  check('租客提交后立即看到待确认状态', pendingText.includes('待房东确认'), pendingText.replace(/\s+/g, ' '))

  createdBookingId = await guest.evaluate(() => {
    const raw = localStorage.getItem('landlord-sandbox:tour-booking')
    return raw ? JSON.parse(raw).id : ''
  })
  if (!createdBookingId) throw new Error('预约号未写入本机快照')
  await fetch(`${API}/tour-bookings/${createdBookingId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'CONFIRMED' }),
  })
  await guest.reload({ waitUntil: 'networkidle' })
  await guest.waitForSelector('.tour-panel', { timeout: 20000 })
  await guest.locator('.tour-tabs button', { hasText: '预约看房' }).click()
  await guest.waitForSelector('.tour-book__status.is-confirmed', { timeout: 8000 })
  const confirmedText = await guest.locator('.tour-book__status').innerText()
  check('房东确认后租客看到确认卡', confirmedText.includes('房东已确认'), confirmedText.replace(/\s+/g, ' '))
  await guest.screenshot({ path: `${SHOTS}/111-booking-confirmed-guest.png` })

  // 4. 第一人称到站提示：把行走起点放进客厅，进入漫游后移动触发
  await guest.evaluate((layoutId) => {
    const key = `landlord-sandbox:viewer:${layoutId}`
    const stored = localStorage.getItem(key)
    const state = stored
      ? JSON.parse(stored)
      : { schemaVersion: 4, layoutVersion: 1, interactionState: {} }
    state.walkPose = { x: 11.25, y: 1.62, z: 3.6, yaw: 0, pitch: 0 }
    state.schemaVersion = 4
    localStorage.setItem(key, JSON.stringify(state))
  }, LAYOUT_ID)
  await guest.reload({ waitUntil: 'networkidle' })
  await guest.waitForSelector('.tour-panel', { timeout: 20000 })
  if (await guest.locator('.tour-pill').count()) {
    await guest.locator('.tour-pill__actions button', { hasText: '展开' }).click()
  }
  await guest.locator('.tour-tabs button', { hasText: '房屋构造' }).click()
  await guest.locator('.tour-walk-cta').click()
  await guest.waitForSelector('.walk-card', { timeout: 10000 })
  const sceneBox = await guest.locator('.scene-stage__canvas canvas').boundingBox()
  await guest.mouse.click(sceneBox.x + sceneBox.width / 2, sceneBox.y + sceneBox.height / 2)
  await guest.waitForTimeout(700)
  await guest.keyboard.down('w')
  await guest.waitForTimeout(450)
  await guest.keyboard.up('w')
  await guest.waitForTimeout(600)
  const arrivalText = await guest.locator('.walk-arrival').innerText().catch(() => '')
  check(
    '进入房间弹出到站提示',
    /客厅|卧室|厨房|卫生间|走廊|阳台|书房/.test(arrivalText),
    arrivalText.replace(/\s+/g, ' '),
  )
  await guest.screenshot({ path: `${SHOTS}/112-walk-arrival-hint.png` })
  await guest.keyboard.press('Escape')
  await guest.close()
} catch (error) {
  check('验收脚本无异常中断', false, String(error?.message ?? error))
  console.error(error)
} finally {
  if (createdBookingId) {
    await fetch(`${API}/tour-bookings/${createdBookingId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'CANCELLED' }),
    }).catch(() => {})
  }
  await context.close().catch(() => {})
  await browser.close().catch(() => {})
  const restored = await restoreLayout(backup)
  console.log(`${restored ? 'RESTORED' : 'RESTORE_FAILED'} layout ${LAYOUT_ID}`)
  const failed = results.filter((item) => !item.ok)
  console.log(`SUMMARY ${results.length - failed.length}/${results.length} passed`)
  if (failed.length) process.exitCode = 1
}
