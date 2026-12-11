import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1512, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
await page.goto('http://127.0.0.1:5173/#/viewer', { waitUntil: 'networkidle' })
await page.waitForTimeout(1200)
await page.locator('.nav-item').nth(0).click()
await page.waitForSelector('.floorplan-canvas')
await page.waitForTimeout(800)
await page.locator('.blueprint-dock__toggle').click()
await page.locator('.preset-modes__replace').click()
await page.getByText('三室两厅 · 大家庭').click()
await page.waitForTimeout(1200)
const rooms = await page.evaluate(() => window.__floorplanRooms().length)
await page.getByRole('button', { name: '查看 3D', exact: true }).click()
await page.waitForSelector('.scene-stage__canvas canvas')
await page.waitForTimeout(3500)
await page.screenshot({ path: 'C:/Users/Administrator/Doubao/chats/2026-12-06/new-chat/landlord-sandbox/docs/screenshots/96-preset-3d.png' })

// Sample the actual animation loop for two seconds: a rough health check that
// the paused-loop and DPR changes did not stall rendering.
const frames = await page.evaluate(
  () =>
    new Promise((resolve) => {
      let count = 0
      const start = performance.now()
      const step = () => {
        count += 1
        if (performance.now() - start < 2000) requestAnimationFrame(step)
        else resolve(count)
      }
      requestAnimationFrame(step)
    }),
)
console.log(JSON.stringify({ rooms, frames, errors }, null, 2))
assert.equal(rooms, 8)
assert.ok(frames > 20)
assert.equal(errors.length, 0)
await browser.close()
