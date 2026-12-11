import type {
  DaySettlement,
  DecisionState,
  DisputeCase,
  DisputeCaseCreateInput,
  DisputeCaseLinkInput,
  DisputeCaseList,
  DisputeDecision,
  DisputeEvidence,
  EvidenceCreateInput,
  EvidenceListResponse,
  GameMessage,
  LayoutResponse,
  LabProbeExport,
  LabProbeRun,
  LabScenarioSummary,
  LedgerSummary,
  ListingProfile,
  ListingProfileInput,
  MessageCreateInput,
  MessageMutationResponse,
  OperationsState,
  PortfolioLedger,
  RepairCreateInput,
  RepairCreateResponse,
  SaveLayoutInput,
  SceneSnapshot,
  SceneSnapshotInput,
  SceneSnapshotList,
  TenantSummary,
  TenantThreadsResponse,
  TourBooking,
  TourBookingInput,
  TourBookingStatus,
  TourSlotSummary,
} from '@/types'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly detail: unknown

  constructor(status: number, code: string, message: string, detail: unknown = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.detail = detail
  }
}

const API_BASE = `${(import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '')}/api/v1`
const RAW_HEADERS = { 'X-Actor-Role': 'landlord', 'X-Evidence-Access': 'raw' } as const

function actorHeaders(role: 'landlord' | 'tenant', actorId?: string): Record<string, string> {
  return {
    'X-Actor-Role': role,
    ...(actorId ? { 'X-Actor-Id': actorId } : {}),
  }
}

async function parseError(response: Response): Promise<ApiError> {
  let body: unknown = null
  try {
    body = await response.json()
  } catch {
    body = null
  }
  const detail =
    body && typeof body === 'object' && 'detail' in body
      ? (body as { detail: unknown }).detail
      : body
  let code = `HTTP_${response.status}`
  let message = `请求失败（${response.status}）`
  if (detail && typeof detail === 'object') {
    const value = detail as Record<string, unknown>
    if (typeof value.code === 'string') code = value.code
    if (typeof value.message === 'string') message = value.message
  } else if (typeof detail === 'string') {
    message = detail
  }
  return new ApiError(response.status, code, message, detail)
}

async function requestJson<T>(path: string, init: RequestInit = {}, timeoutMs = 12_000): Promise<T> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  const startedAt = performance.now()
  const method = (init.method ?? 'GET').toUpperCase()
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    })
    if (!response.ok) throw await parseError(response)
    window.dispatchEvent(
      new CustomEvent('hrent:lab-api', {
        detail: {
          method,
          path,
          ok: true,
          status: response.status,
          durationMs: Math.round(performance.now() - startedAt),
        },
      }),
    )
    return (await response.json()) as T
  } catch (error) {
    window.dispatchEvent(
      new CustomEvent('hrent:lab-api', {
        detail: {
          method,
          path,
          ok: false,
          status: error instanceof ApiError ? error.status : 0,
          error: error instanceof ApiError ? error.code : 'NETWORK_ERROR',
          durationMs: Math.round(performance.now() - startedAt),
        },
      }),
    )
    if (error instanceof ApiError) throw error
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ApiError(0, 'TIMEOUT', '请求超时，请确认 FastAPI 服务是否运行在 8000 端口', error)
    }
    throw new ApiError(0, 'NETWORK_ERROR', '无法连接后端服务，请先启动 FastAPI（端口 8000）', error)
  } finally {
    window.clearTimeout(timer)
  }
}

export const api = {
  getLayout(layoutId: string): Promise<LayoutResponse> {
    return requestJson(`/layouts/${encodeURIComponent(layoutId)}`)
  },

  getListingProfile(layoutId: string): Promise<ListingProfile> {
    return requestJson(`/listings/${encodeURIComponent(layoutId)}`)
  },

  saveListingProfile(layoutId: string, payload: ListingProfileInput): Promise<ListingProfile> {
    return requestJson(`/listings/${encodeURIComponent(layoutId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    })
  },

  createTourBooking(payload: TourBookingInput): Promise<TourBooking> {
    return requestJson('/tour-bookings', { method: 'POST', body: JSON.stringify(payload) })
  },

  listTourBookings(params: { layoutId?: string; status?: TourBookingStatus } = {}): Promise<TourBooking[]> {
    const query = new URLSearchParams()
    if (params.layoutId) query.set('layoutId', params.layoutId)
    if (params.status) query.set('status', params.status)
    return requestJson(`/tour-bookings${query.toString() ? `?${query}` : ''}`)
  },

  listTourSlots(layoutId: string): Promise<TourSlotSummary[]> {
    return requestJson(`/tour-bookings/slots?layoutId=${encodeURIComponent(layoutId)}`)
  },

  getTourBooking(id: string): Promise<TourBooking> {
    return requestJson(`/tour-bookings/${encodeURIComponent(id)}`)
  },

  updateTourBooking(id: string, status: TourBookingStatus): Promise<TourBooking> {
    return requestJson(`/tour-bookings/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    })
  },

  saveLayout(layoutId: string, payload: SaveLayoutInput): Promise<LayoutResponse> {
    return requestJson(`/layouts/${encodeURIComponent(layoutId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    })
  },

  listTenants(): Promise<TenantSummary[]> {
    return requestJson('/tenants')
  },

  getTenantThreads(tenantId: string): Promise<TenantThreadsResponse> {
    return requestJson(`/tenants/${encodeURIComponent(tenantId)}/threads`)
  },

  sendMessage(
    threadId: string,
    payload: MessageCreateInput,
    actor?: { role: 'landlord' | 'tenant'; id?: string },
  ): Promise<MessageMutationResponse> {
    return requestJson(`/threads/${encodeURIComponent(threadId)}/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: actor ? actorHeaders(actor.role, actor.id) : undefined,
    })
  },

  sendSystemNotice(
    threadId: string,
    payload: { content: string; source?: string; meta?: Record<string, unknown>; clientRequestId?: string },
  ): Promise<GameMessage> {
    return requestJson(`/threads/${encodeURIComponent(threadId)}/system-notice`, {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: actorHeaders('landlord'),
    })
  },

  createRepair(
    threadId: string,
    payload: RepairCreateInput,
    actor?: { role: 'landlord' | 'tenant'; id?: string },
  ): Promise<RepairCreateResponse> {
    return requestJson(`/threads/${encodeURIComponent(threadId)}/repairs`, {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: actor ? actorHeaders(actor.role, actor.id) : undefined,
    })
  },

  listEvidence(params: { threadId?: string; repairId?: string; limit?: number; offset?: number } = {}): Promise<EvidenceListResponse> {
    const query = new URLSearchParams()
    if (params.threadId) query.set('threadId', params.threadId)
    if (params.repairId) query.set('repairId', params.repairId)
    if (params.limit !== undefined) query.set('limit', String(params.limit))
    if (params.offset !== undefined) query.set('offset', String(params.offset))
    const suffix = query.toString() ? `?${query.toString()}` : ''
    return requestJson(`/evidence${suffix}`)
  },

  getEvidence(evidenceId: string, includeRaw = false): Promise<DisputeEvidence> {
    const suffix = includeRaw ? '?includeRaw=true' : ''
    return requestJson(`/evidence/${encodeURIComponent(evidenceId)}${suffix}`, {
      headers: includeRaw ? RAW_HEADERS : undefined,
    })
  },

  createEvidence(threadId: string, payload: EvidenceCreateInput): Promise<DisputeEvidence> {
    return requestJson(`/threads/${encodeURIComponent(threadId)}/evidence`, {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: actorHeaders('landlord'),
    })
  },

  getOperationsState(): Promise<OperationsState> {
    return requestJson('/operations/state')
  },

  listLabScenarios(): Promise<LabScenarioSummary[]> {
    return requestJson('/lab/scenarios')
  },

  startLabProbe(payload: {
    probeId: string
    scenarioId?: string | null
    seed?: string
  }): Promise<LabProbeRun> {
    return requestJson('/lab/probes', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  listLabProbes(limit = 20): Promise<LabProbeRun[]> {
    return requestJson(`/lab/probes?limit=${limit}`)
  },

  getLabProbe(runId: string): Promise<LabProbeExport> {
    return requestJson(`/lab/probes/${encodeURIComponent(runId)}`)
  },

  recordLabEvent(
    runId: string,
    payload: {
      kind: string
      name: string
      payload?: Record<string, unknown>
      durationMs?: number | null
    },
  ): Promise<LabProbeRun> {
    return requestJson(`/lab/probes/${encodeURIComponent(runId)}/events`, {
      method: 'POST',
      body: JSON.stringify({ runId, ...payload }),
    })
  },

  finishLabProbe(
    runId: string,
    payload: { notes?: string; metrics?: Record<string, unknown> } = {},
  ): Promise<LabProbeExport> {
    return requestJson(`/lab/probes/${encodeURIComponent(runId)}/finish`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  getDecisionState(layoutId?: string): Promise<DecisionState> {
    const query = layoutId ? `?layoutId=${encodeURIComponent(layoutId)}` : ''
    return requestJson(`/decisions/state${query}`)
  },

  refreshApplicants(layoutId?: string): Promise<DecisionState> {
    return requestJson('/decisions/applicants/generate', {
      method: 'POST',
      body: JSON.stringify({ layoutId: layoutId ?? null }),
    })
  },

  acceptApplicant(applicantId: string, roomLabel: string): Promise<DecisionState> {
    return requestJson(`/decisions/applicants/${encodeURIComponent(applicantId)}/accept`, {
      method: 'POST',
      body: JSON.stringify({ roomLabel }),
    })
  },

  resolveDecisionEvent(eventId: string, choice: 'A' | 'B'): Promise<DecisionState> {
    return requestJson(`/decisions/events/${encodeURIComponent(eventId)}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ choice }),
    })
  },

  settleDay(day: number): Promise<DaySettlement> {
    return requestJson('/operations/settle-day', {
      method: 'POST',
      body: JSON.stringify({ day }),
    })
  },

  getLedger(tenantId: string): Promise<LedgerSummary> {
    return requestJson(`/tenants/${encodeURIComponent(tenantId)}/ledger`)
  },

  getPortfolioLedger(): Promise<PortfolioLedger> {
    return requestJson('/operations/ledger')
  },

  createSnapshot(payload: SceneSnapshotInput): Promise<SceneSnapshot> {
    return requestJson('/scene-snapshots', {
      method: 'POST',
      body: JSON.stringify(payload),
      // A 2.5 MB base64 image plus JSON envelope needs a little more room.
    }, 25_000)
  },

  listSnapshots(
    params: { roomId?: string; tenantId?: string; repairId?: string; caseId?: string; limit?: number } = {},
  ): Promise<SceneSnapshotList> {
    const query = new URLSearchParams()
    if (params.roomId) query.set('roomId', params.roomId)
    if (params.tenantId) query.set('tenantId', params.tenantId)
    if (params.repairId) query.set('repairId', params.repairId)
    if (params.caseId) query.set('caseId', params.caseId)
    if (params.limit !== undefined) query.set('limit', String(params.limit))
    const suffix = query.toString() ? `?${query.toString()}` : ''
    return requestJson(`/scene-snapshots${suffix}`)
  },

  listDisputeCases(threadId: string): Promise<DisputeCaseList> {
    return requestJson(`/threads/${encodeURIComponent(threadId)}/disputes`)
  },

  createDisputeCase(threadId: string, payload: DisputeCaseCreateInput): Promise<DisputeCase> {
    return requestJson(`/threads/${encodeURIComponent(threadId)}/disputes`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  linkDisputeCase(caseId: string, payload: DisputeCaseLinkInput): Promise<DisputeCase> {
    return requestJson(`/disputes/${encodeURIComponent(caseId)}/link`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  resolveDisputeCase(
    caseId: string,
    payload: { decision: DisputeDecision; note: string; compensationCents: number },
  ): Promise<DisputeCase> {
    return requestJson(`/disputes/${encodeURIComponent(caseId)}/resolve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  async exportEvidence(evidenceId: string): Promise<{ blob: Blob; filename: string; digest: string }> {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 15_000)
    try {
      const response = await fetch(`${API_BASE}/evidence/${encodeURIComponent(evidenceId)}/export`, {
        signal: controller.signal,
        headers: { Accept: 'application/json', ...RAW_HEADERS },
      })
      if (!response.ok) throw await parseError(response)
      const blob = await response.blob()
      const disposition = response.headers.get('Content-Disposition') ?? ''
      const match = /filename="([^"]+)"/.exec(disposition)
      return {
        blob,
        filename: match?.[1] ?? `evidence-${evidenceId}.json`,
        digest: response.headers.get('X-Content-SHA256') ?? '',
      }
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError(0, 'NETWORK_ERROR', '无法从后端导出证据包', error)
    } finally {
      window.clearTimeout(timer)
    }
  },

  async exportThread(threadId: string): Promise<{ blob: Blob; filename: string; digest: string }> {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 15_000)
    try {
      const response = await fetch(`${API_BASE}/threads/${encodeURIComponent(threadId)}/export`, {
        signal: controller.signal,
        headers: { Accept: 'application/json', ...RAW_HEADERS },
      })
      if (!response.ok) throw await parseError(response)
      const blob = await response.blob()
      const disposition = response.headers.get('Content-Disposition') ?? ''
      const match = /filename="([^"]+)"/.exec(disposition)
      return {
        blob,
        filename: match?.[1] ?? `thread-${threadId}-export.json`,
        digest: response.headers.get('X-Content-SHA256') ?? '',
      }
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError(0, 'NETWORK_ERROR', '无法从后端导出记录', error)
    } finally {
      window.clearTimeout(timer)
    }
  },
}
