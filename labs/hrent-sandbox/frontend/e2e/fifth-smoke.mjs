import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5173'
const CHROME_PATH =
  process.env.CHROME_PATH ??
  (process.platform === 'win32'
    ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
    : process.platform === 'darwin'
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
      : '/usr/bin/google-chrome')

async function waitForVisible(page, selector, timeout = 20000) {
  const locator = page.locator(selector).first()
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await locator.isVisible().catch(() => false)) return locator
    await page.waitForTimeout(150)
  }
  throw new Error(`Timed out waiting for ${selector}`)
}

async function waitForScene(page) {
  const canvas = page.locator('.scene-stage__canvas canvas').first()
  const deadline = Date.now() + 25000
  let box = null
  while (Date.now() < deadline) {
    if ((await canvas.count().catch(() => 0)) > 0) {
      box = await canvas.boundingBox().catch(() => null)
      if (box && box.width > 20 && box.height > 20) break
    }
    await page.waitForTimeout(250)
  }
  assert.ok(box && box.width > 20, '3D canvas should be laid out')
  assert.equal(await page.locator('.scene-loading').count(), 0)
}

async function main() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  })
  const context = await browser.newContext({ viewport: { width: 1512, height: 900 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('favicon')) errors.push(message.text())
  })

  await page.goto(`${BASE_URL}/#/floorplan`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.floorplan-canvas')
  await page.evaluate(() => localStorage.removeItem('landlord-sandbox:room-blueprints:v1'))
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForTimeout(1800)
  const canvas = await page.locator('.floorplan-canvas__surface').boundingBox()
  assert.ok(canvas, 'floorplan canvas exists')

  // Marquee selection across the room cluster picks rooms and furniture.
  await page.mouse.move(canvas.x + canvas.width * 0.99, canvas.y + canvas.height * 0.95)
  await page.mouse.down()
  await page.mouse.move(canvas.x + canvas.width * 0.3, canvas.y + canvas.height * 0.02, { steps: 16 })
  await page.mouse.up()
  await page.waitForTimeout(350)
  const countText = await page.locator('.selection-bar__count').innerText()
  const selectedCount = Number.parseInt(countText, 10)
  assert.ok(selectedCount >= 4, `marquee should select multiple objects, got ${countText}`)

  // Save a single room blueprint, then place it back through the ghost cursor.
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForTimeout(1600)
  await page.mouse.click(canvas.x + canvas.width * 0.536, canvas.y + canvas.height * 0.263)
  await page.waitForTimeout(250)
  await page.getByRole('button', { name: '存蓝图' }).click()
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('landlord-sandbox:room-blueprints:v1') ?? '[]').length)
  assert.equal(saved, 1, 'blueprint library should persist one room')
  const roomsBefore = Number(await page.locator('.plan-counts span').first().locator('strong').innerText())
  await page.locator('.blueprint-dock__toggle').click()
  await page.locator('.blueprint-card__place').first().click()
  await waitForVisible(page, '.blueprint-dock__cancel')
  await page.mouse.move(canvas.x + canvas.width * 0.68, canvas.y + canvas.height * 0.8)
  await page.mouse.click(canvas.x + canvas.width * 0.68, canvas.y + canvas.height * 0.8)
  await page.waitForTimeout(600)
  const roomsAfter = Number(await page.locator('.plan-counts span').first().locator('strong').innerText())
  assert.equal(roomsAfter, roomsBefore + 1, 'blueprint placement should add one room')

  // First-person fridge: aim at the real unit, press E, state flips and light turns on.
  await page.goto(`${BASE_URL}/#/viewer`, { waitUntil: 'networkidle' })
  await waitForScene(page)
  await page.evaluate(() => {
    const key = 'landlord-sandbox:viewer:wutong-co-living-02'
    const state = JSON.parse(localStorage.getItem(key))
    state.cameraPreset = 'walkthrough'
    state.wallMode = 'cutaway'
    state.walkPose = { x: 9.85, y: 1.62, z: 7.0, yaw: -Math.PI / 2, pitch: -0.05 }
    localStorage.setItem(key, JSON.stringify(state))
  })
  await page.reload({ waitUntil: 'networkidle' })
  await waitForScene(page)
  let box = await page.locator('.scene-stage__canvas canvas').boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForTimeout(400)
  assert.match(await (await waitForVisible(page, '.walk-focus')).innerText(), /开冰箱/)
  await page.keyboard.press('e')
  await page.waitForTimeout(500)
  const fridgeOpen = await page.evaluate(() => {
    const key = 'landlord-sandbox:viewer:wutong-co-living-02'
    return Boolean(JSON.parse(localStorage.getItem(key)).interactionState.fridges['furn-630a53fc'])
  })
  assert.equal(fridgeOpen, true, 'E should open the fridge')

  // First-person chair: sit down, HUD reports seated, E stands back up.
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    const key = 'landlord-sandbox:viewer:wutong-co-living-02'
    const state = JSON.parse(localStorage.getItem(key))
    state.cameraPreset = 'walkthrough'
    state.walkPose = { x: 8.8, y: 1.62, z: 9.65, yaw: 0, pitch: -0.95 }
    localStorage.setItem(key, JSON.stringify(state))
  })
  await page.reload({ waitUntil: 'networkidle' })
  await waitForScene(page)
  box = await page.locator('.scene-stage__canvas canvas').boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForTimeout(400)
  assert.match(await (await waitForVisible(page, '.walk-focus')).innerText(), /坐下/)
  await page.keyboard.press('e')
  await page.waitForTimeout(700)
  assert.match(await (await waitForVisible(page, '.walk-posture')).innerText(), /已坐下/)
  await page.keyboard.press('e')
  await page.waitForTimeout(600)
  assert.equal(await page.locator('.walk-posture').count(), 0, 'E should stand the player back up')

  assert.deepEqual(errors, [], `browser errors: ${errors.join(' | ')}`)
  await context.close()
  await browser.close()
  console.log(JSON.stringify({ ok: true, selectedCount, saved, roomsBefore, roomsAfter, fridgeOpen }, null, 2))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
