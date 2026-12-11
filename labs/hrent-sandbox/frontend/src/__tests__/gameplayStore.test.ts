import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { api } from '@/api/client'
import { useGameplayStore } from '@/stores/gameplay'
import type {
  DisputeEvidence,
  EvidenceListResponse,
  GameMessage,
  GameThread,
  Tenant,
  TenantSummary,
  TenantThreadsResponse,
} from '@/types'

vi.mock('@/api/client', () => ({
  ApiError: class ApiError extends Error {
    status: number
    code: string
    detail: unknown
    constructor(status: number, code: string, message: string, detail: unknown = null) {
      super(message)
      this.status = status
      this.code = code
      this.detail = detail
    }
  },
  api: {
    listTenants: vi.fn(),
    getTenantThreads: vi.fn(),
    sendMessage: vi.fn(),
    createRepair: vi.fn(),
    listEvidence: vi.fn(),
    createEvidence: vi.fn(),
    exportEvidence: vi.fn(),
    exportThread: vi.fn(),
    sendSystemNotice: vi.fn(),
  },
}))

const listTenants = vi.mocked(api.listTenants)
const getTenantThreads = vi.mocked(api.getTenantThreads)
const sendMessage = vi.mocked(api.sendMessage)
const listEvidence = vi.mocked(api.listEvidence)
const sendSystemNotice = vi.mocked(api.sendSystemNotice)

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolver) => {
    resolve = resolver
  })
  return { promise, resolve }
}

const tenantA: Tenant = {
  id: 'tenant-a',
  name: '租客 A',
  role: 'tenant',
  roomId: 'room-a',
  roomLabel: 'A-101',
  monthlyRentCents: 300000,
  rentStatus: 'PAID',
  rentDueDate: '2026-12-05',
  paidAt: '2026-12-04T00:00:00Z',
  leaseStart: '2026-01-01',
  leaseEnd: '2026-12-31',
  avatarTone: '#ccc',
  trustScore: 50,
  anxietyScore: 30,
  satisfactionScore: 50,
  mood: 'calm',
}

const tenantB: Tenant = { ...tenantA, id: 'tenant-b', name: '租客 B', roomId: 'room-b', roomLabel: 'A-102' }

const tenantSummary = (tenant: Tenant): TenantSummary => ({
  ...tenant,
  threadCount: 1,
  openRepairCount: 0,
  lastMessageAt: null,
  lastMessagePreview: null,
})

function thread(id: string, tenantId: string): GameThread {
  return {
    id,
    tenantId,
    title: id,
    type: 'rent',
    createdAt: '2026-12-06T00:00:00Z',
    updatedAt: '2026-12-06T00:00:00Z',
    messages: [],
  }
}

function evidence(id: string, threadId: string): DisputeEvidence {
  return {
    id,
    threadId,
    tenantId: null,
    repairId: null,
    messageId: null,
    trigger: 'MANUAL',
    status: 'SEALED',
    action: 'RETAIN',
    riskScore: 0,
    threshold: 0,
    subjectRoles: ['landlord', 'tenant'],
    ruleHits: [],
    originalContent: '【原文已封存】',
    displayContent: '摘要',
    contextBefore: [],
    contextAfter: [],
    note: null,
    createdAt: '2026-12-06T00:00:00Z',
    createdBy: 'LANDLORD',
    previousHash: 'GENESIS',
    headHash: 'hash',
    chain: [],
    contextBeforeCount: 0,
    contextAfterCount: 0,
    chainLength: 3,
    redacted: true,
  }
}

function threadsResponse(tenant: Tenant, threads: GameThread[]): TenantThreadsResponse {
  return { tenant, threads, repairs: [] }
}

describe('gameplay async ownership', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    const storage = new Map<string, string>()
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
    })
    // Pinia store uses window.setTimeout; keep the node timer implementation.
    Object.defineProperty(globalThis, 'window', { configurable: true, value: globalThis })
    listTenants.mockResolvedValue([tenantSummary(tenantA), tenantSummary(tenantB)])
  })

  it('drops an evidence response that belongs to a previously selected thread', async () => {
    const store = useGameplayStore()
    store.threads = [thread('thread-a', tenantA.id), thread('thread-b', tenantB.id)]
    store.activeThreadId = 'thread-a'

    const slowA = deferred<EvidenceListResponse>()
    const fastB = deferred<EvidenceListResponse>()
    listEvidence.mockImplementation((params = {}) =>
      params.threadId === 'thread-a' ? slowA.promise : fastB.promise,
    )

    const loadingA = store.loadEvidence('thread-a')
    store.activeThreadId = 'thread-b'
    const loadingB = store.loadEvidence('thread-b')
    fastB.resolve({ items: [evidence('ev-b', 'thread-b')], count: 1 })
    await loadingB
    slowA.resolve({ items: [evidence('ev-a', 'thread-a')], count: 1 })
    await loadingA

    expect(store.evidence.map((item) => item.id)).toEqual(['ev-b'])
  })

  it('replaces the optimistic message in its own thread but never mutates the new thread', async () => {
    const store = useGameplayStore()
    const threadA = thread('thread-a', tenantA.id)
    const threadB = thread('thread-b', tenantB.id)
    store.threads = [threadA, threadB]
    store.activeThreadId = 'thread-a'
    store.activeTenant = tenantA
    store.tenants = [tenantSummary(tenantA), tenantSummary(tenantB)]

    const pending = deferred<{
      message: GameMessage
      tenant: Tenant
      repairs: []
      evidence: null
      reaction: null
    }>()
    sendMessage.mockReturnValue(pending.promise)

    const sending = store.sendLandlordMessage('你好', { allowAutoReply: false })
    store.activeThreadId = 'thread-b'
    pending.resolve({
      message: {
        id: 'msg-saved',
        threadId: 'thread-a',
        sender: 'landlord',
        kind: 'text',
        content: '你好',
        flags: [],
        meta: {},
        createdAt: '2026-12-06T00:01:00Z',
      },
      tenant: tenantA,
      repairs: [],
      evidence: null,
      reaction: null,
    })
    await sending

    expect(threadA.messages.map((message) => message.id)).toEqual(['msg-saved'])
    expect(threadB.messages).toHaveLength(0)
    expect(store.evidence).toHaveLength(0)
    const [, payload, actor] = sendMessage.mock.calls[0]
    expect(payload.clientRequestId).toMatch(/^landlord-message-/)
    expect(actor).toEqual({ role: 'landlord' })
  })

  it('debounces duplicate submissions while a send is in flight', async () => {
    const store = useGameplayStore()
    store.threads = [thread('thread-a', tenantA.id)]
    store.activeThreadId = 'thread-a'
    store.activeTenant = tenantA
    store.tenants = [tenantSummary(tenantA)]
    sendMessage.mockReturnValue(new Promise(() => {}))

    const first = store.sendLandlordMessage('第一条', { allowAutoReply: false })
    const second = store.sendLandlordMessage('第二条', { allowAutoReply: false })

    await expect(second).resolves.toBe(false)
    expect(sendMessage).toHaveBeenCalledTimes(1)
    void first
  })

  it('pushes one system notice per leak and never declares business effects', async () => {
    const store = useGameplayStore()
    const threadA = thread('thread-a', tenantA.id)
    store.threads = [threadA]
    store.activeThreadId = 'thread-a'
    store.activeTenant = tenantA
    sendSystemNotice.mockResolvedValue({
      id: 'msg-smart-leak',
      threadId: 'thread-a',
      sender: 'system',
      kind: 'system',
      content: '智能逻辑报警：管段「route-1」检测到泄漏',
      flags: [],
      meta: { systemGenerated: true, businessEffects: false },
      createdAt: '2026-12-06T00:02:00Z',
    })

    await expect(store.notifyUtilityLeak('route-1')).resolves.toBe(true)
    await expect(store.notifyUtilityLeak('route-1')).resolves.toBe(true)
    expect(sendSystemNotice).toHaveBeenCalledTimes(1)
    const [, payload] = sendSystemNotice.mock.calls[0]
    expect(payload.meta).toEqual({ routeId: 'route-1', sensor: 'water_leak' })
    expect(payload.meta).not.toHaveProperty('effects')
    expect(threadA.messages.map((message) => message.id)).toEqual(['msg-smart-leak'])

    store.clearLeakNotice('route-1')
    await expect(store.notifyUtilityLeak('route-1')).resolves.toBe(true)
    expect(sendSystemNotice).toHaveBeenCalledTimes(2)
  })
})
