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

async function json(url, options) {
  const response = await fetch(url, options)
  if (!response.ok) throw new Error(`${url} ${response.status}`)
  return response.json()
}

async function snapshotLayout() {
  return json(`${API}/layouts/${LAYOUT_ID}`)
}

async function saveLayout(data, version) {
  const response = await fetch(`${API}/layouts/${LAYOUT_ID}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version, data: { ...data, version, updatedAt: new Date().toISOString() } }),
  })
  if (!response.ok) throw new Error(`save layout ${response.status}`)
  return response.json()
}

async function restoreLayout(backup) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const latest = await snapshotLayout()
    const response = await fetch(`${API}/layouts/${LAYOUT_ID}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: latest.version,
        data: { ...backup.data, version: latest.version, updatedAt: new Date().toISOString() },
      }),
    })
    if (response.ok) return true
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
  return false
}

async function scoreOf(page) {
  const text = await page.locator('.health-score__line strong').innerText()
  return Number(text.split('/')[0].replace(/[^\d]/g, ''))
}

async function counts(page) {
  const text = (await page.locator('.plan-counts').innerText()).replace(/\s+/g, ' ')
  const number = (label) => Number((text.match(new RegExp(`(\\d+)\\s*${label}`)) ?? [])[1] ?? -1)
  return {
    rooms: number('房间'),
    walls: number('墙体'),
    furniture: number('家具'),
    text,
  }
}

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
const backup = await snapshotLayout()
const emptyListing = {
  title: '',
  address: '',
  monthlyRentCents: 0,
  depositMonths: 0,
  utilityWaterRate: 0,
  utilityElectricRate: 0,
  utilityGasRate: 0,
  orientation: null,
  floor: '',
  note: '',
  coverSnapshotId: '',
}
await fetch(`${API}/listings/${LAYOUT_ID}`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(emptyListing),
})
const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 })
const page = await context.newPage()
page.on('pageerror', (error) => console.log('PAGEERROR', error.message))

try {
  await page.goto(`${BASE}/#/floorplan`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.floorplan-canvas', { timeout: 20000 })
  await page.waitForTimeout(500)

  const initialScore = await scoreOf(page)
  check('房源完整度初始可读', initialScore >= 0 && initialScore <= 100, `${initialScore}/100`)

  // 每项可定位：点击“功能标注”应选中首个未标注房间
  await page.locator('.health-item', { hasText: '功能标注' }).click()
  await page.waitForTimeout(200)
  const heading = await page.locator('.object-heading').innerText().catch(() => '')
  check('完整度项可定位房间', heading.includes('房间'), heading.replace(/\s+/g, ' ').slice(0, 30))

  // 档案空字段用 placeholder，不报错
  await page.getByRole('button', { name: '房源档案', exact: true }).click()
  await page.waitForSelector('.listing-drawer', { timeout: 5000 })
  const titlePlaceholder = await page.locator('[data-field="title"]').getAttribute('placeholder')
  check('档案空字段显示占位提示', Boolean(titlePlaceholder), titlePlaceholder ?? '')

  await page.locator('[data-field="title"]').fill('梧桐里 · 南向两房')
  await page.locator('[data-field="address"]').fill('广州 · 天河 · 五山路')
  await page.locator('[data-field="monthlyRentCents"]').fill('6600')
  await page.locator('[data-field="depositMonths"]').fill('2')
  await page.locator('[data-field="utilityWaterRate"]').fill('350')
  await page.locator('[data-field="utilityElectricRate"]').fill('80')
  await page.locator('[data-field="utilityGasRate"]').fill('320')
  await page.locator('[data-field="orientation"]').selectOption('S')
  await page.locator('[data-field="floor"]').fill('3/4 层')
  await page.locator('[data-field="coverSnapshotId"]').fill('snapshot-cover-001')
  await page.locator('[data-field="note"]').fill('南向采光，近地铁；周末可看房。')
  await page.getByRole('button', { name: '保存档案', exact: true }).click()
  await page.waitForSelector('.listing-drawer', { state: 'detached', timeout: 8000 })
  await page.waitForTimeout(300)
  const savedScore = await scoreOf(page)
  check('档案保存后完整度实时上涨', savedScore > initialScore, `${initialScore} → ${savedScore}`)
  await page.screenshot({ path: `${SHOTS}/121-listing-saved-health.png` })

  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('.floorplan-canvas', { timeout: 20000 })
  await page.getByRole('button', { name: '房源档案', exact: true }).click()
  await page.waitForSelector('.listing-drawer', { timeout: 5000 })
  const persistedTitle = await page.locator('[data-field="title"]').inputValue()
  const persistedOrientation = await page.locator('[data-field="orientation"]').inputValue()
  check('档案刷新后仍可读取', persistedTitle === '梧桐里 · 南向两房' && persistedOrientation === 'S', `${persistedTitle} / ${persistedOrientation}`)
  await page.keyboard.press('Escape')
  await page.waitForSelector('.listing-drawer', { state: 'detached', timeout: 3000 })
  await page.waitForTimeout(150)
  const activeLabel = await page.evaluate(() => document.activeElement?.textContent?.replace(/\s+/g, ' ').trim() ?? '')
  check('档案 Esc 关闭后焦点归还触发按钮', activeLabel.includes('房源档案'), activeLabel)

  // 清空户型，走一遍上传底图 → 识别 → 逐段确认 → 闭合 → 自动语义
  const latest = await snapshotLayout()
  const empty = {
    ...backup.data,
    version: latest.version,
    rooms: [],
    walls: [],
    doors: [],
    windows: [],
    furniture: [],
    comments: [],
    updatedAt: new Date().toISOString(),
  }
  await saveLayout(empty, latest.version)
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('.floorplan-canvas', { timeout: 20000 })
  await page.waitForTimeout(400)
  const emptyScore = await scoreOf(page)
  check('空户型按档案字段计分', emptyScore > 0 && emptyScore < savedScore, `${emptyScore}/100`)

  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 800
    canvas.height = 600
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no canvas')
    ctx.fillStyle = '#faf6ec'
    ctx.fillRect(0, 0, 800, 600)
    ctx.strokeStyle = '#27302c'
    ctx.lineWidth = 12
    ctx.strokeRect(160, 120, 480, 360)
    ctx.strokeStyle = '#9fb3aa'
    ctx.lineWidth = 2
    ctx.strokeRect(392, 292, 84, 44)
    return canvas.toDataURL('image/png')
  })
  const buffer = Buffer.from(dataUrl.split(',')[1], 'base64')
  await page.getByRole('button', { name: '描图', exact: true }).click()
  await page.waitForSelector('.underlay-file', { state: 'attached', timeout: 5000 })
  await page.locator('.underlay-file').setInputFiles({ name: 'four-walls.png', mimeType: 'image/png', buffer })
  await page.waitForFunction(() => document.querySelector('.underlay-bar__intro strong')?.textContent?.includes('底图已就位'), { timeout: 8000 })
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: '识别墙线', exact: true }).click()
  await page.waitForSelector('.wall-candidate-bar', { timeout: 8000 })
  const chipCount = await page.locator('.wall-candidate-chip').count()
  check('识别墙线列出候选', chipCount >= 4, `${chipCount} 段候选`)
  await page.screenshot({ path: `${SHOTS}/119-wall-candidates.png` })

  const chip = page.locator('.wall-candidate-chip').first()
  await chip.click()
  await page.waitForTimeout(150)
  const metaOne = await page.locator('.wall-candidate-bar__meta').innerText()
  check('候选支持逐段确认', metaOne.includes(`1/${chipCount}`), metaOne.replace(/\s+/g, ' '))
  for (let index = 1; index < chipCount; index += 1) {
    await page.locator('.wall-candidate-chip').nth(index).click()
  }
  await page.waitForTimeout(150)
  const metaAll = await page.locator('.wall-candidate-bar__meta').innerText()
  check('候选可全选确认', metaAll.includes(`${chipCount}/${chipCount}`), metaAll.replace(/\s+/g, ' '))
  await page.screenshot({ path: `${SHOTS}/120-wall-candidates-selected.png` })

  await page.getByRole('button', { name: '生成墙体', exact: true }).click()
  await page.waitForSelector('.wall-candidate-bar', { state: 'detached', timeout: 5000 })
  const wallCounts = await counts(page)
  await page.getByRole('button', { name: '闭合墙线', exact: true }).click()
  await page.waitForSelector('.semantic-review', { timeout: 8000 })
  const roomCounts = await counts(page)
  youcheck: {
    const semanticName = await page.locator('.semantic-row input').first().inputValue()
    const semanticFunction = await page.locator('.semantic-row select').first().inputValue()
    check('闭合后生成房间', roomCounts.rooms === 1, `墙 ${wallCounts.walls} → 房 ${roomCounts.rooms}`)
    check('新房间自动命名并标注功能', Boolean(semanticName) && semanticFunction !== 'other', `${semanticName} / ${semanticFunction}`)
    await page.screenshot({ path: `${SHOTS}/122-wall-room-semantics.png` })
  }

  await page.locator('.semantic-row__apply').first().click()
  await page.waitForTimeout(400)
  const remaining = await page.locator('.semantic-review').count()
  const roomFunction = await page.locator('.selection-panel select').first().inputValue().catch(() => '')
  check('语义确认条可一键采用', remaining === 0 && roomFunction !== 'other', `function=${roomFunction}`)
  const afterCloseScore = await scoreOf(page)
  check('标注后完整度实时变化', afterCloseScore > emptyScore, `${emptyScore} → ${afterCloseScore}`)

  // 547×567 窄屏无横向溢出
  const compactContext = await browser.newContext({ viewport: { width: 547, height: 567 }, deviceScaleFactor: 1 })
  const compact = await compactContext.newPage()
  await compact.goto(`${BASE}/#/floorplan`, { waitUntil: 'networkidle' })
  await compact.waitForSelector('.floorplan-canvas', { timeout: 20000 })
  await compact.waitForTimeout(500)
  const compactWidth = await compact.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }))
  check('547 宽主界面无横向溢出', compactWidth.scroll <= compactWidth.client, JSON.stringify(compactWidth))
  await compact.getByRole('button', { name: '房源档案', exact: true }).click()
  await compact.waitForSelector('.listing-drawer', { timeout: 5000 })
  const drawerWidth = await compact.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
    drawer: document.querySelector('.listing-drawer')?.getBoundingClientRect().width ?? 0,
  }))
  check('547 宽档案抽屉无横向溢出', drawerWidth.scroll <= drawerWidth.client && drawerWidth.drawer <= 547, JSON.stringify(drawerWidth))
  await compact.screenshot({ path: `${SHOTS}/123-compact-listing-drawer.png` })
  await compactContext.close()
} finally {
  const restored = await restoreLayout(backup)
  console.log(`${restored ? 'PASS' : 'FAIL'} 演示户型恢复`)
  const failures = results.filter((result) => !result.ok)
  console.log(`SUMMARY ${results.length - failures.length}/${results.length}`)
  if (failures.length) console.log('FAILURES', JSON.stringify(failures, null, 2))
  await browser.close()
  if (failures.length || !restored) process.exitCode = 1
}
