import type { RepairTicket, TenantMood } from '@/types'

export type SlaTone = 'neutral' | 'sage' | 'amber' | 'danger'

const SLA_TONE: Record<RepairTicket['slaState'], SlaTone> = {
  ON_TRACK: 'neutral',
  MET: 'sage',
  DUE_SOON: 'amber',
  BREACHED: 'danger',
}

const SLA_LABEL: Record<RepairTicket['slaState'], string> = {
  ON_TRACK: 'SLA 进行中',
  MET: 'SLA 达成',
  DUE_SOON: 'SLA 临近',
  BREACHED: 'SLA 已超时',
}

const MOOD_LABEL: Record<TenantMood, string> = {
  calm: '平稳',
  pleased: '满意',
  anxious: '焦虑',
  upset: '不满',
}

export function slaTone(ticket: Pick<RepairTicket, 'slaState'>): SlaTone {
  return SLA_TONE[ticket.slaState]
}

export function slaLabel(ticket: Pick<RepairTicket, 'slaState' | 'slaHours'>): string {
  const label = SLA_LABEL[ticket.slaState]
  return ticket.slaState === 'ON_TRACK' ? `${ticket.slaHours}h 内处理` : label
}

export function moodLabel(mood: TenantMood): string {
  return MOOD_LABEL[mood]
}
