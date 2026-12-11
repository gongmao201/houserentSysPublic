import type { RepairStatus } from '@/types'

export const REPAIR_TRANSITIONS: Record<RepairStatus, RepairStatus[]> = {
  PENDING: ['IN_PROGRESS'],
  IN_PROGRESS: ['RESOLVED'],
  RESOLVED: [],
}

export function canTransitionRepair(from: RepairStatus, to: RepairStatus): boolean {
  return REPAIR_TRANSITIONS[from].includes(to)
}

export function nextRepairStatus(status: RepairStatus): RepairStatus | null {
  return REPAIR_TRANSITIONS[status][0] ?? null
}

export function assertRepairTransition(from: RepairStatus, to: RepairStatus): void {
  if (!canTransitionRepair(from, to)) {
    throw new Error(`报修工单不能从 ${from} 变为 ${to}`)
  }
}

export const REPAIR_STATUS_LABEL: Record<RepairStatus, string> = {
  PENDING: '待受理',
  IN_PROGRESS: '处理中',
  RESOLVED: '已完结',
}

export const REPAIR_STATUS_NOTE: Record<RepairStatus, string> = {
  PENDING: '等待房东受理',
  IN_PROGRESS: '师傅已接单',
  RESOLVED: '问题已关闭',
}

export const REPAIR_URGENCY_LABEL = {
  LOW: '低',
  MEDIUM: '中',
  HIGH: '高',
} as const

export const FAULT_TYPE_LABEL = {
  plumbing: '给排水',
  electricity: '电路',
  aircon: '空调',
  door_lock: '门锁',
  other: '其他',
} as const
