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

async function openGuest() {
  await page.goto(`${BASE}/#/viewer?guest=1`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="guest-listing-report"]', { timeout: 20000 })
  await page.waitForTimeout(700)
}

try {
  await page.goto(`${BASE}/#/viewer?guest=1`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(() => localStorage.removeItem('landlord-sandbox:tour-booking'))
  await openGuest()

  const reportText = await page.locator('[data-testid="guest-listing-report"]').innerText()
  const cardCount = await page.locator('.report-card').count()
  check('guest=1 首屏打开房源报告', true)
  check('七类信息齐全', cardCount >= 7, `report-card=${cardCount}`)
  for (const label of ['户型', '面积', '朝向与采光', '家具清单', '水电燃气', '智能设备', '租金与费率', '偏好匹配']) {
    check(`报告卡含 ${label}`, reportText.includes(label))
  }
  check('标题与地址来自房源档案', reportText.includes('梧桐里 · 南向两房') && reportText.includes('广州 · 天河 · 五山路'))
  const roomNames = await page.locator('.report-room__name').allInnerTexts()
  check('技术房名转人话', roomNames.length > 0 && !roomNames.some((name) => /^房间\s*\d+/.test(name)), roomNames.join(' / '))
  await page.screenshot({ path: `${SHOTS}/134-guest-report.png` })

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

  await page.locator('.report-scroll').evaluate((node) => {
    node.scrollTop = node.scrollHeight
  })
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/135-guest-report-rent.png` })
  await page.locator('.report-scroll').evaluate((node) => {
    node.scrollTop = 0
  })

  const guestName = `验收租客-${Math.floor(Math.random() * 9000 + 1000)}`
  await page.locator('.report-booking__form input').fill(guestName)
  await page.locator('.report-book-cta').click()
  await page.waitForSelector('.report-booking__status', { timeout: 10000 })
  const statusText = await page.locator('.report-booking__status').innerText()
  check('提交后显示待房东确认', statusText.includes('待房东确认') && statusText.includes('预约号'))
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

  await page.locator('.report-close').click()
  await page.waitForTimeout(500)
  check('进入 3D 关闭报告层', (await page.locator('[data-testid="guest-listing-report"]').count()) === 0)
  await page.screenshot({ path: `${SHOTS}/136-guest-room-focus.png` })

  const reportButton = page.getByRole('button', { name: '房源报告' }).first()
  check('关闭后可从参观面板重开报告', await reportButton.isVisible())
  await reportButton.click()
  await page.waitForSelector('[data-testid="guest-listing-report"]', { timeout: 5000 })

  const firstRoom = page.locator('.report-room').filter({ hasText: '主卧' }).first()
  await firstRoom.click()
  await page.waitForTimeout(900)
  check('房间条目可定位并收起报告', (await page.locator('[data-testid="guest-listing-report"]').count()) === 0)
  await page.screenshot({ path: `${SHOTS}/137-guest-locate-room.png` })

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

  await page.keyboard.press('Escape').catch(() => {})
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
  await context.close()
  await browser.close()
  const failed = results.filter((item) => !item.ok)
  console.log(`SUMMARY ${results.length - failed.length}/${results.length}`)
  if (failed.length) {
    console.log(failed.map((item) => `FAILED ${item.name} ${item.extra}`).join('\n'))
    process.exitCode = 1
  }
}
