import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5173'
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const SHOTS = 'C:\\Users\\Administrator\\Doubao\\chats\\2026-12-06\\new-chat\\landlord-sandbox\\docs\\screenshots'

async function waitFor(page, selector, timeout = 20000) {
  const locator = page.locator(selector).first()
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await locator.isVisible().catch(() => false)) return locator
    await page.waitForTimeout(200)
  }
  throw new Error(`timeout: ${selector}`)
}

async function main() {
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))

  // 1) 2D：家具朝向提示
  await page.goto(`${BASE_URL}/#/floorplan`, { waitUntil: 'domcontentloaded' })
  await waitFor(page, '.floorplan-canvas__surface')
  await page.waitForTimeout(1500)
  await page.locator('.tool-rail .tool', { hasText: '家具' }).click()
  await waitFor(page, '.furniture-palette')
  const canvas = await page.locator('.floorplan-canvas__surface').boundingBox()
  assert.ok(canvas)
  const view = await page.evaluate(() => window.__floorplanView())
  const rooms = await page.evaluate(() => window.__floorplanRooms())
  const target = rooms
    .filter((room) => !/走廊|过道|corridor/i.test(room.name))
    .sort((a, b) => b.width * b.height - a.width * a.height)[0]
  assert.ok(target, '需要一个可放家具的房间')
  const toScreen = (x, y) => ({
    x: canvas.x + x * view.scale + view.offsetX,
    y: canvas.y + y * view.scale + view.offsetY,
  })
  const center = toScreen(target.x + target.width / 2, target.y + target.height / 2)
  await page.mouse.move(center.x, center.y)
  await page.waitForTimeout(600)
  let hintVisible = await page.locator('.placement-hint').first().isVisible().catch(() => false)
  for (const [dx, dy] of [[0, 0], [-90, 0], [90, 0], [0, -90], [0, 90]]) {
    if (hintVisible) break
    await page.mouse.move(center.x + dx, center.y + dy)
    await page.waitForTimeout(300)
    hintVisible = await page.locator('.placement-hint').first().isVisible().catch(() => false)
  }
  assert.ok(hintVisible, '家具工具悬停后应显示朝向提示条')
  const hintText = await page.locator('.placement-hint').first().innerText()
  await page.screenshot({ path: `${SHOTS}\\97-placement-hint.png` })

  // 2) 一键布置
  const before = await page.evaluate(() => window.__floorplanFurniture?.().length ?? 0)
  await page.locator('.furniture-palette__auto').click()
  await page.waitForTimeout(1400)
  const after = await page.evaluate(() => window.__floorplanFurniture?.().length ?? 0)
  const furnishToast = await page
    .locator('.toast, .feedback, [role="status"]')
    .first()
    .innerText()
    .catch(() => '')
  await page.screenshot({ path: `${SHOTS}\\98-one-tap-furnish.png` })

  // 3) 租客只读参观 + 预约
  await page.goto(`${BASE_URL}/#/viewer?guest=1`, { waitUntil: 'domcontentloaded' })
  await waitFor(page, '.tour-panel')
  await page.waitForTimeout(1200)
  assert.equal(await page.locator('.guest-badge').count(), 1, '应显示租客参观徽标')
  const lightCards = await page.locator('.light-card').count()
  const tourRooms = await page.locator('.tour-room').count()
  await page.screenshot({ path: `${SHOTS}\\99-guest-tour.png` })
  await page.locator('.tour-tabs button', { hasText: '预约看房' }).click()
  await page.locator('.tour-name input').fill('测试租客')
  await page.locator('.tour-book__submit').click()
  await page.waitForTimeout(500)
  const booked = await page.locator('.tour-book__done').innerText()
  await page.screenshot({ path: `${SHOTS}\\100-guest-booking.png` })

  await browser.close()
  console.log(
    JSON.stringify(
      {
        placementHint: hintText.replace(/\s+/g, ' '),
        furnitureBefore: before,
        furnitureAfter: after,
        furnishToast: furnishToast.replace(/\s+/g, ' ').slice(0, 80),
        guestLightCards: lightCards,
        tourRooms,
        booking: booked,
        pageErrors: errors,
      },
      null,
      2,
    ),
  )
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
