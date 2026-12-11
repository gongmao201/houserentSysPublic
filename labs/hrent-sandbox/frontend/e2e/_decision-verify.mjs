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
  await page.goto(`${BASE}/#/gameplay`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.decision-bar', { timeout: 20000 })
  await page.waitForTimeout(500)
  const bar = (await page.locator('.decision-bar').innerText()).replace(/\s+/g, ' ')
  check('决策条出现经营三件套', bar.includes('¥6,600') && bar.includes('3 / 3') && bar.includes('¥600'), bar)
  await page.screenshot({ path: `${SHOTS}/140-decision-bar.png` })

  await page.getByRole('button', { name: '进入决策台' }).click()
  await page.waitForSelector('.decision-card')
  await page.waitForTimeout(350)
  const dialog = (await page.locator('.decision-card').innerText()).replace(/\s+/g, ' ')
  check('定价/事件/现金三块齐全', /定价与招租/.test(dialog) && /今日突发事件/.test(dialog) && /现金与复盘/.test(dialog))
  check('初始候选 3 人且预算拒绝可见', dialog.includes('林知夏') && dialog.includes('罗一舟') && dialog.includes('预算比挂牌价低'))

  await page.locator('.decision-rent-input').fill('6000')
  await page.getByRole('button', { name: '应用定价' }).click()
  await page.waitForTimeout(900)
  const count = await page.locator('.applicant-card').count()
  const toast = (await page.locator('.feedback-toast').last().innerText()).replace(/\s+/g, ' ')
  check('降价后候选扩到 4 人', count === 4, `${count} 人`)
  check('应用定价有即时反馈', toast.includes('定价已应用') && toast.includes('¥6,000'), toast)
  await page.screenshot({ path: `${SHOTS}/142-decision-repriced.png` })

  await page.locator('.applicant-accept').first().click()
  await page.waitForTimeout(900)
  const acceptedCount = await page.locator('.applicant-card.is-accepted').count()
  const rejectedCount = await page.locator('.applicant-card.is-rejected').count()
  const toastAccepted = (await page.locator('.feedback-toast').last().innerText()).replace(/\s+/g, ' ')
  check('接受一人后其余候选退出', acceptedCount === 1 && rejectedCount === 3, `签约 ${acceptedCount} / 放弃 ${rejectedCount}`)
  check('签约写回首月租金', toastAccepted.includes('林知夏 已签约') && toastAccepted.includes('¥6,000'), toastAccepted)
  await page.screenshot({ path: `${SHOTS}/143-decision-accepted.png` })

  await page.locator('.event-choice').first().click()
  await page.waitForTimeout(800)
  const resolved = (await page.locator('.event-resolved').innerText()).replace(/\s+/g, ' ')
  const recap = (await page.locator('.recap-item').first().innerText()).replace(/\s+/g, ' ')
  const cashText = (await page.locator('.decision-head__cash').innerText()).replace(/\s+/g, ' ')
  check('事件选择落到现金与信任', resolved.includes('更换点火组件') && resolved.includes('-¥1,800'), resolved)
  check('现金从 6,600 扣到 4,800', cashText.includes('¥4,800'), cashText)
  check('“如果当初”给出机会差', recap.includes('+¥1,300') && recap.includes('-14'), recap)
  await page.screenshot({ path: `${SHOTS}/144-decision-event-recap.png` })

  await page.getByRole('button', { name: '关闭决策台' }).click()
  await page.waitForTimeout(900)
  const barAfter = (await page.locator('.decision-bar').innerText()).replace(/\s+/g, ' ')
  const roster = (await page.locator('.gameplay-shell').innerText()).replace(/\s+/g, ' ')
  check('决策条回显已签约/已处理/4,800', barAfter.includes('已签约') && barAfter.includes('已处理') && barAfter.includes('¥4,800'), barAfter)
  check('租客名录出现林知夏', roster.includes('林知夏') && roster.includes('B-202'), roster.slice(0, 220))
  await page.screenshot({ path: `${SHOTS}/145-decision-roster.png` })

  const overflow = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }))
  check('1440 无横向溢出', overflow.scroll <= overflow.client, `${overflow.scroll}/${overflow.client}`)
} finally {
  await context.close()
  await browser.close()
}

const passed = results.filter((item) => item.ok).length
console.log(`SUMMARY ${passed}/${results.length}`)
console.log(`ERRORS ${JSON.stringify(errors.slice(0, 8))}`)
if (passed !== results.length) process.exitCode = 1
