import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5173'
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const SHOTS = 'C:\\Users\\Administrator\\Doubao\\chats\\2026-12-06\\new-chat\\landlord-sandbox\\docs\\screenshots'

async function main() {
  const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(`${BASE_URL}/#/gameplay`, { waitUntil: 'domcontentloaded' })
  await page.locator('.conversation-panel').first().waitFor({ state: 'visible', timeout: 25000 })
  await page.waitForTimeout(1500)
  if ((await page.locator('.dialogue-assist').count()) === 0) {
    await page.locator('.tenant-card').first().click()
    await page.waitForTimeout(1600)
  }
  const assist = page.locator('.dialogue-assist').first()
  await assist.waitFor({ state: 'visible', timeout: 20000 })
  const text = (await assist.innerText()).replace(/\s+/g, ' ')
  const lastTenant = (await page.locator('.message.is-tenant .message__content').last().innerText())
    .replace(/\s+/g, ' ')
    .slice(0, 70)
  await page.screenshot({ path: `${SHOTS}\\101-dialogue-assist.png` })

  // qwen 代写按钮：只填草稿，不自动发送
  await page.locator('.dialogue-assist__ai').click()
  await page.waitForTimeout(1000)
  let status = await page.locator('.dialogue-assist__ai-status').innerText().catch(() => 'pending')
  await page.waitForFunction(
    () => !document.querySelector('.dialogue-assist__ai')?.textContent?.includes('思考中'),
    { timeout: 30000 },
  ).catch(() => {})
  status = await page.locator('.dialogue-assist__ai-status').innerText().catch(() => status)
  const draft = await page.locator('.composer textarea, textarea').first().inputValue().catch(() => '')
  await page.screenshot({ path: `${SHOTS}\\102-qwen-draft.png` })

  assert.ok(text.includes('上下文'), '应显示上下文预算')
  assert.ok(text.length > 6, '应有意图建议')
  await browser.close()
  console.log(JSON.stringify({ assist: text.slice(0, 90), lastTenant, status, draft: draft.slice(0, 60) }, null, 2))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
