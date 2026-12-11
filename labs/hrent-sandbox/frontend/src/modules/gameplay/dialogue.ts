export type TenantIntent =
  | 'rent'
  | 'repair'
  | 'viewing'
  | 'facility'
  | 'price'
  | 'contract'
  | 'noise'
  | 'smalltalk'

export interface DialogueSlots {
  time?: string
  budget?: number
  room?: string
  issue?: string
}

export interface DialoguePlan {
  intent: TenantIntent
  label: string
  confidence: number
  slots: DialogueSlots
  suggestions: string[]
  note: string
}

export interface ChatTurnLike {
  role: 'landlord' | 'tenant' | 'system'
  content: string
  createdAt?: string
}

export interface ChatContext {
  kept: ChatTurnLike[]
  summary: string
  dropped: number
  chars: number
  turns: number
}

const INTENT_RULES: Array<{ intent: TenantIntent; label: string; patterns: RegExp[] }> = [
  {
    intent: 'rent',
    label: '房租 / 账单',
    patterns: [/房租|租金|催|逾期|支付|转账|账单|押金|水电费|欠/],
  },
  {
    intent: 'repair',
    label: '报修 / 上门',
    patterns: [/维修|报修|师傅|漏水|渗水|堵|跳闸|空调|门锁|不热|工单|上门/],
  },
  {
    intent: 'viewing',
    label: '看房 / 预约',
    patterns: [/看房|预约|参观|几点到|楼栋|门禁|空房|入住|搬进来|看这套/],
  },
  {
    intent: 'facility',
    label: '设施 / 条件',
    patterns: [/家具|冰箱|洗衣|热水|网络|宽带|空调|采光|朝向|面积|几平|独卫|阳台|厨房/],
  },
  {
    intent: 'price',
    label: '价格 / 议价',
    patterns: [/便宜|优惠|少一点|能不能降|价格|多少钱|预算|月付|季付/],
  },
  {
    intent: 'contract',
    label: '合同 / 条款',
    patterns: [/合同|条款|签约|押一付|退租|续租|发票|备案/],
  },
  {
    intent: 'noise',
    label: '邻里 / 环境',
    patterns: [/吵|噪音|邻居|消杀|保洁|垃圾|异味|停车/],
  },
  {
    intent: 'smalltalk',
    label: '寒暄 / 其他',
    patterns: [/在吗|你好|谢谢|辛苦|麻烦|收到|好的/],
  },
]

const TIME_PATTERN =
  /(?:(今天|明天|后天|周[一二三四五六日天末]|这周|下周)\s*)?(?:上午|中午|下午|傍晚|晚上)?\s*(?:\d{1,2}\s*[:：]\s*\d{2}|\d{1,2}\s*点(?:半)?|[零一二三四五六七八九十]{1,3}\s*点)/
const ROOM_PATTERN = /(主卧|次卧|儿童房|客厅|餐厅|厨房|卫生间|浴室|阳台|书房|开间|一室|两室|三室)/

export function detectIntent(text: string): { intent: TenantIntent; label: string; confidence: number } {
  let best = { intent: 'smalltalk' as TenantIntent, label: '寒暄 / 其他', confidence: 0.2, hits: 0 }
  for (const rule of INTENT_RULES) {
    const hits = rule.patterns.reduce((total, pattern) => total + (pattern.test(text) ? 1 : 0), 0)
    if (hits > best.hits) {
      best = { intent: rule.intent, label: rule.label, confidence: Math.min(1, 0.45 + hits * 0.28), hits }
    }
  }
  return { intent: best.intent, label: best.label, confidence: best.confidence }
}

export function extractSlots(text: string): DialogueSlots {
  const slots: DialogueSlots = {}
  const time = text.match(TIME_PATTERN)
  if (time) slots.time = time[0].trim()
  const room = text.match(ROOM_PATTERN)
  if (room) slots.room = room[1]
  const budget = text.match(/(?:预算|最多|不超过|只能)\s*(\d{3,5})|(\d{3,5})\s*元/)
  if (budget) {
    const value = Number(budget[1] ?? budget[2])
    if (Number.isFinite(value)) slots.budget = value
  }
  const issues = text.match(/(漏水|渗水|跳闸|门锁坏|空调不制冷|下水堵|马桶堵|热水器坏|窗户关不上)/)
  if (issues) slots.issue = issues[1]
  return slots
}

const SUGGESTIONS: Record<TenantIntent, string[]> = {
  rent: [
    '理解你的情况，今晚先转一半，明早补齐可以吗？',
    '房租请在明天 12:00 前完成支付，站内账单可直接转账。',
    '已收到转账，我会在站内核销本期账单。',
  ],
  repair: [
    '师傅今天下午三点上门，请保持电话畅通。',
    '我先登记工单，师傅上门前会提前站内通知你。',
    '维修已完成，请在 24 小时内检查是否还漏水。',
  ],
  viewing: [
    '周六上午 10:00 可以看房，我把楼栋入口发你。',
    '这套房现在可租，先看 3D 看房链接，合适再约现场。',
    '到了给我发站内消息，我下楼带你走一遍户型。',
  ],
  facility: [
    '房里有床、衣柜、冰箱和洗衣机，热水 24 小时。',
    '采光朝南，客厅带阳台，厨房是独立操作台。',
    '家具清单可以看 3D 参观页，沙发、餐桌和灶台都在。',
  ],
  price: [
    '价格已经是这套房的底价，可以按月付，押一付一。',
    '如果年付可以再谈 200 元/月，但要走平台合同。',
    '预算紧张的话，我先发你看另一套小户型。',
  ],
  contract: [
    '合同走平台标准模板，押一付一，随时可看条款。',
    '续租提前 30 天说，租金按当期挂牌价执行。',
    '退租需要提前 30 天，水电结清后 3 个工作日退押金。',
  ],
  noise: [
    '周六下午两点安排楼道消杀，麻烦提前收好门口物品。',
    '噪音问题我今晚提醒邻居，再出现直接站内报我。',
    '本周会做一次公共区域保洁，垃圾每天傍晚清运。',
  ],
  smalltalk: [
    '收到，有需要随时在站内留言。',
    '好的，我先按这个时间安排。',
    '辛苦你配合，后续进展我会同步。',
  ],
}

export function planDialogue(
  text: string,
  context: { tenantName?: string; rentDue?: string } = {},
): DialoguePlan {
  const { intent, label, confidence } = detectIntent(text)
  const slots = extractSlots(text)
  const suggestions = [...SUGGESTIONS[intent]]
  if (intent === 'rent' && /已结清|结清|已付|付了|已转|到账/.test(text)) {
    suggestions.splice(0, 3,
      '收到，账单我这边同步核销，有问题随时站内说。',
      '已核销，下期到期前我会提前提醒。',
      '好的，付款凭证可在站内账单里查看。',
    )
  } else if (intent === 'rent' && context.rentDue) {
    suggestions[1] = `本期账单到期日是 ${context.rentDue}，请在站内完成支付。`
  }
  if (intent === 'viewing' && slots.time) {
    suggestions[0] = `${slots.time} 可以看房，我把楼栋入口发你。`
  }
  const note =
    intent === 'viewing'
      ? '看房意图：先发 3D 参观链接，再确认现场时间。'
      : intent === 'repair'
        ? '报修意图：先登记工单，再约师傅上门与复核时间。'
        : intent === 'rent'
          ? /已结清|结清|已付|付了|已转|到账/.test(text)
            ? '账单已结清：确认核销，别重复催缴。'
            : '账单意图：确认支付时间，保留站内转账凭证。'
          : `意图：${label}${slots.room ? ` · ${slots.room}` : ''}${slots.time ? ` · ${slots.time}` : ''}`
  return { intent, label, confidence, slots, suggestions, note }
}

const SUMMARY_KEYWORDS = ['房租', '租金', '押金', '维修', '漏水', '师傅', '看房', '预约', '合同', '退租', '噪音', '保洁']

/**
 * 发送给模型 / 展示给用户的上下文预算：
 * 保留最近若干条完整消息，较早内容压缩成事实摘要，避免长对话把关键信息挤掉。
 */
export function buildChatContext(
  turns: ChatTurnLike[],
  options: { maxTurns?: number; maxChars?: number } = {},
): ChatContext {
  const maxTurns = options.maxTurns ?? 8
  const maxChars = options.maxChars ?? 1800
  const kept: ChatTurnLike[] = []
  let chars = 0
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    const turn = turns[index]
    if (kept.length >= maxTurns) break
    if (chars + turn.content.length > maxChars && kept.length > 0) break
    kept.unshift(turn)
    chars += turn.content.length
  }
  const droppedTurns = turns.slice(0, Math.max(0, turns.length - kept.length))
  const summary = summarizeTurns(droppedTurns)
  return {
    kept,
    summary,
    dropped: droppedTurns.length,
    chars,
    turns: turns.length,
  }
}

export function summarizeTurns(turns: ChatTurnLike[]): string {
  if (!turns.length) return ''
  const sentences = turns
    .flatMap((turn) => turn.content.split(/[。！？\n]/))
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length >= 4 && SUMMARY_KEYWORDS.some((keyword) => sentence.includes(keyword)))
  const unique = [...new Set(sentences)].slice(-6)
  if (!unique.length) return `早前 ${turns.length} 条沟通已折叠`
  const text = unique.join('；')
  return text.length > 220 ? `${text.slice(0, 216)}…` : text
}
