import type { RepairTicket, Tenant } from '@/types'
import { formatShortDate } from './presenters'

const PERSONA_REPLIES: Record<string, string[]> = {
  'tenant-lu': [
    '好的，我看到了，晚点收拾一下就按这个时间来。',
    '收到房东，楼道的事我配合。',
    '谢谢，辛苦你安排。',
  ],
  'tenant-chen': [
    '好的哥，我记下了，晚上给你准信。',
    '明白，这两天确实有点紧，我尽快处理。',
    '收到，感谢理解。',
  ],
  'tenant-su': [
    '好的，我今天在家，师傅到了直接敲门就行。',
    '收到，麻烦你帮我盯一下进度。',
    '谢谢房东，有问题我随时拍给你。',
  ],
  'tenant-zhou': [
    '好的，我到时候提前十分钟到。',
    '收到，周六见。',
    '谢谢，麻烦把具体楼栋入口发我一下。',
  ],
}

function pickReply(tenant: Tenant, incoming: string): string {
  const text = incoming.toLowerCase()
  if (/确认|收款|已付|到账/.test(text) && /租|房租|收讫/.test(text)) {
    return '收到！我这边账单也显示已结清了，谢谢房东。'
  }
  if (/房租|租金|催|逾期|支付/.test(text)) {
    if (tenant.id === 'tenant-chen') return '不好意思哥，工资到账晚了两天。我今晚先转一半，明早一定补齐，可以吗？'
    return '好的，我今晚核对一下账单，没问题就转过去。'
  }
  if (/完工|修好|已处理|复核|关闭/.test(text)) {
    return '太好了，现在不漏水了，辛苦师傅跑一趟。'
  }
  if (/受理|师傅|上门|维修|工单/.test(text)) {
    return '好的，我今天都在家，师傅来之前麻烦给我发个消息。'
  }
  if (/看房|周六|预约/.test(text)) {
    return '好的，我周六上午 10 点到，到了联系你。'
  }
  if (/消杀|保洁|走廊/.test(text)) {
    return '收到，我周六把门口的东西收一下。'
  }
  const options = PERSONA_REPLIES[tenant.id] ?? ['收到，谢谢房东。']
  return options[Math.floor(Math.random() * options.length)]
}

export function generateTenantReply(tenant: Tenant, incoming: string): string {
  return pickReply(tenant, incoming)
}

export function rentReminderText(tenant: Tenant): string {
  const due = tenant.rentDueDate ? `（账单到期日 ${formatShortDate(tenant.rentDueDate)}）` : ''
  return `${tenant.name}你好，本期房租${due}已经逾期，请在 48 小时内完成支付。如已转账，请回复凭证，谢谢。`
}

export function rentConfirmedText(tenant: Tenant): string {
  return `已确认收到 ${tenant.name} 本期房租，账单已核销。感谢配合，后续请继续通过站内消息沟通。`
}

export function repairAcceptedText(ticket: RepairTicket): string {
  return `已受理「${ticket.title}」报修，我会安排师傅尽快上门。上门前请保持电话畅通，并在站内同步进度。`
}

export function repairResolvedText(ticket: RepairTicket): string {
  return `「${ticket.title}」已处理并复核完成，工单已关闭。若仍有问题，请在 24 小时内重新提交报修。`
}
