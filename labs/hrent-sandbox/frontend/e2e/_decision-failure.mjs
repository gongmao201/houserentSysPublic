import { chromium } from 'playwright-core'

const BASE = 'http://127.0.0.1:5173'
const SHOTS = 'C:/Users/Administrator/Doubao/chats/2026-12-06/new-chat/landlord-sandbox/docs/screenshots'
const results = []
const errors = []
const check = (name, ok, extra = '') => {
  results.push({ name, ok, extra })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ` · ${extra}` : ''}`)
}

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})

async function newPage(viewport) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 })
  const page = await context.newPage()
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  return { context, page }
}

try {
  const { context, page } = await newPage({ width: 1440, height: 960 })
  await page.goto(`${BASE}/#/gameplay`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.decision-bar', { timeout: 20000 })
  await page.waitForTimeout(500)
  const barBefore = (await page.locator('.decision-bar').innerText()).replace(/\s+/g, ' ')
  check('决策条显示透支预警', barBefore.includes('¥600') && barBefore.includes('¥1,200'), barBefore)

  await page.getByRole('button', { name: '进入决策台' }).click()
  await page.waitForSelector('.decision-card')
  await page.locator('.event-choice').first().click()
  await page.waitForTimeout(500)
  const choiceText = (await page.locator('.event-resolved').innerText()).replace(/\s+/g, ' ')
  const cashText = (await page.locator('.decision-head__cash').innerText()).replace(/\s+/g, ' ')
  check('事件 A 落账', choiceText.includes('更换点火组件') && choiceText.includes('-¥1,800'), choiceText)
  check('现金转负并触发预警', cashText.includes('-¥1,200'), cashText)
  await page.screenshot({ path: `${SHOTS}/146-decision-negative-cash.png` })
  await page.getByRole('button', { name: '关闭决策台' }).click()
  await page.waitForTimeout(600)

  const settleButton = page.locator('.ops-settle')
  check('当日未结算时按钮为结算今日', (await settleButton.innerText()).includes('结算今日'), await settleButton.innerText())
  await settleButton.click()
  await page.waitForTimeout(200)
  check('二次确认文案', (await settleButton.innerText()).includes('确认结算'), await settleButton.innerText())
  await settleButton.click()
  await page.waitForSelector('.settle-card', { timeout: 15000 })
  await page.waitForTimeout(500)

  const settleText = (await page.locator('.settle-card').innerText()).replace(/\s+/g, ' ')
  check('结算弹窗进入失败态', settleText.includes('经营失败') && settleText.includes('试营业现金透支'), settleText.slice(0, 260))
  check('失败弹窗有现金/罚分/复盘', settleText.includes('期末现金') && settleText.includes('加分 / 罚分') && settleText.includes('如果当初'))
  check('失败评级 F', (await page.locator('.settle-score__grade').innerText()).trim() === 'F')
  await page.screenshot({ path: `${SHOTS}/147-decision-failure.png` })
  await page.getByRole('button', { name: '查看失败复盘' }).click()
  await page.waitForTimeout(400)
  await context.close()

  const compact = await newPage({ width: 547, height: 567 })
  await compact.page.goto(`${BASE}/#/gameplay`, { waitUntil: 'networkidle' })
  await compact.page.waitForSelector('.decision-bar', { timeout: 20000 })
  const overflow = await compact.page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }))
  check('547 经营条无横向溢出', overflow.scroll <= overflow.client, `${overflow.scroll}/${overflow.client}`)
  await compact.page.getByRole('button', { name: '进入决策台' }).click().catch(() => null)
  await compact.page.waitForTimeout(400)
  const compatOverflow = await compact.page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }))
  check('547 决策台无横向溢出', compatOverflow.scroll <= compatOverflow.client, `${compatOverflow.scroll}/${compatOverflow.client}`)
  await compact.page.screenshot({ path: `${SHOTS}/148-decision-compact.png` })
  await compact.context.close()
} finally {
  await browser.close()
}

const passed = results.filter((item) => item.ok).length
console.log(`SUMMARY ${passed}/${results.length}`)
console.log(`ERRORS ${JSON.stringify(errors.slice(0, 8))}`)
if (passed !== results.length) process.exitCode = 1
