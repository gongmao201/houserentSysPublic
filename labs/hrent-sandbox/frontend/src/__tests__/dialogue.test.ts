import { describe, expect, it } from 'vitest'
import {
  buildChatContext,
  detectIntent,
  extractSlots,
  planDialogue,
  summarizeTurns,
  type ChatTurnLike,
} from '@/modules/gameplay/dialogue'

function turn(role: ChatTurnLike['role'], content: string): ChatTurnLike {
  return { role, content }
}

describe('对话意图', () => {
  it('recognises the common tenant intents', () => {
    expect(detectIntent('房东，这个月房租能晚两天吗？').intent).toBe('rent')
    expect(detectIntent('卫生间又漏水了，师傅什么时候能来？').intent).toBe('repair')
    expect(detectIntent('周六上午十点能去看房吗？').intent).toBe('viewing')
    expect(detectIntent('房间里有冰箱和洗衣机吗？').intent).toBe('facility')
    expect(detectIntent('能不能便宜一点，预算只有 2500').intent).toBe('price')
    expect(detectIntent('合同是押一付一吗？').intent).toBe('contract')
  })

  it('extracts time, room, budget and issue slots', () => {
    const slots = extractSlots('周六下午 15:00 我想看主卧，预算 3000 元，上次渗水还没修')
    expect(slots.time).toContain('周六')
    expect(slots.room).toBe('主卧')
    expect(slots.budget).toBe(3000)
    expect(slots.issue).toBe('渗水')
  })

  it('reuses the parsed time in the suggested viewing reply', () => {
    const plan = planDialogue('周六下午 15:00 看房可以吗')
    expect(plan.intent).toBe('viewing')
    expect(plan.suggestions[0]).toContain('周六下午')
    expect(plan.suggestions.length).toBeGreaterThanOrEqual(3)
    expect(plan.note).toContain('3D')
  })

  it('flags rent replies with the bill due date when known', () => {
    const plan = planDialogue('房租明天交行吗', { rentDue: '12-10' })
    expect(plan.suggestions.join('')).toContain('12-10')
  })

  it('does not chase rent again after the tenant says it is settled', () => {
    const plan = planDialogue('收到！账单显示已结清了，谢谢房东。')
    expect(plan.suggestions[0]).toContain('核销')
    expect(plan.note).toContain('已结清')
  })
})

describe('上下文截断', () => {
  const turns = Array.from({ length: 30 }, (_, index) =>
    turn(index % 2 === 0 ? 'landlord' : 'tenant', `第 ${index + 1} 条：房租和维修进度说一下，我这边等消息。`),
  )

  it('keeps only the newest turns within the budget', () => {
    const context = buildChatContext(turns, { maxTurns: 8, maxChars: 1800 })
    expect(context.kept.length).toBeLessThanOrEqual(8)
    expect(context.chars).toBeLessThanOrEqual(1800)
    expect(context.dropped).toBeGreaterThan(0)
    expect(context.kept.at(-1)?.content).toContain('第 30 条')
    expect(context.summary.length).toBeGreaterThan(0)
  })

  it('summarises dropped turns into factual sentences', () => {
    const summary = summarizeTurns(turns)
    expect(summary).toContain('房租')
    expect(summary.length).toBeLessThanOrEqual(220)
  })

  it('returns an empty summary when nothing is dropped', () => {
    const context = buildChatContext([turn('landlord', '你好'), turn('tenant', '在的')], { maxTurns: 8 })
    expect(context.dropped).toBe(0)
    expect(context.summary).toBe('')
  })
})
