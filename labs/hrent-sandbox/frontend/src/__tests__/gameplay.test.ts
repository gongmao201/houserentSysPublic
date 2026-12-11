import { describe, expect, it } from 'vitest'
import type { GameMessage, GameThread, RepairTicket, Tenant } from '@/types'
import { flagSummary, highlightSegments, moderateMessage, moderateText, TRUNCATED_PLACEHOLDER } from '@/modules/gameplay/moderation'
import {
  assertRepairTransition,
  canTransitionRepair,
  nextRepairStatus,
  REPAIR_STATUS_LABEL,
} from '@/modules/gameplay/stateMachine'
import {
  buildLocalThreadExport,
  canonicalJson,
  exportFileName,
  sha256Hex,
} from '@/modules/gameplay/export'

describe('moderation markers', () => {
  const text = '可以加微信 abc12345，或者打 138-0013-8000 找我，别说我骗子。'

  it('marks contact and solicitation risks without changing the source text', () => {
    const flags = moderateText(text)
    const labels = flagSummary(flags)
    expect(labels).toContain('疑似手机号')
    expect(labels).toContain('疑似微信号')
    expect(labels.some((label) => label.includes('站外引流'))).toBe(true)
    expect(labels).toContain('不当用语')
    expect(flags.length).toBeGreaterThanOrEqual(4)
    expect(flags.every((flag) => text.slice(flag.start, flag.end) === flag.excerpt)).toBe(true)
  })

  it('reconstructs the original string from highlight segments', () => {
    const flags = moderateText(text)
    const segments = highlightSegments(text, flags)
    expect(segments.map((segment) => segment.text).join('')).toBe(text)
    expect(segments.some((segment) => segment.severity === 'high')).toBe(true)
  })

  it('returns plain text when no rule matches', () => {
    const clean = '收到，我明天下午在家等师傅。'
    expect(moderateText(clean)).toEqual([])
    expect(highlightSegments(clean, [])).toEqual([{ text: clean, labels: [] }])
    const decision = moderateMessage(clean)
    expect(decision.action).toBe('RETAIN')
    expect(decision.displayContent).toBe(clean)
  })

  it('truncates contact solicitation and blocks threats with a pure evidence decision', () => {
    const truncated = moderateMessage(text)
    expect(truncated.action).toBe('TRUNCATE')
    expect(truncated.displayContent).toBe(TRUNCATED_PLACEHOLDER)
    expect(truncated.ruleHits.length).toBeGreaterThanOrEqual(4)

    const blocked = moderateMessage('今晚不把押金退给我，我就堵门弄死你。')
    expect(blocked.action).toBe('BLOCK')
    expect(blocked.displayContent).toBe(TRUNCATED_PLACEHOLDER)
    expect(blocked.ruleHits.some((hit) => hit.action === 'BLOCK')).toBe(true)
  })

  it('blocks repeated flooding when previous messages repeat the same text', () => {
    const repeated = '重复刷屏测试重复刷屏测试'
    const decision = moderateMessage(repeated, [repeated, repeated])
    expect(decision.action).toBe('BLOCK')
    expect(decision.ruleHits.some((hit) => hit.rule === 'flooding_repeat')).toBe(true)
  })
})

describe('repair state machine', () => {
  it('allows only PENDING -> IN_PROGRESS -> RESOLVED', () => {
    expect(canTransitionRepair('PENDING', 'IN_PROGRESS')).toBe(true)
    expect(canTransitionRepair('IN_PROGRESS', 'RESOLVED')).toBe(true)
    expect(canTransitionRepair('PENDING', 'RESOLVED')).toBe(false)
    expect(canTransitionRepair('RESOLVED', 'IN_PROGRESS')).toBe(false)
    expect(nextRepairStatus('PENDING')).toBe('IN_PROGRESS')
    expect(nextRepairStatus('RESOLVED')).toBeNull()
  })

  it('throws on an illegal direct transition', () => {
    expect(() => assertRepairTransition('PENDING', 'RESOLVED')).toThrow(/不能从 PENDING 变为 RESOLVED/)
    expect(REPAIR_STATUS_LABEL).toEqual({
      PENDING: '待受理',
      IN_PROGRESS: '处理中',
      RESOLVED: '已完结',
    })
  })
})

describe('canonical local export', () => {
  const tenant: Tenant = {
    id: 'tenant-test',
    name: '测试租客',
    role: 'tenant',
    roomId: 'room-a101',
    roomLabel: 'A-101',
    monthlyRentCents: 320000,
    rentStatus: 'OVERDUE',
    rentDueDate: '2026-12-05',
    paidAt: null,
    leaseStart: '2026-01-01',
    leaseEnd: '2026-12-31',
    avatarTone: '#C7D8CE',
    trustScore: 42,
    anxietyScore: 64,
    satisfactionScore: 38,
    mood: 'anxious',
  }

  const flagged: GameMessage = {
    id: 'msg-1',
    threadId: 'thread-test',
    sender: 'tenant',
    kind: 'text',
    content: '加微信 abc12345',
    flags: moderateText('加微信 abc12345'),
    meta: {},
    createdAt: '2026-12-06T10:00:00.000Z',
  }

  const thread: GameThread = {
    id: 'thread-test',
    tenantId: 'tenant-test',
    title: '测试线程',
    type: 'rent',
    createdAt: '2026-12-06T09:00:00.000Z',
    updatedAt: '2026-12-06T10:00:00.000Z',
    messages: [flagged],
  }

  const repair: RepairTicket = {
    id: 'repair-test',
    threadId: 'thread-test',
    tenantId: 'tenant-test',
    roomId: 'room-a101',
    title: '水管渗水',
    faultType: 'plumbing',
    urgency: 'HIGH',
    description: '上水管接口持续渗水',
    status: 'PENDING',
    assignee: null,
    slaHours: 4,
    slaDueAt: '2026-12-06T13:30:00.000Z',
    slaState: 'ON_TRACK',
    estimatedCostCents: null,
    actualCostCents: null,
    resolutionNote: null,
    createdAt: '2026-12-06T09:30:00.000Z',
    updatedAt: '2026-12-06T09:30:00.000Z',
    resolvedAt: null,
    history: [{ type: 'created', at: '2026-12-06T09:30:00.000Z' }],
  }

  it('computes a stable SHA-256 over canonical JSON excluding integrity', async () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}')
    expect(await sha256Hex('hello')).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824')

    const payload = await buildLocalThreadExport(tenant, thread, [repair])
    const { integrity, ...base } = payload
    expect(integrity.algorithm).toBe('SHA-256')
    expect(integrity.digest).toHaveLength(64)
    expect(integrity.digest).toBe(await sha256Hex(canonicalJson(base)))
    expect(payload.summary.messageCount).toBe(1)
    expect(payload.summary.flaggedMessageCount).toBe(1)
    expect(payload.summary.repairStatuses.PENDING).toBe(1)
    expect(payload.summary.checksumScope).toBe('canonical-json-excluding-integrity')
  })

  it('builds a safe attachment filename', () => {
    expect(exportFileName('thread/测试 01')).toBe('thread-thread____01-export.json')
  })
})
