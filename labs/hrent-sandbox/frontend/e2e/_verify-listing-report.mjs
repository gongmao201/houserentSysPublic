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
  for (let attempt = 0; attempt < 5; attempt += 1) {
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
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  return false
}

async function renameRoomFromCanvas(page, room, nextName) {
  await page.locator('.layer').filter({ hasText: room.name }).first().click()
  await page.waitForTimeout(400)
  const input = page.locator('label.field:has-text("房间名称") input').first()
  await input.waitFor({ state: 'visible', timeout: 8000 })
  const original = await input.inputValue()
  await input.fill(nextName)
  await input.press('Tab')
  await page.waitForTimeout(300)
  return original
}

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 })
const page = await context.newPage()
const consoleErrors = []
page.on('pageerror', (error) => consoleErrors.push(error.message))
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text())
})

let bookingId = null
let bookingClosed = false
let backup = null
let renamed = false

async function openGuest() {
  await page.goto(`${BASE}/#/viewer?guest=1`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="guest-listing-report"]', { timeout: 20000 })
  await page.waitForTimeout(700)
}

try {
  backup = await snapshotLayout()
  const targetRoom = backup.data.rooms.find((room) => room.id === 'room-750aa290')
  if (!targetRoom) throw new Error('room-750aa290 missing')

  // A. 同源：在户型页改房名 → 已保存 → 租客报告卡刷新后随变化
  await page.goto(`${BASE}/#/floorplan`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.floorplan-canvas', { timeout: 20000 })
  await page.waitForTimeout(600)
  const tempName = '验收采光房（临时）'
  const originalName = await renameRoomFromCanvas(page, targetRoom, tempName)
  await page.locator('.save-button').click()
  await page.waitForTimeout(900)
  const savedAfterRename = await snapshotLayout()
  const renamedRoom = savedAfterRename.data.rooms.find((room) => room.id === targetRoom.id)
  renamed = renamedRoom?.name === tempName
  check('户型页改房名并保存', renamed, `${originalName} -> ${renamedRoom?.name}`)

  await openGuest()
  const tempReport = await page.locator('[data-testid="guest-listing-report"]').innerText()
  check('报告卡随同一 Floorplan 改房名变化', tempReport.includes(tempName), tempName)

  const restored = await restoreLayout(backup)
  check('测试后恢复原户型版本', restored)
  renamed = false
  await openGuest()
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="guest-listing-report"]', { timeout: 20000 })
  const restoredReport = await page.locator('[data-testid="guest-listing-report"]').innerText()
  check('恢复后报告卡回到原房名', !restoredReport.includes(tempName), originalName)

  // B. 七类信息 + 人话房名 + 无 emoji
  const reportText = await page.locator('[data-testid="guest-listing-report"]').innerText()
  const cardCount = await page.locator('.report-card').count()
  check('guest=1 首屏打开房源报告', true)
  check('七类信息齐全', cardCount >= 7, `report-card=${cardCount}`)
  for (const label of ['户型', '面积', '朝向与采光', '家具清单', '水电燃气', '智能设备', '租金与费率']) {
    check(`报告卡含 ${label}`, reportText.includes(label))
  }
  const roomNames = await page.locator('.report-room__name').allInnerTexts()
  check(
    '技术房名转人话',
    roomNames.length > 0 && !roomNames.some((name) => /^房间\s*\d+/.test(name)),
    roomNames.join(' / '),
  )
  check('报告卡不含 emoji', !/\p{Extended_Pictographic}/u.test(reportText))
  await page.screenshot({ path: `${SHOTS}/134-guest-report.png` })

  // C. 偏好匹配实时 + localStorage + 刷新恢复
  const scoreBefore = Number((await page.locator('.match-ring strong').innerText()).replace(/\D/g, ''))
  await page.locator('.report-pref__budget input').nth(0).fill('6500')
  await page.locator('.report-pref__budget input').nth(1).fill('7000')
  await page.waitForTimeout(250)
  const scoreAfter = Number((await page.locator('.match-ring strong').innerText()).replace(/\D/g, ''))
  check('预算偏好实时改变匹配度', scoreAfter > scoreBefore, `${scoreBefore} -> ${scoreAfter}`)
  const preferenceKeys = await page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.includes('guest-preferences')),
  )
  check('偏好只写本地 localStorage', preferenceKeys.length === 1, preferenceKeys[0] ?? 'none')

  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="guest-listing-report"]', { timeout: 20000 })
  const persistedBudget = await page.locator('.report-pref__budget input').nth(0).inputValue()
  check('刷新后偏好仍在', persistedBudget === '6500', persistedBudget)

  // D. schemaVersion:1 假缓存被丢弃，页面不白屏
  await page.evaluate((layoutId) => {
    localStorage.setItem(
      `landlord-sandbox:viewer:${layoutId}`,
      JSON.stringify({
        schemaVersion: 1,
        layoutVersion: 1,
        floorLevel: 'top',
        roofVisible: true,
        cameraPreset: 'bedroom',
        interactionState: {},
      }),
    )
  }, LAYOUT_ID)
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="guest-listing-report"]', { timeout: 20000 })
  await page.waitForTimeout(600)
  const cacheAfterReload = await page.evaluate(
    (layoutId) => localStorage.getItem(`landlord-sandbox:viewer:${layoutId}`),
    LAYOUT_ID,
  )
  const cacheSchema = cacheAfterReload ? JSON.parse(cacheAfterReload).schemaVersion : null
  check('schemaVersion:1 旧缓存被丢弃并写回当前 schema', cacheSchema === 4, String(cacheSchema))
  check('丢弃旧缓存后不白屏', (await page.locator('.report-scroll').count()) === 1)

  // E. 预约闭环 + system 线程
  const guestName = `验收租客-${Math.floor(Math.random() * 9000 + 1000)}`
  await page.locator('.report-booking__form input').fill(guestName)
  await page.locator('.report-book-cta').click()
  await page.waitForSelector('.report-booking__status', { timeout: 10000 })
  const statusText = await page.locator('.report-booking__status').innerText()
  check('提交后显示待房东确认与预约号', statusText.includes('待房东确认') && statusText.includes('预约号'))
  const smallText = await page.locator('.report-booking__status small').innerText()
  bookingId = smallText.match(/tour-[a-z0-9]+/)?.[0] ?? null
  check('预约号可见', Boolean(bookingId), bookingId ?? 'none')

  if (bookingId) {
    const confirmed = await page.request.patch(`${API}/tour-bookings/${bookingId}`, {
      data: { status: 'CONFIRMED' },
    })
    check('房东确认接口 200', confirmed.ok(), String(confirmed.status()))
    const confirmedBody = await confirmed.json()
    check('确认响应带通知线程', confirmedBody.notifiedThreadId === 'thread-zhou', confirmedBody.notifiedThreadId)
    check('确认响应带 system 消息 ID', Boolean(confirmedBody.systemMessageId), confirmedBody.systemMessageId)

    await page.waitForFunction(
      () => document.querySelector('.report-status-chip')?.textContent?.includes('房东已确认'),
      null,
      { timeout: 18000 },
    )
    const confirmedText = await page.locator('.report-booking__status').innerText()
    check('15s 轮询内变为房东已确认', confirmedText.includes('房东已确认'), confirmedText.replace(/\s+/g, ' '))

    const threads = await (await page.request.get(`${API}/tenants/tenant-zhou/threads`)).json()
    const viewing = threads.threads.find((thread) => thread.id === 'thread-zhou')
    const systems = viewing.messages.filter((message) => message.sender === 'system')
    const notice = systems.find(
      (message) => message.meta?.bookingId === bookingId && message.content.includes('看房预约已确认'),
    )
    check('租客线程收到服务端 system 消息', Boolean(notice), notice?.id ?? 'none')
    check('system 正文含预约时段', Boolean(notice?.content.includes('周六上午 10:00')))
    check('system meta 无业务副作用', Boolean(notice?.meta && notice.meta.businessEffects === false), JSON.stringify(notice?.meta ?? {}))

    const cancelled = await page.request.patch(`${API}/tour-bookings/${bookingId}`, {
      data: { status: 'CANCELLED' },
    })
    bookingClosed = cancelled.ok()
  }

  // F. 定位：机位切换 + 房间地面高亮（data-focused-room 由 focusRoom 写入）
  await page.locator('.report-close').click()
  await page.waitForTimeout(500)
  check('进入 3D 关闭报告层', (await page.locator('[data-testid="guest-listing-report"]').count()) === 0)
  const reportButton = page.getByRole('button', { name: '房源报告' }).first()
  check('关闭后可从参观面板重开报告', await reportButton.isVisible())
  await reportButton.click()
  await page.waitForSelector('[data-testid="guest-listing-report"]', { timeout: 5000 })

  const firstRoom = page.locator('.report-room').filter({ hasText: '主卧' }).first()
  await firstRoom.click()
  await page.waitForTimeout(900)
  const focusedRoom = await page.locator('.scene-stage').getAttribute('data-focused-room')
  check('报告条目可定位并收起报告', (await page.locator('[data-testid="guest-listing-report"]').count()) === 0)
  check('3D 机位切换到目标房间并高亮', Boolean(focusedRoom), focusedRoom ?? 'none')
  await page.screenshot({ path: `${SHOTS}/137-guest-locate-room.png` })

  // G. 第一人称到站卡 + 下一站
  const walkButton = page.getByRole('button', { name: /第一人称|进屋走一圈/ }).first()
  if (await walkButton.isVisible()) {
    await walkButton.click()
    await page.waitForSelector('.walk-arrival', { timeout: 15000 })
    const arrivalText = await page.locator('.walk-arrival').innerText()
    check('到站卡显示报告条目', arrivalText.includes('采光') && arrivalText.includes('面积') && arrivalText.includes('家具'), arrivalText.replace(/\s+/g, ' '))
    const nextVisible = await page.locator('.walk-arrival__next').isVisible().catch(() => false)
    check('到站卡有下一站按钮', nextVisible)
    await page.screenshot({ path: `${SHOTS}/138-guest-arrival-next.png` })
    if (nextVisible) {
      const before = await page.locator('.walk-arrival strong').innerText()
      await page.locator('.walk-arrival__next').click()
      await page.waitForTimeout(500)
      const after = await page.locator('.walk-arrival strong').innerText()
      check('下一站切换到另一房间', before !== after, `${before} -> ${after}`)
    }
  } else {
    check('可进入第一人称导览', false)
  }

  // H. 1512×900 与 547×567 均无横向溢出
  await page.keyboard.press('Escape').catch(() => {})
  await page.setViewportSize({ width: 1512, height: 900 })
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="guest-listing-report"]', { timeout: 20000 })
  await page.waitForTimeout(500)
  const wide = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    report: document.querySelector('.report-scroll')?.scrollWidth ?? 0,
    client: document.documentElement.clientWidth,
  }))
  check('1512×900 无横向溢出', wide.doc <= 1512 && wide.body <= 1512 && wide.report <= 1512, JSON.stringify(wide))

  await page.setViewportSize({ width: 547, height: 567 })
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="guest-listing-report"]', { timeout: 20000 })
  await page.waitForTimeout(500)
  const widths = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    report: document.querySelector('.report-scroll')?.scrollWidth ?? 0,
    client: document.documentElement.clientWidth,
  }))
  check('547×567 无横向溢出', widths.doc <= 547 && widths.body <= 547 && widths.report <= 547, JSON.stringify(widths))
  const columns = await page.locator('.report-grid').evaluate((node) => getComputedStyle(node).gridTemplateColumns)
  check('547 宽报告卡单列', !columns.includes(' '), columns)
  await page.screenshot({ path: `${SHOTS}/139-guest-report-compact.png` })

  check('无页面级 JS 错误', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
} finally {
  if (bookingId && !bookingClosed) {
    await page.request.patch(`${API}/tour-bookings/${bookingId}`, { data: { status: 'CANCELLED' } }).catch(() => {})
  }
  if (backup && renamed) {
    await restoreLayout(backup)
  }
  await context.close()
  await browser.close()
  const failed = results.filter((item) => !item.ok)
  console.log(`SUMMARY ${results.length - failed.length}/${results.length}`)
  if (failed.length) {
    console.log(failed.map((item) => `FAILED ${item.name} ${item.extra}`).join('\n'))
    process.exitCode = 1
  }
}
