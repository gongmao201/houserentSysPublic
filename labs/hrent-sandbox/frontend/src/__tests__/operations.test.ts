import { describe, expect, it } from 'vitest'
import { moodLabel, slaLabel, slaTone } from '@/modules/gameplay/operations'
import type { RepairTicket } from '@/types'

const base = {
  slaHours: 4,
  slaState: 'ON_TRACK',
} as Pick<RepairTicket, 'slaHours' | 'slaState'>

describe('repair SLA presenters', () => {
  it('maps every SLA state to a stable tone', () => {
    expect(slaTone({ slaState: 'ON_TRACK' })).toBe('neutral')
    expect(slaTone({ slaState: 'DUE_SOON' })).toBe('amber')
    expect(slaTone({ slaState: 'BREACHED' })).toBe('danger')
    expect(slaTone({ slaState: 'MET' })).toBe('sage')
  })

  it('keeps the SLA hours visible only while the clock is running', () => {
    expect(slaLabel(base)).toBe('4h 内处理')
    expect(slaLabel({ ...base, slaState: 'DUE_SOON' })).toBe('SLA 临近')
    expect(slaLabel({ ...base, slaState: 'BREACHED' })).toBe('SLA 已超时')
    expect(slaLabel({ ...base, slaState: 'MET' })).toBe('SLA 达成')
  })
})

describe('tenant mood label', () => {
  it('maps all relationship moods to readable Chinese', () => {
    expect(moodLabel('calm')).toBe('平稳')
    expect(moodLabel('pleased')).toBe('满意')
    expect(moodLabel('anxious')).toBe('焦虑')
    expect(moodLabel('upset')).toBe('不满')
  })
})
