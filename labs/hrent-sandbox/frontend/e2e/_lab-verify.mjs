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
const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 })
const page = await context.newPage()
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text())
})
page.on('pageerror', (error) => errors.push(error.message))

try {
  await page.goto(`${BASE}/#/floorplan`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.probe-pill', { timeout: 15000 })
  check('探针入口默认收起', (await page.locator('.probe-pill').count()) === 1)

  await page.locator('.probe-pill').click()
  await page.waitForSelector('.probe-dock.expanded')
  const head = (await page.locator('.probe-dock').innerText()).replace(/\s+/g, ' ')
  check('探针假设/阈值/指标可见', head.includes('探针工作台') && head.includes('阈值') && head.includes('指标'))

  const scenarioOptions = await page.locator('.probe-field select').nth(1).locator('option').allTextContents()
  check('场景下拉来自后端配置', scenarioOptions.some((item) => item.includes('三日试营业')), scenarioOptions.join(' / '))

  await page.locator('.primary-btn').click()
  await page.waitForSelector('.probe-status.live', { timeout: 15000 })
  check('开始采集后进入 live 状态', (await page.locator('.probe-status').innerText()).includes('采集中'))
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${SHOTS}/149-probe-running.png` })

  await page.getByRole('button', { name: /空间漫游/ }).click()
  await page.waitForTimeout(1200)
  const running = (await page.locator('.probe-metrics').innerText()).replace(/\s+/g, ' ')
  check('视图切换被计入事件', /事件\s*[1-9]/.test(running), running)

  await page.getByRole('button', { name: /结束并生成报告/ }).click()
  await page.waitForSelector('.probe-result', { timeout: 15000 })
  const finished = (await page.locator('.probe-dock').innerText()).replace(/\s+/g, ' ')
  check('结束后生成可导出报告', finished.includes('最近报告'), finished.slice(-160))
  check('导出按钮出现', (await page.getByRole('button', { name: /导出 JSON/ }).count()) === 1)
  await page.screenshot({ path: `${SHOTS}/150-probe-export.png` })

  await page.locator('.probe-result summary').click()
  const summaryText = await page.locator('.probe-result pre').innerText()
  const summary = JSON.parse(summaryText)
  check('报告含事件计数和 API 指标', summary.eventCount >= 1 && typeof summary.metrics.apiAvgMs === 'number', JSON.stringify(summary))

  await page.setViewportSize({ width: 547, height: 567 })
  await page.waitForTimeout(300)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  check('547 窄屏无横向溢出', overflow <= 0, `overflow=${overflow}`)
  await page.screenshot({ path: `${SHOTS}/151-probe-compact.png` })
} finally {
  await browser.close()
}

const failed = results.filter((item) => !item.ok)
console.log(`RESULT ${results.length - failed.length}/${results.length}`)
if (errors.length) {
  console.log('CONSOLE ERRORS')
  for (const error of errors) console.log(error)
}
if (failed.length || errors.length) process.exit(1)
