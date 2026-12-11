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

async function snapshotLayout() {
  const response = await fetch(`${API}/layouts/${LAYOUT_ID}`)
  if (!response.ok) throw new Error(`backup failed ${response.status}`)
  return response.json()
}

async function restoreLayout(backup) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const latest = await snapshotLayout()
    const payload = {
      version: latest.version,
      data: { ...backup.data, version: latest.version, updatedAt: new Date().toISOString() },
    }
    const response = await fetch(`${API}/layouts/${LAYOUT_ID}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (response.ok) return true
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
  return false
}

async function counts(page) {
  const text = (await page.locator('.plan-counts').innerText()).replace(/\s+/g, ' ')
  const number = (label) => Number((text.match(new RegExp(`(\\d+)\\s*${label}`)) ?? [])[1] ?? -1)
  return {
    rooms: number('房间'),
    walls: number('墙体'),
    openings: number('开口'),
    furniture: number('家具'),
    ruleErrors: number('规则错误'),
    text,
  }
}

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
const backup = await snapshotLayout()
const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 })
const page = await context.newPage()

try {
  await page.goto(`${BASE}/#/floorplan`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.floorplan-canvas', { timeout: 20000 })
  await page.waitForTimeout(600)

  const before = await counts(page)
  check('演示户型加载', before.rooms >= 10 && before.furniture >= 20, before.text)

  // P0: 一键房间必须带功能，随后一键布置不再被跳过
  await page.getByRole('button', { name: '一键房间', exact: true }).click()
  await page.waitForTimeout(500)
  const afterRoom = await counts(page)
  const focusTag = await page.evaluate(() => document.activeElement?.tagName ?? '')
  const roomTitle = await page.locator('.object-heading h3').first().innerText().catch(() => '')
  check('一键房间生成房间', afterRoom.rooms === before.rooms + 1, `${before.rooms} → ${afterRoom.rooms}`)
  check('一键房间自动推断功能并命名', /卧室|厨房|卫生间/.test(roomTitle), roomTitle)
  check('按钮点击后焦点仍在按钮（Ctrl+Z 回归场景）', focusTag === 'BUTTON', focusTag)
  await page.screenshot({ path: `${SHOTS}/113-quick-room-inferred.png` })

  await page.getByRole('button', { name: '一键布置', exact: true }).click()
  await page.waitForTimeout(700)
  const afterFurnish = await counts(page)
  const furnishToast = await page.locator('.feedback-toast').last().innerText().catch(() => '')
  check(
    '一键房间后一键布置可继续',
    afterFurnish.furniture >= afterRoom.furniture + 3,
    `家具 ${afterRoom.furniture} → ${afterFurnish.furniture}`,
  )
  check('布置提示不再说“没有可布置”', !/没有可自动布置/.test(furnishToast), furnishToast.replace(/\n/g, ' | '))
  await page.screenshot({ path: `${SHOTS}/114-quick-furnish-chain.png` })

  // P1: 焦点在 BUTTON 时 Ctrl+Z 仍然生效
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(500)
  const afterUndoFurnish = await counts(page)
  check(
    '焦点在按钮时 Ctrl+Z 撤销布置',
    afterUndoFurnish.furniture === afterRoom.furniture,
    `家具 ${afterFurnish.furniture} → ${afterUndoFurnish.furniture}`,
  )
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(500)
  const afterUndoRoom = await counts(page)
  check(
    '再按 Ctrl+Z 撤销一键房间',
    afterUndoRoom.rooms === before.rooms,
    `房间 ${afterUndoFurnish.rooms} → ${afterUndoRoom.rooms}`,
  )

  // 输入框内 Ctrl+Z 必须保留原生文本撤销，不能被画布快捷键抢走
  await page.locator('.layer').first().click()
  await page.waitForTimeout(250)
  const nameInput = page
    .locator('label.field')
    .filter({ hasText: '房间名称' })
    .locator('input')
    .first()
  const originalName = await nameInput.inputValue()
  await nameInput.focus()
  await nameInput.press('End')
  await page.keyboard.type('X')
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(250)
  const undoneName = await nameInput.inputValue()
  check('房间名输入框内 Ctrl+Z 保留原生文本撤销', undoneName === originalName, `${originalName} → ${undoneName}`)

  // P2: 未标注房间聚合 + 展开明细 + 一键批量标注
  const quickAssign = page.getByRole('button', { name: '一键标注', exact: true })
  if ((await quickAssign.count()) > 0) {
    const issueBefore = await page.locator('.rule-panel__item').count()
    await page.getByRole('button', { name: '展开明细', exact: true }).first().click()
    await page.waitForTimeout(250)
    const detailText = await page.locator('.rule-panel__detail').first().innerText().catch(() => '')
    const detailRows = await page.locator('.rule-panel__detail small').count()
    check('未标注提醒聚合为一组', issueBefore <= 6, `${issueBefore} 组`)
    check('可展开查看逐间明细', detailRows >= 2 && /尚未标注/.test(detailText), `${detailRows} 条`)
    await page.screenshot({ path: `${SHOTS}/116-rules-group-expanded.png` })
    await quickAssign.first().click()
    await page.waitForTimeout(700)
    const quickAfter = await page.locator('.rule-panel__quick').count()
    check('一键批量标注清除未标注提醒', quickAfter === 0, `快捷标注入口 ${quickAfter}`)
  } else {
    check('当前户型无未标注房间（聚合逻辑待有数据时生效）', true, 'skip')
  }

  // 演示租客四态/工单态：直接核对后端演示种子
  const tenants = await (await fetch(`${API}/tenants`)).json()
  const states = new Set(tenants.map((tenant) => tenant.rentStatus))
  const pendingRepairs = tenants.filter((tenant) => tenant.openRepairCount > 0).length
  const suTenant = tenants.find((tenant) => tenant.id === 'tenant-su')
  const zhouTenant = tenants.find((tenant) => tenant.id === 'tenant-zhou')
  check('演示租客覆盖已付/逾期/看房', states.has('PAID') && states.has('OVERDUE') && states.has('NONE'), [...states].join('/'))
  check('演示租客含待修态', pendingRepairs >= 1, `有开放工单的租客 ${pendingRepairs}`)
  check('苏晴单独覆盖待修态', suTenant?.openRepairCount >= 1, `苏晴开放工单 ${suTenant?.openRepairCount ?? 0}`)
  check('周予安覆盖看房中态', zhouTenant?.role === 'prospect', zhouTenant?.role ?? 'missing')

  // 经营首页真实显示
  await page.goto(`${BASE}/#/gameplay`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  const body = await page.locator('body').innerText()
  check('经营页显示逾期账单', /逾期/.test(body), '')
  check('经营页显示待修', /待修|工单/.test(body), '')
  await page.screenshot({ path: `${SHOTS}/115-demo-four-states.png` })

  // P2: 结算弹窗 Esc —— 仅在“查看结算”可用时执行，避免推进用户当天
  const reviewButton = page.getByRole('button', { name: '查看结算', exact: true })
  if (await reviewButton.count()) {
    await reviewButton.click()
    await page.waitForSelector('.settle-card', { timeout: 10000 })
    await page.keyboard.press('Escape')
    const closed = await page
      .waitForSelector('.settle-card', { state: 'detached', timeout: 3000 })
      .then(() => true)
      .catch(() => false)
    check('结算弹窗 Esc 关闭', closed)
    const focusBack = await page.evaluate(() => document.activeElement?.textContent?.includes('查看结算') ?? false)
    check('结算关闭后焦点归还触发按钮', focusBack)
  } else {
    check('结算弹窗 Esc（当前无待查看结算，跳过）', true, 'skip')
  }

  // 报修登记弹窗 Esc + 焦点归还
  const newRepairButton = page.getByRole('button', { name: '新建', exact: true }).first()
  if (await newRepairButton.count()) {
    await newRepairButton.click()
    await page.waitForSelector('.repair-dialog', { timeout: 5000 })
    await page.keyboard.press('Escape')
    const repairClosed = await page
      .waitForSelector('.repair-dialog', { state: 'detached', timeout: 3000 })
      .then(() => true)
      .catch(() => false)
    check('报修对话框 Esc 关闭', repairClosed)
    const repairFocusBack = await page.evaluate(
      () => document.activeElement?.textContent?.trim().includes('新建') ?? false,
    )
    check('报修关闭后焦点归还触发按钮', repairFocusBack)
  } else {
    check('报修对话框 Esc（当前无入口，跳过）', true, 'skip')
  }
} finally {
  const restored = await restoreLayout(backup)
  console.log(`${restored ? 'PASS' : 'FAIL'} 恢复演示户型`)
  await context.close()
  await browser.close()
}

const failed = results.filter((item) => !item.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
if (failed.length) process.exitCode = 1
