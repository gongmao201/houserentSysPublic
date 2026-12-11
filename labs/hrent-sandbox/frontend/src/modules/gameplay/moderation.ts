import type {
  FlagSeverity,
  ModerationAction,
  ModerationDecision,
  ModerationFlag,
  ModerationRuleHit,
} from '@/types'

export const TRUNCATE_THRESHOLD = 40
export const BLOCK_THRESHOLD = 75
export const TRUNCATED_PLACEHOLDER = '【因触发非正常内容规则已截断】'

interface Rule {
  key: string
  label: string
  severity: FlagSeverity
  message: string
  pattern: RegExp
  action: Exclude<ModerationAction, 'RETAIN'>
  weight: number
}

const RULES: Rule[] = [
  {
    key: 'contact_phone',
    label: '疑似手机号',
    severity: 'high',
    message: '检测到站外手机号，达到阈值将截断展示；原文仅进入纠纷证据包。',
    pattern: /(?<!\d)(?:\+?86[\s-]?)?1[3-9]\d[\s-]?\d{4}[\s-]?\d{4}(?!\d)/g,
    action: 'TRUNCATE',
    weight: 38,
  },
  {
    key: 'contact_wechat',
    label: '疑似微信号',
    severity: 'high',
    message: '检测到站外联系方式，达到阈值将截断展示并留存证据。',
    pattern: /(?:微信|weixin|wechat|wx|vx|薇信|威信)\s*[:：]?\s*[A-Za-z][-_A-Za-z0-9]{4,19}/gi,
    action: 'TRUNCATE',
    weight: 42,
  },
  {
    key: 'contact_qq',
    label: '疑似 QQ',
    severity: 'high',
    message: '检测到站外即时通讯账号，达到阈值将截断展示。',
    pattern: /(?:QQ|扣扣)\s*[:：]?\s*[1-9]\d{4,11}/gi,
    action: 'TRUNCATE',
    weight: 38,
  },
  {
    key: 'contact_obfuscated',
    label: '联系方式变体',
    severity: 'high',
    message: '检测到使用符号/谐音拆分的联系方式，按站外引流规则处理。',
    pattern: /(?:[VvＶ]\s*[：:]\s*[A-Za-z0-9_-]{5,20}|(?:加|＋|\+)\s*[Vv微薇威]\s*[信芯]?)/gi,
    action: 'TRUNCATE',
    weight: 44,
  },
  {
    key: 'external_url',
    label: '外部链接',
    severity: 'medium',
    message: '外部链接可能指向钓鱼或私下交易页面，达到阈值将截断展示。',
    pattern: /(?:https?:\/\/|www\.)[^\s，。；]+/gi,
    action: 'TRUNCATE',
    weight: 45,
  },
  {
    key: 'contact_email',
    label: '疑似邮箱',
    severity: 'medium',
    message: '建议通过站内消息完成关键沟通并保留凭证。',
    pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
    action: 'FLAG',
    weight: 26,
  },
  {
    key: 'offsite_solicitation',
    label: '站外引流 / 私下交易',
    severity: 'high',
    message: '检测到私聊、扫码或转账引导，达到阈值将阻断并生成纠纷证据包。',
    pattern: /(?:加我|加微信|私聊|扫码|收款码|银行卡号|私下转账|拉群|发红包|刷单|返现)/g,
    action: 'TRUNCATE',
    weight: 52,
  },
  {
    key: 'fraud',
    label: '疑似诈骗',
    severity: 'high',
    message: '检测到保证金、验证码、刷流水等诈骗话术，已阻断并留存审计证据。',
    pattern: /(?:保证金|解冻费|验证码|刷流水|刷单返利|先转账|安全账户|冒充客服|点击链接领取|中奖了)/g,
    action: 'BLOCK',
    weight: 82,
  },
  {
    key: 'threat',
    label: '威胁 / 人身安全',
    severity: 'high',
    message: '检测到威胁或人身安全风险，已阻断发送并生成纠纷证据包。',
    pattern: /(?:弄死|打死|砍死|堵门|报复|让你住不下去|上门砸|人身威胁|小心点|等着瞧|弄你)/g,
    action: 'BLOCK',
    weight: 88,
  },
  {
    key: 'abusive_language',
    label: '不当用语',
    severity: 'medium',
    message: '请保持理性沟通；系统会标记并保留上下文。',
    pattern: /(?:滚出去|废物|骗子|闭嘴|蠢货|傻[逼比]|去死)/g,
    action: 'FLAG',
    weight: 24,
  },
  {
    key: 'unauthorized_transaction',
    label: '越权 / 异常事务指令',
    severity: 'high',
    message: '检测到越权修改合同、租金、账单或门锁权限的指令，已阻断并留存证据。',
    pattern: /(?:免租|退全款|改合同|改租金|改账单|删除记录|清空记录|给我管理员|改门锁密码|把房子过户|伪造|PS流水|修改收款账户)/g,
    action: 'BLOCK',
    weight: 86,
  },
  {
    key: 'flooding',
    label: '异常刷屏',
    severity: 'high',
    message: '检测到重复字符或刷屏内容，已阻断并记录触发上下文。',
    pattern: /(.{1,12})\1{6,}/g,
    action: 'BLOCK',
    weight: 78,
  },
]

function baseFlag(rule: Rule, match: RegExpExecArray): ModerationFlag {
  const start = match.index
  return {
    rule: rule.key,
    label: rule.label,
    severity: rule.severity,
    message: rule.message,
    start,
    end: start + match[0].length,
    excerpt: match[0].slice(0, 120),
  }
}

function collectRuleMatches(text: string): Array<{ flag: ModerationFlag; action: Rule['action']; weight: number }> {
  const hits: Array<{ flag: ModerationFlag; action: Rule['action']; weight: number }> = []
  const seen = new Set<string>()
  for (const rule of RULES) {
    const pattern = new RegExp(rule.pattern.source, rule.pattern.flags)
    let match: RegExpExecArray | null
    while ((match = pattern.exec(text))) {
      if (!match[0]) break
      const key = `${rule.key}:${match.index}:${match.index + match[0].length}`
      if (!seen.has(key)) {
        seen.add(key)
        hits.push({ flag: baseFlag(rule, match), action: rule.action, weight: rule.weight })
      }
    }
  }
  return hits.sort((a, b) => a.flag.start - b.flag.start || a.flag.end - b.flag.end)
}

function repeatedMessage(text: string, previousTexts: string[]): boolean {
  const normalized = text.replace(/\s+/g, '')
  if (normalized.length < 8) return false
  return previousTexts.filter((item) => item.replace(/\s+/g, '') === normalized).length >= 2
}

/** 与后端同语义的前端预检；最终持久化结果以服务端为准。 */
export function moderateText(text: string): ModerationFlag[] {
  return collectRuleMatches(text).map((hit) => hit.flag)
}

export function moderateMessage(text: string, previousTexts: string[] = []): ModerationDecision {
  const matches = collectRuleMatches(text)
  const ruleHits: ModerationRuleHit[] = matches.map(({ flag, action }) => ({
    ...flag,
    action,
    guidance: flag.message,
  }))
  if (repeatedMessage(text, previousTexts)) {
    ruleHits.push({
      rule: 'flooding_repeat',
      label: '重复刷屏',
      severity: 'high',
      message: '检测到与近期消息高度重复的刷屏内容，已阻断并记录。',
      start: 0,
      end: Math.min(text.length, 120),
      excerpt: text.slice(0, 120),
      action: 'BLOCK',
      guidance: '检测到与近期消息高度重复的刷屏内容，已阻断并记录。',
      weight: 78,
    })
  }
  if (text.length > 900) {
    ruleHits.push({
      rule: 'flooding_length',
      label: '超长刷屏',
      severity: 'high',
      message: '单条消息超过 900 字，按刷屏规则阻断。',
      start: 0,
      end: Math.min(text.length, 120),
      excerpt: text.slice(0, 120),
      action: 'BLOCK',
      guidance: '单条消息超过 900 字，按刷屏规则阻断。',
      weight: 78,
    })
  }

  let score = 0
  let forceBlock = false
  let forceTruncate = false
  const reasons: string[] = []
  const seenRules = new Set<string>()
  for (const hit of ruleHits) {
    if (seenRules.has(hit.rule)) {
      score = Math.min(100, score + 4)
      continue
    }
    seenRules.add(hit.rule)
    score = Math.max(score, hit.weight ?? 0)
    if (hit.action === 'BLOCK') forceBlock = true
    if (hit.action === 'TRUNCATE') forceTruncate = true
    if (!reasons.includes(hit.label)) reasons.push(hit.label)
  }
  score = Math.min(100, score + Math.max(0, ruleHits.length - 1) * 5)

  let action: ModerationAction
  if (forceBlock || score >= BLOCK_THRESHOLD) action = 'BLOCK'
  else if (forceTruncate || score >= TRUNCATE_THRESHOLD) action = 'TRUNCATE'
  else if (ruleHits.length) action = 'FLAG'
  else action = 'RETAIN'

  return {
    action,
    score: Math.round(score * 10) / 10,
    threshold: TRUNCATE_THRESHOLD,
    blockThreshold: BLOCK_THRESHOLD,
    ruleHits,
    displayContent: action === 'TRUNCATE' || action === 'BLOCK' ? TRUNCATED_PLACEHOLDER : text,
    evidenceId: null,
    reasons: reasons.length ? reasons : action === 'RETAIN' ? ['正常内容'] : [],
  }
}

export interface HighlightSegment {
  text: string
  severity?: FlagSeverity
  labels: string[]
}

export function highlightSegments(text: string, flags: ModerationFlag[]): HighlightSegment[] {
  if (!flags.length) return text ? [{ text, labels: [] }] : []
  const ranges = flags
    .filter((flag) => flag.start < flag.end && flag.start < text.length && flag.end > 0)
    .map((flag) => ({
      start: Math.max(0, flag.start),
      end: Math.min(text.length, flag.end),
      severity: flag.severity,
      label: flag.label,
    }))
    .sort((a, b) => a.start - b.start || b.end - a.end)

  const merged: Array<{ start: number; end: number; severity: FlagSeverity; labels: string[] }> = []
  const rank: Record<FlagSeverity, number> = { low: 1, medium: 2, high: 3 }
  for (const range of ranges) {
    const last = merged.at(-1)
    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end)
      if (rank[range.severity] > rank[last.severity]) last.severity = range.severity
      if (!last.labels.includes(range.label)) last.labels.push(range.label)
    } else {
      merged.push({ ...range, labels: [range.label] })
    }
  }

  const segments: HighlightSegment[] = []
  let cursor = 0
  for (const range of merged) {
    if (range.start > cursor) segments.push({ text: text.slice(cursor, range.start), labels: [] })
    segments.push({
      text: text.slice(range.start, range.end),
      severity: range.severity,
      labels: range.labels,
    })
    cursor = range.end
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), labels: [] })
  return segments
}

export function flagSummary(flags: ModerationFlag[]): string[] {
  return [...new Set(flags.map((flag) => flag.label))]
}
