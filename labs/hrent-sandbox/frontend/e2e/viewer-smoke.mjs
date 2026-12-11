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

async function waitForVisible(page, selector, timeout = 25000) {
  const locator = page.locator(selector).first()
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await locator.isVisible().catch(() => false)) return locator
    await page.waitForTimeout(200)
  }
  throw new Error(`Timed out waiting for visible ${selector}`)
}

async function waitForEval(page, fn, timeout = 5000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await page.evaluate(fn).catch(() => false)) return
    await page.waitForTimeout(120)
  }
  throw new Error(`Timed out waiting for condition: ${fn.toString().slice(0, 80)}`)
}

async function waitForScene(page) {
  // A constantly-rendering WebGL scene can starve Playwright's injected
  // visibility poll under SwiftShader. Protocol-level calls are reliable here.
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
  assert.equal(await page.locator('.scene-loading').count(), 0, 'scene loading overlay should be gone')
  assert.equal(await page.locator('.webgl-fallback').count(), 0, 'WebGL fallback should not be visible')
}

async function readPose(page) {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find((item) => item.startsWith('landlord-sandbox:viewer:'))
    return key ? JSON.parse(localStorage.getItem(key)).walkPose : null
  })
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

  await page.goto(`${BASE_URL}/#/viewer`, { waitUntil: 'networkidle' })
  await waitForScene(page)

  // Sims-style wall states must be reachable and reflect their pressed state.
  const wallModes = page.locator('.wall-mode')
  await wallModes.nth(0).click()
  await page.waitForTimeout(250)
  assert.equal((await page.locator('.wall-mode.is-active').innerText()).trim(), '全墙')
  await wallModes.nth(2).click()
  await page.waitForTimeout(250)
  assert.equal((await page.locator('.wall-mode.is-active').innerText()).trim(), '无墙')
  await wallModes.nth(1).click()
  await page.waitForTimeout(250)
  assert.equal((await page.locator('.wall-mode.is-active').innerText()).trim(), '半墙')

  await page.getByRole('button', { name: '漫游', exact: true }).click()
  await waitForVisible(page, '.walk-card')
  const box = await page.locator('.scene-stage__canvas canvas').boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await waitForEval(page, () => Boolean(document.pointerLockElement), 5000)
  await waitForVisible(page, '.walk-crosshair', 3000)
  assert.equal(await page.locator('.sidebar').isVisible().catch(() => false), false, 'dashboard sidebar hides during immersive walk')

  // E must focus the TV through the center ray. Wall edge lines used to win
  // this ray at 0 m and swallow the interaction; keep a real-browser guard.
  await page.mouse.move(box.x + box.width / 2 - 300, box.y + box.height / 2 + 100)
  const focus = await waitForVisible(page, '.walk-focus', 4000)
  assert.match(await focus.innerText(), /开电视/)
  await page.keyboard.press('e')
  await page.waitForTimeout(500)
  const tvOn = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((item) => item.startsWith('landlord-sandbox:viewer:'))
    return key ? Boolean(JSON.parse(localStorage.getItem(key)).interactionState?.tvs?.['furn-e69c529a']) : false
  })
  assert.equal(tvOn, true, 'E should toggle the TV through the center ray')

  await page.waitForTimeout(500)
  const before = await readPose(page)
  assert.ok(before, 'walk pose should be persisted')
  let after = before
  // The TV sits against a wall; after aiming at it, W can be blocked by the
  // wall itself. Try each cardinal direction until one produces displacement,
  // so this stays a movement regression instead of a camera-angle assertion.
  for (const key of ['w', 's', 'a', 'd']) {
    await page.keyboard.down(key)
    await page.waitForTimeout(500)
    await page.keyboard.up(key)
    await page.waitForTimeout(260)
    after = await readPose(page)
    if (after && Math.abs(after.x - before.x) + Math.abs(after.z - before.z) > 0.01) break
  }
  assert.ok(after, 'walk pose should still be persisted after moving')
  assert.ok(
    Math.abs(after.x - before.x) + Math.abs(after.z - before.z) > 0.01,
    `WASD should move the first-person player (${before.x},${before.z}) -> (${after.x},${after.z})`,
  )

  await page.keyboard.press('Escape')
  await waitForEval(page, () => !document.pointerLockElement, 5000)
  await page.waitForTimeout(250)
  assert.match(await page.locator('.walk-card').innerText(), /点击画面开始行走/)
  assert.equal(await page.locator('.sidebar').isVisible().catch(() => false), true, 'dashboard sidebar returns after Esc')

  // Leave and re-enter the route: this disposes the WebGL viewer and creates a
  // fresh one, covering the unmount/remount lifecycle path.
  await page.getByRole('button', { name: /户型工坊/ }).click()
  await page.waitForSelector('.floorplan-view')
  await page.getByRole('button', { name: /空间漫游/ }).click()
  await waitForScene(page)

  await page.reload({ waitUntil: 'networkidle' })
  await waitForScene(page)
  await waitForVisible(page, '.walk-card', 10000)
  assert.match(await page.locator('.camera-preset.is-active').innerText(), /漫游/)
  const restored = await readPose(page)
  assert.ok(restored, 'walk pose should survive reload')
  if (!(Math.abs(restored.x - after.x) < 0.25 && Math.abs(restored.z - after.z) < 0.25)) {
    console.error('walk pose drift', { before, after, restored })
  }
  assert.ok(Math.abs(restored.x - after.x) < 0.25 && Math.abs(restored.z - after.z) < 0.25)
  await context.close()

  const mobileContext = await browser.newContext({ viewport: { width: 547, height: 567 } })
  const mobile = await mobileContext.newPage()
  await mobile.goto(`${BASE_URL}/#/viewer`, { waitUntil: 'networkidle' })
  await mobile.waitForTimeout(3000)
  const mobileInfo = await mobile.evaluate(() => {
    const rect = (selector) => {
      const node = document.querySelector(selector)
      if (!node) return null
      const box = node.getBoundingClientRect()
      return { x: box.x, y: box.y, width: box.width, height: box.height }
    }
    return {
      canvas: rect('.scene-stage__canvas canvas'),
      lightCard: rect('.light-card'),
      dock: rect('.camera-dock'),
      overflowX: document.body.scrollWidth - document.body.clientWidth,
    }
  })
  assert.equal(mobileInfo.overflowX, 0, '547px viewport must not overflow horizontally')
  assert.ok(mobileInfo.canvas && mobileInfo.canvas.width > 400, 'scene canvas should use the icon-rail layout')
  assert.ok(mobileInfo.lightCard && mobileInfo.lightCard.width <= 230, 'light card should compact on narrow screens')
  assert.ok(mobileInfo.dock && mobileInfo.dock.x >= 0 && mobileInfo.dock.x + mobileInfo.dock.width <= 547)

  await mobile.locator('.nav-item').nth(0).click()
  await mobile.waitForSelector('.floorplan-canvas')
  await mobile.getByRole('button', { name: '属性', exact: true }).click()
  await mobile.waitForSelector('.inspector-close')
  const inspectorBox = await mobile.locator('.inspector').boundingBox()
  assert.ok(inspectorBox && inspectorBox.width <= 280, 'mobile inspector should be a compact drawer')
  await mobile.locator('.inspector-close').click()
  await mobile.waitForTimeout(1200)

  await mobile.locator('.tool', { hasText: '墙体' }).click()
  const planBox = await mobile.locator('.floorplan-canvas').boundingBox()
  await mobile.mouse.move(planBox.x + planBox.width * 0.62, planBox.y + planBox.height * 0.56)
  await mobile.mouse.down()
  await mobile.mouse.move(planBox.x + planBox.width * 0.82, planBox.y + planBox.height * 0.74, { steps: 10 })
  await mobile.mouse.up()
  await mobile.waitForSelector('.toast', { timeout: 5000 })
  // A drag that lands against an existing room now reports "贴墙扩建" instead
  // of the plain create toast, so accept either.
  assert.match(await mobile.locator('.toast').first().innerText(), /已生成|贴墙扩建/)
  await mobile.locator('.blueprint-dock__toggle').click()
  assert.equal(await mobile.locator('.preset-card').count(), 5, 'preset library should list five shells')
  await mobileContext.close()

  await browser.close()
  assert.deepEqual(errors, [], `browser errors: ${errors.join(' | ')}`)
  console.log(
    JSON.stringify(
      {
        ok: true,
        walked: { before, after },
        restored,
        mobile: mobileInfo,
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

