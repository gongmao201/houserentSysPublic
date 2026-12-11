import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { ApiError, api } from '@/api/client'
import { useLabStore } from '@/stores/lab'
import type {
  DailyTask,
  DaySettlement,
  DisputeCase,
  DisputeCaseCreateInput,
  DisputeDecision,
  LedgerSummary,
  OperationsState,
  SceneSnapshot,
  SceneSnapshotInput,
} from '@/types'

function errorText(cause: unknown): string {
  if (cause instanceof ApiError) return cause.message
  if (cause instanceof Error) return cause.message
  return '经营数据同步失败'
}

export const useOperationsStore = defineStore('operations', () => {
  const state = ref<OperationsState | null>(null)
  const ledger = ref<LedgerSummary | null>(null)
  const snapshots = ref<SceneSnapshot[]>([])
  const cases = ref<DisputeCase[]>([])
  const loading = ref(false)
  const settling = ref(false)
  const snapshotting = ref(false)
  const caseSaving = ref(false)
  const error = ref('')
  const settlement = ref<DaySettlement | null>(null)
  const initialized = ref(false)

  const session = computed(() => state.value?.session ?? null)
  const tasks = computed<DailyTask[]>(() => state.value?.tasks ?? [])
  const sla = computed(() => state.value?.sla ?? null)
  const portfolio = computed(() => state.value?.ledger ?? null)
  const doneTaskCount = computed(() => tasks.value.filter((task) => task.status === 'DONE').length)
  const failedTaskCount = computed(() => tasks.value.filter((task) => task.status === 'FAILED').length)
  const dayProgress = computed(() =>
    tasks.value.length ? Math.round((doneTaskCount.value / tasks.value.length) * 100) : 0,
  )
  const isFinalDay = computed(() => Boolean(session.value && session.value.day >= session.value.totalDays))
  const openCases = computed(() => cases.value.filter((item) => item.status !== 'CLOSED'))

  async function load(): Promise<void> {
    if (loading.value) return
    loading.value = true
    error.value = ''
    try {
      state.value = await api.getOperationsState()
      if (state.value.lastSettlement) settlement.value = state.value.lastSettlement
      initialized.value = true
    } catch (cause) {
      error.value = errorText(cause)
    } finally {
      loading.value = false
    }
  }

  async function loadLedger(tenantId: string): Promise<void> {
    if (!tenantId) {
      ledger.value = null
      return
    }
    try {
      ledger.value = await api.getLedger(tenantId)
    } catch (cause) {
      error.value = errorText(cause)
    }
  }

  async function loadCases(threadId: string): Promise<void> {
    if (!threadId) {
      cases.value = []
      return
    }
    try {
      const response = await api.listDisputeCases(threadId)
      cases.value = response.items
    } catch (cause) {
      error.value = errorText(cause)
    }
  }

  async function loadSnapshots(params: { roomId?: string; tenantId?: string; repairId?: string; caseId?: string } = {}): Promise<void> {
    try {
      const response = await api.listSnapshots({ ...params, limit: 30 })
      snapshots.value = response.items
    } catch (cause) {
      error.value = errorText(cause)
    }
  }

  async function settleCurrentDay(): Promise<DaySettlement | null> {
    const current = session.value
    if (!current || settling.value) return null
    settling.value = true
    error.value = ''
    try {
      const result = await api.settleDay(current.day)
      settlement.value = result
      useLabStore().action('decision.day-settled', {
        day: result.day,
        grade: result.grade,
        cashCents: result.cashCents,
        failed: result.failed,
      })
      await load()
      return result
    } catch (cause) {
      error.value = errorText(cause)
      return null
    } finally {
      settling.value = false
    }
  }

  async function createSnapshot(payload: SceneSnapshotInput): Promise<SceneSnapshot | null> {
    if (snapshotting.value) return null
    snapshotting.value = true
    error.value = ''
    try {
      const created = await api.createSnapshot(payload)
      snapshots.value = [created, ...snapshots.value.filter((item) => item.id !== created.id)]
      await load()
      return created
    } catch (cause) {
      error.value = errorText(cause)
      return null
    } finally {
      snapshotting.value = false
    }
  }

  async function createCase(threadId: string, payload: DisputeCaseCreateInput): Promise<DisputeCase | null> {
    if (caseSaving.value) return null
    caseSaving.value = true
    error.value = ''
    try {
      const created = await api.createDisputeCase(threadId, payload)
      cases.value = [created, ...cases.value.filter((item) => item.id !== created.id)]
      await load()
      return created
    } catch (cause) {
      error.value = errorText(cause)
      return null
    } finally {
      caseSaving.value = false
    }
  }

  async function resolveCase(
    caseId: string,
    decision: DisputeDecision,
    note: string,
    compensationCents = 0,
  ): Promise<DisputeCase | null> {
    if (caseSaving.value) return null
    caseSaving.value = true
    error.value = ''
    try {
      const updated = await api.resolveDisputeCase(caseId, { decision, note, compensationCents })
      cases.value = cases.value.map((item) => (item.id === updated.id ? updated : item))
      await load()
      return updated
    } catch (cause) {
      error.value = errorText(cause)
      return null
    } finally {
      caseSaving.value = false
    }
  }

  async function linkCase(caseId: string, payload: { evidenceId?: string; snapshotId?: string; note?: string }): Promise<DisputeCase | null> {
    try {
      const updated = await api.linkDisputeCase(caseId, payload)
      cases.value = cases.value.map((item) => (item.id === updated.id ? updated : item))
      return updated
    } catch (cause) {
      error.value = errorText(cause)
      return null
    }
  }

  function clearSettlement(): void {
    settlement.value = null
  }

  function clearError(): void {
    error.value = ''
  }

  return {
    state,
    ledger,
    snapshots,
    cases,
    loading,
    settling,
    snapshotting,
    caseSaving,
    error,
    settlement,
    initialized,
    session,
    tasks,
    sla,
    portfolio,
    doneTaskCount,
    failedTaskCount,
    dayProgress,
    isFinalDay,
    openCases,
    load,
    loadLedger,
    loadCases,
    loadSnapshots,
    settleCurrentDay,
    createSnapshot,
    createCase,
    resolveCase,
    linkCase,
    clearSettlement,
    clearError,
  }
})
