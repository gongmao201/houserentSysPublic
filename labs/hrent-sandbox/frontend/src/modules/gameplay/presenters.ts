import type { RentStatus, Tenant, ThreadType } from '@/types'

const currencyFormatter = new Intl.NumberFormat('zh-CN', {
  style: 'currency',
  currency: 'CNY',
  currencyDisplay: 'narrowSymbol',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})

const timeFormatter = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

const shortDateFormatter = new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric',
  day: 'numeric',
})

const fullDateFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
})

export function formatCurrency(cents: number): string {
  return currencyFormatter.format(cents / 100)
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return timeFormatter.format(date)
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return shortDateFormatter.format(date)
}

export function formatFullDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return fullDateFormatter.format(date)
}

export function formatMessageTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  return sameDay ? timeFormatter.format(date) : `${shortDateFormatter.format(date)} ${timeFormatter.format(date)}`
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return `${shortDateFormatter.format(date)} ${timeFormatter.format(date)}`
}

export const RENT_STATUS_LABEL: Record<RentStatus, string> = {
  PAID: '本期已收',
  DUE: '待收租',
  OVERDUE: '已逾期',
  NONE: '未起租',
}

export const THREAD_TYPE_LABEL: Record<ThreadType, string> = {
  rent: '收租',
  repair: '报修',
  daily: '日常',
  viewing: '看房',
}

export function tenantInitial(tenant: Pick<Tenant, 'name'>): string {
  return [...tenant.name].slice(-2).join('')
}

export function dueText(tenant: Pick<Tenant, 'rentStatus' | 'rentDueDate' | 'paidAt'>): string {
  if (tenant.rentStatus === 'PAID') return `已于 ${formatShortDate(tenant.paidAt)} 收讫`
  if (tenant.rentStatus === 'OVERDUE') return `${formatShortDate(tenant.rentDueDate)} 已到期`
  if (tenant.rentStatus === 'DUE') return `${formatShortDate(tenant.rentDueDate)} 前支付`
  return '尚未生成账单'
}
