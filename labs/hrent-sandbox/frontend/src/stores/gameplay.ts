import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { ApiError, api } from '@/api/client'
import type {
  DisputeEvidence,
  EvidenceCreateInput,
  GameMessage,
  GameThread,
  MessageCreateInput,
  MessageEffects,
  MessageKind,
  RepairCreateInput,
  RepairStatus,
  RepairTicket,
  Tenant,
  TenantReaction,
  TenantSummary,
  ThreadExportPayload,
} from '@/types'
import { generateTenantReply, rentConfirmedText, rentReminderText, repairAcceptedText, repairResolvedText } from '@/modules/gameplay/replies'
import { canTransitionRepair } from '@/modules/gameplay/stateMachine'
import { moderateMessage } from '@/modules/gameplay/moderation'
import { buildLocalThreadExport, downloadBlob, exportFileName } from '@/modules/gameplay/export'

export interface ExportReceipt {
  filename: string
  digest: string
  at: string
  source: 'server' | 'local'
  incomplete?: boolean
}

export const useGameplayStore = defineStore('gameplay', () => {
  const tenants = ref<TenantSummary[]>([])
  const activeTenant = ref<Tenant | null>(null)
  const threads = ref<GameThread[]>([])
  const repairs = ref<RepairTicket[]>([])
  const activeThreadId = ref('')
  /** 同一条管段在一次 LEAK 事件里只推送一条 system 提示。 */
  const leakNotified = new Set<string>()
  const loadingRoster = ref(false)
  const loadingTenant = ref(false)
  const sending = ref(false)
  const exporting = ref(false)
  const error = ref('')
  const backendOnline = ref(true)
  const initialized = ref(false)
  const autoReply = ref(globalThis.localStorage?.getItem('landlord-sandbox:autoReply') !== 'off')
  const exportReceipt = ref<ExportReceipt | null>(null)
  const evidence = ref<DisputeEvidence[]>([])
  const evidenceLoading = ref(false)
  const evidenceCreating = ref(false)
  const evidenceExporting = ref(false)
  const evidenceError = ref('')
  const activeEvidenceId = ref('')
  const lastReaction = ref<TenantReaction | null>(null)
  const actionRevision = ref(0)
  let loadSequence = 0
  let evidenceSequence = 0
  let actionSequence = 0
  let replyTimers: number[] = []
  let reactionTimer: number | null = null

  function requestKey(prefix: string): string {
    const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    return `${prefix}-${random}`
  }

  const activeThread = computed<GameThread | null>(
    () => threads.value.find((thread) => thread.id === activeThreadId.value) ?? threads.value[0] ?? null,
  )
  const messages = computed(() => activeThread.value?.messages ?? [])
  const activeSummary = computed(() => tenants.value.find((tenant) => tenant.id === activeTenant.value?.id) ?? null)
  const openRepairs = computed(() => repairs.value.filter((repair) => repair.status !== 'RESOLVED'))
  const unresolvedRepairCount = computed(() => openRepairs.value.length)
  const latestRepair = computed(() => {
    const threadId = activeThread.value?.id
    const scoped = threadId ? repairs.value.filter((repair) => repair.threadId === threadId) : repairs.value
    return scoped.find((repair) => repair.status !== 'RESOLVED') ?? scoped[0] ?? null
  })
  const roomOperations = computed<Record<string, { label: string; tone: 'danger' | 'amber' | 'blue' | 'sage' | 'neutral'; tenantId: string; tenantName: string }>>(() => {
    const map: Record<string, { label: string; tone: 'danger' | 'amber' | 'blue' | 'sage' | 'neutral'; tenantId: string; tenantName: string }> = {}
    for (const tenant of tenants.value) {
      let label = '已出租'
      let tone: 'danger' | 'amber' | 'blue' | 'sage' | 'neutral' = 'sage'
      if (tenant.role === 'prospect') {
        label = '看房中'
        tone = 'blue'
      } else if (tenant.rentStatus === 'OVERDUE') {
        label = '欠租'
        tone = 'danger'
      } else if (tenant.openRepairCount > 0) {
        label = `待修 ${tenant.openRepairCount}`
        tone = 'amber'
      } else if (tenant.rentStatus === 'DUE') {
        label = '待收租'
        tone = 'amber'
      }
      map[tenant.roomId] = { label, tone, tenantId: tenant.id, tenantName: tenant.name }
    }
    return map
  })
  const activeEvidence = computed(
    () => evidence.value.find((item) => item.id === activeEvidenceId.value) ?? evidence.value[0] ?? null,
  )
  const moderationAlerts = computed(() =>
    messages.value.filter((message) => message.moderation && message.moderation.action !== 'RETAIN'),
  )

  function errorText(cause: unknown): string {
    if (cause instanceof ApiError) return cause.message
    if (cause instanceof Error) return cause.message
    return '请求失败，请稍后重试'
  }

  function presentReaction(reaction: TenantReaction | null | undefined): void {
    if (!reaction) return
    lastReaction.value = reaction
    actionRevision.value += 1
    if (reactionTimer !== null) window.clearTimeout(reactionTimer)
    reactionTimer = window.setTimeout(() => {
      lastReaction.value = null
      reactionTimer = null
    }, 6200)
  }

  function flagsFromDecision(decision: ReturnType<typeof moderateMessage>) {
    return decision.ruleHits.map(({ rule, label, severity, message, start, end, excerpt }) => ({
      rule,
      label,
      severity,
      message,
      start,
      end,
      excerpt,
    }))
  }

  function captureFailure(cause: unknown): void {
    if (cause instanceof ApiError && cause.status === 0) backendOnline.value = false
    error.value = errorText(cause)
  }

  function setAutoReply(value: boolean): void {
    autoReply.value = value
    globalThis.localStorage?.setItem('landlord-sandbox:autoReply', value ? 'on' : 'off')
  }

  function pickInitialTenant(list: TenantSummary[]): TenantSummary | null {
    const saved = globalThis.localStorage?.getItem('landlord-sandbox:activeTenant')
    const savedMatch = saved ? list.find((tenant) => tenant.id === saved) : null
    return (
      savedMatch ??
      list.find((tenant) => tenant.rentStatus === 'OVERDUE') ??
      list.find((tenant) => tenant.openRepairCount > 0) ??
      list[0] ??
      null
    )
  }

  async function refreshRoster(): Promise<void> {
    try {
      tenants.value = await api.listTenants()
      const active = activeTenant.value
      if (active) {
        const current = tenants.value.find((tenant) => tenant.id === active.id)
        if (current) activeTenant.value = { ...active, ...current }
      }
      backendOnline.value = true
    } catch (cause) {
      captureFailure(cause)
    }
  }

  async function loadTenant(tenantId: string): Promise<void> {
    const sequence = ++loadSequence
    loadingTenant.value = true
    error.value = ''
    try {
      const response = await api.getTenantThreads(tenantId)
      if (sequence !== loadSequence) return
      activeTenant.value = response.tenant
      threads.value = response.threads
      repairs.value = response.repairs
      activeThreadId.value = response.threads[0]?.id ?? ''
      backendOnline.value = true
      globalThis.localStorage?.setItem('landlord-sandbox:activeTenant', tenantId)
      await loadEvidence(response.threads[0]?.id)
    } catch (cause) {
      if (sequence !== loadSequence) return
      captureFailure(cause)
    } finally {
      if (sequence === loadSequence) loadingTenant.value = false
    }
  }

  async function loadEvidence(threadId?: string): Promise<void> {
    const sequence = ++evidenceSequence
    if (!threadId) {
      evidence.value = []
      activeEvidenceId.value = ''
      evidenceLoading.value = false
      return
    }
    evidenceLoading.value = true
    evidenceError.value = ''
    try {
      const response = await api.listEvidence({ threadId, limit: 100 })
      // 回包必须仍属于当前线程；否则会把旧线程证据灌进新视图。
      if (sequence !== evidenceSequence || activeThreadId.value !== threadId) return
      evidence.value = response.items
      if (!response.items.some((item) => item.id === activeEvidenceId.value)) {
        activeEvidenceId.value = response.items[0]?.id ?? ''
      }
    } catch (cause) {
      if (sequence !== evidenceSequence || activeThreadId.value !== threadId) return
      if (cause instanceof ApiError && cause.status === 404) {
        evidence.value = []
      } else {
        evidenceError.value = errorText(cause)
      }
    } finally {
      if (sequence === evidenceSequence) evidenceLoading.value = false
    }
  }

  function selectEvidence(id: string): void {
    if (evidence.value.some((item) => item.id === id)) activeEvidenceId.value = id
  }

  async function upgradeDispute(trigger: EvidenceCreateInput['trigger'], note?: string): Promise<boolean> {
    const thread = activeThread.value
    if (!thread || evidenceLoading.value || evidenceCreating.value) return false
    const targetThreadId = thread.id
    evidenceCreating.value = true
    evidenceError.value = ''
    try {
      const created = await api.createEvidence(targetThreadId, {
        trigger,
        repairId: latestRepair.value?.id ?? null,
        note: note ?? '房东手动升级纠纷',
      })
      if (activeThreadId.value === targetThreadId) {
        evidence.value = [created, ...evidence.value.filter((item) => item.id !== created.id)]
        activeEvidenceId.value = created.id
      }
      return true
    } catch (cause) {
      evidenceError.value = errorText(cause)
      return false
    } finally {
      evidenceCreating.value = false
    }
  }

  async function exportEvidence(evidenceId = activeEvidenceId.value): Promise<void> {
    if (!evidenceId || evidenceExporting.value) return
    evidenceExporting.value = true
    evidenceError.value = ''
    try {
      const result = await api.exportEvidence(evidenceId)
      downloadBlob(result.blob, result.filename)
    } catch (cause) {
      evidenceError.value = errorText(cause)
    } finally {
      evidenceExporting.value = false
    }
  }

  async function initialize(): Promise<void> {
    if (initialized.value && tenants.value.length) return
    loadingRoster.value = true
    error.value = ''
    try {
      const list = await api.listTenants()
      tenants.value = list
      backendOnline.value = true
      initialized.value = true
      const initial = pickInitialTenant(list)
      if (initial) await loadTenant(initial.id)
    } catch (cause) {
      captureFailure(cause)
    } finally {
      loadingRoster.value = false
    }
  }

  function selectThread(threadId: string): void {
    if (!threads.value.some((thread) => thread.id === threadId)) return
    activeThreadId.value = threadId
    activeEvidenceId.value = ''
    lastReaction.value = null
    void loadEvidence(threadId)
  }

  function replaceOptimistic(tempId: string, saved: GameMessage): void {
    const target = threads.value.find((thread) => thread.id === saved.threadId)?.messages
    if (!target) return
    const index = target.findIndex((message) => message.id === tempId)
    if (index >= 0) target.splice(index, 1, saved)
    else target.push(saved)
  }

  function markFailed(tempId: string, threadId: string): void {
    const message = threads.value.find((thread) => thread.id === threadId)?.messages.find((item) => item.id === tempId)
    if (message) message.delivery = 'failed'
  }

  function scheduleTenantReply(threadId: string, incoming: string, tenant: Tenant): void {
    if (!autoReply.value) return
    const text = generateTenantReply(tenant, incoming)
    const timer = window.setTimeout(async () => {
      try {
        const response = await api.sendMessage(
          threadId,
          {
            sender: 'tenant',
            content: text,
            kind: 'text',
            meta: { simulated: true },
            clientRequestId: requestKey('tenant-reply'),
          },
          { role: 'tenant', id: tenant.id },
        )
        if (activeThread.value?.id === threadId && activeTenant.value?.id === tenant.id) {
          activeThread.value.messages.push(response.message)
          repairs.value = response.repairs
          if (response.evidence) {
            evidence.value = [response.evidence, ...evidence.value.filter((item) => item.id !== response.evidence!.id)]
            activeEvidenceId.value = response.evidence.id
          }
        }
        await refreshRoster()
      } catch (cause) {
        if (activeThread.value?.id === threadId) error.value = `模拟租客回复失败：${errorText(cause)}`
      }
    }, 980)
    replyTimers.push(timer)
  }

  interface SendOptions {
    kind?: MessageKind
    effects?: MessageEffects
    allowAutoReply?: boolean
  }

  async function sendLandlordMessage(content: string, options: SendOptions = {}): Promise<boolean> {
    const thread = activeThread.value
    const tenant = activeTenant.value
    const text = content.trim()
    if (!thread || !tenant || !text || sending.value) return false
    const targetThreadId = thread.id
    const targetTenantId = tenant.id
    const requestSequence = ++actionSequence
    const previousTexts = messages.value.slice(-6).map((message) => message.content)
    const decision = moderateMessage(text, previousTexts)
    const tempId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const optimistic: GameMessage = {
      id: tempId,
      threadId: thread.id,
      sender: 'landlord',
      kind: options.kind ?? 'text',
      content: decision.displayContent,
      flags: flagsFromDecision(decision),
      moderation: decision,
      meta: options.effects ? { effects: options.effects } : {},
      createdAt: new Date().toISOString(),
      delivery: 'sending',
    }
    thread.messages.push(optimistic)
    sending.value = true
    error.value = ''
    try {
      const payload: MessageCreateInput = {
        sender: 'landlord',
        content: text,
        kind: options.kind ?? 'text',
        meta: { source: 'sandbox-ui' },
        clientRequestId: requestKey('landlord-message'),
        ...(options.effects ? { effects: options.effects } : {}),
      }
      const response = await api.sendMessage(targetThreadId, payload, { role: 'landlord' })
      replaceOptimistic(tempId, response.message)
      const stillCurrent = requestSequence === actionSequence && activeThreadId.value === targetThreadId
      if (stillCurrent) {
        if (activeTenant.value?.id === targetTenantId) activeTenant.value = response.tenant
        repairs.value = response.repairs
        presentReaction(response.reaction)
        if (response.evidence) {
          evidence.value = [response.evidence, ...evidence.value.filter((item) => item.id !== response.evidence!.id)]
          activeEvidenceId.value = response.evidence.id
        }
        const target = threads.value.find((item) => item.id === targetThreadId)
        if (target) target.updatedAt = response.message.createdAt
      }
      backendOnline.value = true
      const blocked = response.message.moderation?.action === 'BLOCK' || response.message.moderation?.action === 'TRUNCATE'
      if (options.allowAutoReply !== false && !blocked) scheduleTenantReply(targetThreadId, text, response.tenant)
      await refreshRoster()
      return true
    } catch (cause) {
      markFailed(tempId, targetThreadId)
      captureFailure(cause)
      return false
    } finally {
      sending.value = false
    }
  }

  async function sendTenantMessage(content: string): Promise<boolean> {
    const thread = activeThread.value
    const tenant = activeTenant.value
    const text = content.trim()
    if (!thread || !tenant || !text || sending.value) return false
    const targetThreadId = thread.id
    const targetTenantId = tenant.id
    const requestSequence = ++actionSequence
    sending.value = true
    error.value = ''
    try {
      const response = await api.sendMessage(
        targetThreadId,
        {
          sender: 'tenant',
          content: text,
          kind: 'text',
          meta: { simulated: true, source: 'sandbox-tenant-console' },
          clientRequestId: requestKey('tenant-message'),
        },
        { role: 'tenant', id: targetTenantId },
      )
      const stillCurrent = requestSequence === actionSequence && activeThreadId.value === targetThreadId
      const target = threads.value.find((item) => item.id === targetThreadId)
      if (target && !target.messages.some((message) => message.id === response.message.id)) {
        target.messages.push(response.message)
      }
      if (stillCurrent) {
        if (activeTenant.value?.id === targetTenantId) activeTenant.value = response.tenant
        repairs.value = response.repairs
        presentReaction(response.reaction)
        if (response.evidence) {
          evidence.value = [response.evidence, ...evidence.value.filter((item) => item.id !== response.evidence!.id)]
          activeEvidenceId.value = response.evidence.id
        }
      }
      backendOnline.value = true
      await refreshRoster()
      return true
    } catch (cause) {
      captureFailure(cause)
      return false
    } finally {
      sending.value = false
    }
  }

  async function remindRent(): Promise<boolean> {
    const tenant = activeTenant.value
    if (!tenant || tenant.role !== 'tenant' || tenant.rentStatus === 'PAID') return false
    return sendLandlordMessage(rentReminderText(tenant), {
      kind: 'rent_notice',
      effects: { rent: { action: 'REMIND' } },
    })
  }

  async function confirmRent(): Promise<boolean> {
    const tenant = activeTenant.value
    if (!tenant || tenant.role !== 'tenant' || tenant.rentStatus === 'PAID') return false
    return sendLandlordMessage(rentConfirmedText(tenant), {
      kind: 'rent_paid',
      effects: { rent: { action: 'CONFIRM_PAYMENT' } },
    })
  }

  interface RepairActionExtras {
    assignee?: string | null
    estimatedCostCents?: number | null
    actualCostCents?: number | null
    resolutionNote?: string | null
  }

  async function transitionRepair(
    repair: RepairTicket,
    status: RepairStatus,
    extras: RepairActionExtras = {},
  ): Promise<boolean> {
    if (status === 'PENDING' || !canTransitionRepair(repair.status, status)) {
      error.value = `工单状态不能从 ${repair.status} 直接变为 ${status}`
      return false
    }
    const content = status === 'IN_PROGRESS' ? repairAcceptedText(repair) : repairResolvedText(repair)
    return sendLandlordMessage(content, {
      kind: 'repair_update',
      effects: {
        repair: {
          ticketId: repair.id,
          status,
          ...extras,
        },
      },
    })
  }

  async function createRepair(input: RepairCreateInput): Promise<boolean> {
    const thread = activeThread.value
    const tenant = activeTenant.value
    if (!thread || !tenant || tenant.role === 'prospect' || sending.value) return false
    const targetThreadId = thread.id
    const targetTenantId = tenant.id
    const requestSequence = ++actionSequence
    sending.value = true
    error.value = ''
    try {
      const response = await api.createRepair(
        targetThreadId,
        { ...input, clientRequestId: input.clientRequestId ?? requestKey('repair') },
        { role: 'tenant', id: targetTenantId },
      )
      const stillCurrent = requestSequence === actionSequence && activeThreadId.value === targetThreadId
      const target = threads.value.find((item) => item.id === targetThreadId)
      if (target && !target.messages.some((message) => message.id === response.message.id)) {
        target.messages.push(response.message)
      }
      if (stillCurrent && activeTenant.value?.id === targetTenantId) {
        repairs.value = response.repairs
        actionRevision.value += 1
        if (response.evidence) {
          evidence.value = [response.evidence, ...evidence.value.filter((item) => item.id !== response.evidence!.id)]
          activeEvidenceId.value = response.evidence.id
        }
      }
      backendOnline.value = true
      await refreshRoster()
      return true
    } catch (cause) {
      captureFailure(cause)
      return false
    } finally {
      sending.value = false
    }
  }

  async function exportActiveThread(): Promise<void> {
    const thread = activeThread.value
    const tenant = activeTenant.value
    if (!thread || !tenant || exporting.value) return
    exporting.value = true
    error.value = ''
    try {
      const result = await api.exportThread(thread.id)
      downloadBlob(result.blob, result.filename)
      exportReceipt.value = {
        filename: result.filename,
        digest: result.digest,
        at: new Date().toISOString(),
        source: 'server',
      }
      backendOnline.value = true
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 0) backendOnline.value = false
      try {
        const local = await buildLocalThreadExport(tenant, thread, repairs.value)
        const filename = exportFileName(thread.id)
        const blob = new Blob([JSON.stringify(local, null, 2)], { type: 'application/json;charset=utf-8' })
        downloadBlob(blob, filename)
        exportReceipt.value = {
          filename,
          digest: local.integrity.digest,
          at: new Date().toISOString(),
          source: 'local',
          incomplete: true,
        }
        error.value = `服务端导出失败，已生成本地校验包：${errorText(cause)}`
      } catch (fallbackError) {
        error.value = errorText(fallbackError)
      }
    } finally {
      exporting.value = false
    }
  }

  /**
   * 智能逻辑漏水报警：system 身份由服务端生成，客户端只提交内容。
   * 不携带 rent/repair effects，避免把系统提示变成业务动作。
   */
  async function notifyUtilityLeak(routeId: string): Promise<boolean> {
    const thread = activeThread.value
    if (!thread) {
      error.value = '租客会话尚未载入，漏水提示未推送'
      return false
    }
    const key = `${thread.id}:${routeId}`
    if (leakNotified.has(key)) return true
    leakNotified.add(key)
    try {
      const message = await api.sendSystemNotice(thread.id, {
        content: `智能逻辑报警：管段「${routeId}」检测到泄漏，已触发警报。请尽快登记水电报修。`,
        source: 'smart-logic',
        meta: { routeId, sensor: 'water_leak' },
        clientRequestId: `smart-leak-${routeId}-${Date.now().toString(36)}`,
      })
      if (!thread.messages.some((item) => item.id === message.id)) thread.messages.push(message)
      backendOnline.value = true
      return true
    } catch (cause) {
      leakNotified.delete(key)
      captureFailure(cause)
      return false
    }
  }

  function clearLeakNotice(routeId: string): void {
    for (const key of leakNotified) {
      if (key.endsWith(`:${routeId}`)) leakNotified.delete(key)
    }
  }

  function clearError(): void {
    error.value = ''
  }

  function clearTimers(): void {
    replyTimers.forEach((timer) => window.clearTimeout(timer))
    replyTimers = []
    if (reactionTimer !== null) {
      window.clearTimeout(reactionTimer)
      reactionTimer = null
    }
  }

  return {
    tenants,
    activeTenant,
    activeSummary,
    threads,
    activeThread,
    activeThreadId,
    messages,
    repairs,
    openRepairs,
    unresolvedRepairCount,
    latestRepair,
    roomOperations,
    lastReaction,
    actionRevision,
    loadingRoster,
    loadingTenant,
    sending,
    exporting,
    error,
    backendOnline,
    initialized,
    autoReply,
    exportReceipt,
    evidence,
    evidenceLoading,
    evidenceCreating,
    evidenceExporting,
    evidenceError,
    activeEvidenceId,
    activeEvidence,
    moderationAlerts,
    notifyUtilityLeak,
    clearLeakNotice,
    setAutoReply,
    initialize,
    loadTenant,
    loadEvidence,
    selectEvidence,
    upgradeDispute,
    exportEvidence,
    selectThread,
    sendLandlordMessage,
    sendTenantMessage,
    remindRent,
    confirmRent,
    transitionRepair,
    createRepair,
    exportActiveThread,
    refreshRoster,
    clearError,
    clearTimers,
  }
})
