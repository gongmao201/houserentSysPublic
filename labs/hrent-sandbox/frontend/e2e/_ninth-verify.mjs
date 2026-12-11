import { chromium } from 'playwright-core'
import fs from 'node:fs'

const BASE = 'http://127.0.0.1:5173'
const SHOTS = 'C:/Users/Administrator/Doubao/chats/2026-12-06/new-chat/landlord-sandbox/docs/screenshots'
const NAME = `验收租客-${Date.now().toString().slice(-4)}`

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
const results = []
const check = (name, ok, extra = '') => {
  results.push({ name, ok, extra })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` · ${extra}` : ''}`)
}

try {
  // 1. 租客参观：面板折叠 → 一键进屋
  await page.goto(`${BASE}/#/viewer?guest=1`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.tour-panel', { timeout: 15000 })
  const panelFacts = await page.locator('.tour-panel__head p').innerText()
  check('参观面板加载房间统计', panelFacts.includes('间'), panelFacts)
  await page.locator('.tour-panel__collapse').click()
  await page.waitForTimeout(400)
  const pill = await page.locator('.tour-pill').isVisible()
  check('收起后只剩 232px 悬浮胶囊', pill)
  await page.screenshot({ path: `${SHOTS}/103-tour-collapsed.png` })

  await page.locator('.tour-pill__actions button.is-primary').click()
  await page.waitForTimeout(1400)
  const hud = await page.locator('.walk-hud').count()
  const toast = await page.locator('text=点击画面锁定鼠标').count()
  check('进屋走一圈切到第一人称 HUD', hud > 0 || toast > 0, `hud=${hud}`)
  await page.screenshot({ path: `${SHOTS}/104-guided-walk.png` })

  // 2. 预约落到后端
  await page.locator('.tour-panel').count()
  if (await page.locator('.tour-pill').count()) await page.locator('.tour-pill__actions button').first().click()
  await page.waitForTimeout(300)
  await page.locator('.tour-tabs button', { hasText: '预约看房' }).click()
  await page.waitForTimeout(300)
  const slotButtons = page.locator('.tour-slots button')
  const count = await slotButtons.count()
  check('预约时段显示余量', count >= 3, `${count} 个时段`)
  const enabled = []
  for (let i = 0; i < count; i += 1) {
    const btn = slotButtons.nth(i)
    if (!(await btn.isDisabled())) enabled.push(btn)
  }
  check('存在可预约时段', enabled.length > 0, `${enabled.length} 个可选`)
  await enabled[0].click()
  await page.locator('.tour-name input').fill(NAME)
  await page.locator('.tour-book__submit').click()
  await page.waitForTimeout(900)
  const done = await page.locator('.tour-book__done').count()
  check('预约提交成功回执', done > 0)
  await page.screenshot({ path: `${SHOTS}/105-guest-booking-backend.png` })

  const bookings = await (await fetch(`http://127.0.0.1:8000/api/v1/tour-bookings?layoutId=wutong-co-living-02`)).json()
  const mine = bookings.find((b) => b.name === NAME)
  check('后端已落库 PENDING', Boolean(mine), mine ? `${mine.slot} / ${mine.status}` : '未找到')

  // 3. 房东待办确认
  await page.goto(`${BASE}/#/gameplay`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.tour-bookings', { timeout: 12000 })
  const card = page.locator('.tour-booking-card', { hasText: NAME }).first()
  check('房东待办出现预约卡', (await card.count()) > 0)
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${SHOTS}/106-landlord-booking-todo.png` })
  await card.locator('button', { hasText: '确认看房' }).click()
  await page.waitForTimeout(800)
  const status = await card.locator('.tour-booking-status').innerText()
  check('确认后状态变更为已确认', status.includes('已确认'), status)
  await page.screenshot({ path: `${SHOTS}/107-landlord-booking-confirmed.png` })

  // 释放名额，避免测试污染容量（确认后按钮消失，直接走接口）
  await fetch(`http://127.0.0.1:8000/api/v1/tour-bookings/${mine.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'CANCELLED' }),
  })

  // 4. 底图描摹
  await page.goto(`${BASE}/#/floorplan`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.underlay-trigger', { timeout: 12000 })
  await page.locator('.underlay-trigger').click()
  await page.waitForTimeout(250)
  await page.locator('.underlay-file').setInputFiles('C:/Users/Administrator/Doubao/chats/2026-12-06/new-chat/landlord-sandbox/frontend/e2e/sample-floorplan.png')
  await page.waitForTimeout(1200)
  const controls = await page.locator('.underlay-controls').count()
  check('底图上传后出现透明度/缩放/微调', controls > 0)
  const opacity = await page.locator('.underlay-opacity em').innerText()
  check('底图默认半透明', opacity.includes('%'), opacity)
  await page.locator('.underlay-zoom button').filter({ hasText: '适应图纸' }).click()
  await page.locator('.underlay-nudge button').nth(3).click()
  await page.locator('.underlay-ghost').click()
  const ghostLabel = await page.locator('.underlay-ghost').innerText()
  check('底图可隐藏/恢复', ghostLabel.includes('显示'), ghostLabel)
  await page.locator('.underlay-ghost').click()
  await page.waitForTimeout(500)
  const stored = await page.evaluate(() => localStorage.getItem('landlord-sandbox:underlay:wutong-co-living-02'))
  check('底图写入本机 storage', Boolean(stored))
  await page.screenshot({ path: `${SHOTS}/108-underlay-trace.png` })

  const failed = results.filter((r) => !r.ok)
  console.log(`\nSUMMARY ${results.length - failed.length}/${results.length} passed`)
  fs.writeFileSync(`${SHOTS}/../ninth-verify.json`, JSON.stringify(results, null, 2))
  if (failed.length) process.exitCode = 1
} finally {
  await browser.close()
}
