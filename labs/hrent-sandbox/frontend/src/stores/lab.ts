import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { ApiError, api } from '@/api/client'
import type { LabProbeExport, LabProbeRun, LabScenarioSummary } from '@/types'

export const PROBE_DEFINITIONS = [
  {
    id: 'digital-twin',
    label: '数字孪生',
    hypothesis: '同一份 Floorplan 在 2D、3D 与租客报告卡之间无需二次录入。',
    threshold: '报告卡 7 类信息齐全，改图后刷新即变',
    metric: 'layout.saved → report.refresh 的字段一致率 ≥ 95%',
  },
  {
    id: 'utility-diagnosis',
    label: '管线诊断',
    hypothesis: 'LEAK/BROKEN 能在 2D、3D、租客侧形成同一条可解释链路。',
    threshold: '从设 LEAK 到警报/租客提示 ≤ 2 次操作',
    metric: 'utility.leak.trigger 到 tenant.system.notice 的完成率 100%',
  },
  {
    id: 'pricing-decision',
    label: '定价决策',
    hypothesis: '价格—候选—签约—现金反馈闭环可被新手在 3 天内理解。',
    threshold: '3 天内完成定价、接受、事件、结算四步',
    metric: '四个决策动作完成率 ≥ 80%，且能复述现金变化原因',
  },
] as const

export type ProbeId = (typeof PROBE_DEFINITIONS)[number]['id']

interface ApiSample {
  path: string
  method: string
  status: number
  ok: boolean
  durationMs: number
  error?: string
}

export const useLabStore = defineStore('lab', () => {
  const scenarios = ref<LabScenarioSummary[]>([])
  const activeRun = ref<LabProbeRun | null>(null)
  const exportResult = ref<LabProbeExport | null>(null)
  const recentRuns = ref<LabProbeRun[]>([])
  const eventCount = ref(0)
  const apiSamples = ref<ApiSample[]>([])
  const elapsedMs = ref(0)
  const loading = ref(false)
  const busy = ref(false)
  const error = ref('')

  let ticker: number | null = null
  let startedAt = 0
  let queue: Promise<void> = Promise.resolve()
  let listening = false

  const activeProbe = computed(
    () => PROBE_DEFINITIONS.find((probe) => probe.id === activeRun.value?.probeId) ?? null,
  )
  const isRunning = computed(() => activeRun.value?.status === 'ACTIVE')
  const apiP95 = computed(() => {
    const sorted = apiSamples.value.map((sample) => sample.durationMs).sort((a, b) => a - b)
    if (!sorted.length) return 0
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
  })
  const apiAvg = computed(() => {
    if (!apiSamples.value.length) return 0
    const total = apiSamples.value.reduce((sum, sample) => sum + sample.durationMs, 0)
    return Math.round(total / apiSamples.value.length)
  })
  const apiErrors = computed(() => apiSamples.value.filter((sample) => !sample.ok).length)

  function startTicker(): void {
    startedAt = Date.now()
    stopTicker()
    ticker = window.setInterval(() => {
      elapsedMs.value = Date.now() - startedAt
    }, 1000)
  }

  function stopTicker(): void {
    if (ticker !== null) {
      window.clearInterval(ticker)
      ticker = null
    }
  }

  function onApiEvent(event: Event): void {
    if (!isRunning.value) return
    const detail = (event as CustomEvent<ApiSample & { error?: string }>).detail
    if (!detail || detail.path.startsWith('/lab/')) return
    apiSamples.value.push(detail)
    if (apiSamples.value.length > 200) apiSamples.value.shift()
    void record('api', `${detail.method} ${detail.path}`, {
      status: detail.status,
      ok: detail.ok,
      error: detail.error ?? '',
    }, detail.durationMs)
  }

  function ensureListener(): void {
    if (listening) return
    window.addEventListener('hrent:lab-api', onApiEvent)
    listening = true
  }

  function record(
    kind: string,
    name: string,
    payload: Record<string, unknown> = {},
    durationMs: number | null = null,
  ): Promise<void> {
    const run = activeRun.value
    if (!run || run.status !== 'ACTIVE') return Promise.resolve()
    eventCount.value += 1
    queue = queue
      .then(async () => {
        await api.recordLabEvent(run.id, { kind, name, payload, durationMs })
      })
      .catch(() => {
        // Telemetry must never break the game; keep the local count and move on.
      })
    return queue
  }

  async function loadScenarios(): Promise<void> {
    loading.value = true
    error.value = ''
    try {
      scenarios.value = await api.listLabScenarios()
    } catch (cause) {
      error.value = cause instanceof ApiError ? cause.message : '场景列表加载失败'
    } finally {
      loading.value = false
    }
  }

  async function loadRecent(): Promise<void> {
    try {
      recentRuns.value = await api.listLabProbes(10)
    } catch {
      recentRuns.value = []
    }
  }

  async function start(probeId: string, scenarioId?: string, seed = ''): Promise<boolean> {
    busy.value = true
    error.value = ''
    exportResult.value = null
    try {
      const run = await api.startLabProbe({ probeId, scenarioId: scenarioId ?? null, seed })
      activeRun.value = run
      eventCount.value = 0
      apiSamples.value = []
      elapsedMs.value = 0
      ensureListener()
      startTicker()
      await record('probe.started', probeId, { scenarioId: run.scenarioId, seed: run.seed })
      await loadRecent()
      return true
    } catch (cause) {
      error.value = cause instanceof ApiError ? cause.message : '探针启动失败'
      return false
    } finally {
      busy.value = false
    }
  }

  async function finish(notes = ''): Promise<boolean> {
    if (!activeRun.value) return false
    busy.value = true
    error.value = ''
    try {
      await queue
      const result = await api.finishLabProbe(activeRun.value.id, {
        notes,
        metrics: {
          eventCount: eventCount.value,
          apiSamples: apiSamples.value.length,
          apiAvgMs: apiAvg.value,
          apiP95Ms: apiP95.value,
          apiErrors: apiErrors.value,
          uiElapsedMs: elapsedMs.value,
        },
      })
      exportResult.value = result
      activeRun.value = result.run
      stopTicker()
      await loadRecent()
      return true
    } catch (cause) {
      error.value = cause instanceof ApiError ? cause.message : '探针结束失败'
      return false
    } finally {
      busy.value = false
    }
  }

  function download(): void {
    if (!exportResult.value) return
    const blob = new Blob([JSON.stringify(exportResult.value, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${exportResult.value.run.probeId}-${exportResult.value.run.seed}.json`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  function action(name: string, payload: Record<string, unknown> = {}): void {
    void record('action', name, payload)
  }

  function stop(): void {
    stopTicker()
    if (listening) {
      window.removeEventListener('hrent:lab-api', onApiEvent)
      listening = false
    }
  }

  return {
    scenarios,
    activeRun,
    activeProbe,
    exportResult,
    recentRuns,
    eventCount,
    apiSamples,
    elapsedMs,
    loading,
    busy,
    error,
    isRunning,
    apiP95,
    apiAvg,
    apiErrors,
    loadScenarios,
    loadRecent,
    start,
    finish,
    download,
    action,
    record,
    stop,
  }
})
