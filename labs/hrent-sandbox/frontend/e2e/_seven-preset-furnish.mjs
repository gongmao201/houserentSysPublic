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
await page.waitForTimeout(900)

const roomsBefore = await page.evaluate(() => window.__floorplanRooms().length)
const furnitureBefore = await page.evaluate(() => window.__floorplanFurniture().length)

await page.locator('.blueprint-dock__toggle').click()
await page.waitForTimeout(300)
await page.screenshot({ path: 'C:/Users/Administrator/Doubao/chats/2026-12-06/new-chat/landlord-sandbox/docs/screenshots/94-preset-modes.png' })

// Replace mode clears the flat and stamps a fully furnished three-bedroom.
await page.locator('.preset-modes__replace').click()
await page.getByText('三室两厅 · 大家庭').click()
await page.waitForTimeout(1600)
const after = await page.evaluate(() => ({
  rooms: window.__floorplanRooms().map((room) => room.name),
  furniture: window.__floorplanFurniture().map((item) => item.type),
  doors: window.__floorplanDoors().length,
}))
const toast = await page.locator('.toast').first().innerText().catch(() => '')
await page.screenshot({ path: 'C:/Users/Administrator/Doubao/chats/2026-12-06/new-chat/landlord-sandbox/docs/screenshots/95-preset-furnished.png' })

// Undo must restore the original flat exactly.
const blank = await page.locator('.floorplan-canvas').boundingBox()
await page.mouse.click(blank.x + blank.width * 0.98, blank.y + blank.height * 0.95)
await page.keyboard.press('Control+z')
await page.waitForTimeout(900)
const restored = await page.evaluate(() => window.__floorplanRooms().length)

console.log(JSON.stringify({ roomsBefore, furnitureBefore, after, toast, restored, errors }, null, 2))
assert.equal(after.rooms.length, 8)
assert.ok(after.furniture.length >= 15)
assert.ok(after.doors >= 6)
assert.equal(restored, roomsBefore)
assert.equal(errors.length, 0)
await browser.close()
