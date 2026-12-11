<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import { PROBE_DEFINITIONS, useLabStore } from '@/stores/lab'
import { useOperationsStore } from '@/stores/operations'

const lab = useLabStore()
const operations = useOperationsStore()
const expanded = ref(false)
const probeId = ref<string>('digital-twin')
const scenarioId = ref('')
const notes = ref('')
const flash = ref('')

const selectedProbe = computed(
  () => PROBE_DEFINITIONS.find((probe) => probe.id === probeId.value) ?? PROBE_DEFINITIONS[0],
)
const timer = computed(() => {
  const total = Math.floor(lab.elapsedMs / 1000)
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
})
const canStart = computed(() => !lab.isRunning && !lab.busy)
const statusLabel = computed(() => {
  if (!lab.activeRun) return '未开始'
  return lab.activeRun.status === 'ACTIVE' ? '采集中' : '已结束'
})
const currentScenarioId = computed(() => operations.session?.scenarioId ?? '')
const scenarioHint = computed(() => {
  if (!currentScenarioId.value || !scenarioId.value) return ''
  if (scenarioId.value !== currentScenarioId.value) {
    return `当前库已固定为 ${currentScenarioId.value}；新场景只对空库首次启动生效`
  }
  return ''
})

watch(
  () => lab.scenarios,
  (list) => {
    if (!scenarioId.value && list.length) scenarioId.value = list[0].id
  },
  { immediate: true },
)

onMounted(async () => {
  await Promise.all([lab.loadScenarios(), lab.loadRecent()])
  if (!scenarioId.value && lab.scenarios.length) scenarioId.value = lab.scenarios[0].id
  if (lab.activeRun?.status === 'ACTIVE') {
    expanded.value = true
  }
})

onBeforeUnmount(() => {
  lab.stop()
})

async function startProbe(): Promise<void> {
  flash.value = ''
  const ok = await lab.start(probeId.value, scenarioId.value)
  if (!ok) return
  lab.action('probe.mode', { probeId: probeId.value, scenarioId: lab.activeRun?.scenarioId })
  flash.value = '探针已启动，操作会被记录'
  window.setTimeout(() => (flash.value = ''), 2400)
}

async function finishProbe(): Promise<void> {
  const ok = await lab.finish(notes.value.trim())
  if (!ok) return
  flash.value = '已生成可导出的探针报告'
  expanded.value = true
}

function exportProbe(): void {
  lab.download()
}
</script>

<template>
  <section class="probe-dock" :class="{ expanded }" aria-label="探针工作台">
    <button
      v-if="!expanded"
      class="probe-pill"
      type="button"
      aria-label="打开探针工作台"
      @click="expanded = true"
    >
      <span class="probe-pill-icon"><AppIcon name="scan" :size="18" /></span>
      <span class="probe-pill-label">探针</span>
      <span v-if="lab.isRunning" class="probe-live">
        <span class="probe-live-dot" />
        {{ timer }}
      </span>
      <span v-else class="probe-pill-muted">{{ statusLabel }}</span>
      <AppIcon name="chevronDown" :size="16" />
    </button>

    <template v-else>
      <header class="probe-head">
        <div class="probe-title">
          <span class="probe-mark"><AppIcon name="scan" :size="18" /></span>
          <div>
            <strong>探针工作台</strong>
            <span>记录假设 · 操作 · API 耗时</span>
          </div>
        </div>
        <button class="icon-btn" type="button" aria-label="收起探针工作台" @click="expanded = false">
          <AppIcon name="close" :size="16" />
        </button>
      </header>

      <div class="probe-status" :class="{ live: lab.isRunning }">
        <span class="status-dot" />
        <span>{{ statusLabel }}</span>
        <span v-if="lab.activeRun" class="mono">{{ timer }}</span>
        <span v-if="lab.activeRun" class="probe-events">{{ lab.eventCount }} 事件</span>
      </div>

      <label class="probe-field">
        <span>探针</span>
        <select v-model="probeId" :disabled="lab.isRunning">
          <option v-for="probe in PROBE_DEFINITIONS" :key="probe.id" :value="probe.id">
            {{ probe.label }}
          </option>
        </select>
      </label>

      <div class="probe-hypothesis">
        <p>{{ selectedProbe.hypothesis }}</p>
        <dl>
          <div><dt>阈值</dt><dd>{{ selectedProbe.threshold }}</dd></div>
          <div><dt>指标</dt><dd>{{ selectedProbe.metric }}</dd></div>
        </dl>
      </div>

      <label class="probe-field">
        <span>场景</span>
        <select v-model="scenarioId" :disabled="lab.isRunning">
          <option v-if="!lab.scenarios.length" value="">default</option>
          <option v-for="scenario in lab.scenarios" :key="scenario.id" :value="scenario.id">
            {{ scenario.title }} · {{ scenario.totalDays }} 天
          </option>
        </select>
      </label>
      <p v-if="scenarioHint" class="probe-hint">{{ scenarioHint }}</p>

      <div class="probe-actions">
        <button v-if="!lab.isRunning" class="primary-btn" type="button" :disabled="!canStart" @click="startProbe">
          <AppIcon name="play" :size="15" />
          开始采集
        </button>
        <button v-else class="danger-btn" type="button" :disabled="lab.busy" @click="finishProbe">
          <AppIcon name="check" :size="15" />
          结束并生成报告
        </button>
        <button
          v-if="lab.exportResult"
          class="ghost-btn"
          type="button"
          @click="exportProbe"
        >
          <AppIcon name="download" :size="15" />
          导出 JSON
        </button>
      </div>

      <label v-if="lab.isRunning" class="probe-notes">
        <span>观察备注</span>
        <textarea v-model="notes" rows="2" maxlength="4000" placeholder="记下卡点、误操作或可复现步骤" />
      </label>

      <div v-if="lab.activeRun" class="probe-metrics">
        <div><span>事件</span><strong class="mono">{{ lab.eventCount }}</strong></div>
        <div><span>API 均值</span><strong class="mono">{{ lab.apiAvg }} ms</strong></div>
        <div><span>P95</span><strong class="mono">{{ lab.apiP95 }} ms</strong></div>
        <div><span>错误</span><strong class="mono" :class="{ bad: lab.apiErrors }">{{ lab.apiErrors }}</strong></div>
      </div>

      <p v-if="lab.error" class="probe-error">{{ lab.error }}</p>
      <p v-if="flash" class="probe-flash">{{ flash }}</p>

      <details v-if="lab.exportResult" class="probe-result">
        <summary>最近报告 · {{ lab.exportResult.run.seed }}</summary>
        <pre>{{ JSON.stringify(lab.exportResult.summary, null, 2) }}</pre>
      </details>
    </template>
  </section>
</template>

<style scoped>
.probe-dock {
  position: absolute;
  right: 16px;
  bottom: 16px;
  z-index: 24;
  width: 296px;
  max-width: calc(100vw - 24px);
  max-height: calc(100vh - 32px);
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-md);
  background: var(--surface-raised);
  box-shadow: var(--shadow-soft);
  color: var(--ink);
  font-family: var(--font-sans);
  overflow-x: hidden;
  overflow-y: auto;
}
.probe-pill {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 42px;
  padding: 0 12px;
  border: 0;
  background: var(--surface-raised);
  color: var(--ink);
  cursor: pointer;
  font: inherit;
  text-align: left;
}
.probe-pill-icon,
.probe-mark {
  display: inline-grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  background: var(--blue-soft);
  color: var(--blue);
}
.probe-pill-label {
  font-size: 13px;
  font-weight: 600;
}
.probe-pill-muted {
  margin-left: auto;
  color: var(--text-muted);
  font-size: 11px;
}
.probe-live {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-left: auto;
  color: var(--accent-deep);
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 700;
}
.probe-live-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
  animation: pulse 1.4s ease-in-out infinite;
}
.probe-head {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 12px 8px;
  background: var(--surface-raised);
}
.probe-title {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}
.probe-title strong {
  display: block;
  font-size: 13px;
  font-weight: 650;
}
.probe-title span {
  display: block;
  margin-top: 2px;
  color: var(--text-muted);
  font-size: 10px;
  letter-spacing: 0.02em;
}
.icon-btn {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border: 1px solid var(--line-soft);
  border-radius: 8px;
  background: transparent;
  color: var(--ink-55);
  cursor: pointer;
}
.probe-status {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0 12px 10px;
  padding: 7px 9px;
  border-radius: 9px;
  background: var(--panel-muted);
  color: var(--ink-65);
  font-size: 11px;
}
.probe-status.live {
  background: var(--accent-pale);
  color: var(--accent-deep);
}
.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ink-40);
}
.probe-status.live .status-dot {
  background: var(--accent);
}
.mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}
.probe-events {
  margin-left: auto;
  color: var(--text-muted);
}
.probe-field {
  display: grid;
  grid-template-columns: 34px 1fr;
  align-items: center;
  gap: 8px;
  padding: 0 12px 9px;
  font-size: 11px;
  color: var(--ink-55);
}
.probe-field select,
.probe-notes textarea {
  min-width: 0;
  width: 100%;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--panel);
  color: var(--ink);
  font: inherit;
  font-size: 12px;
}
.probe-field select {
  height: 30px;
  padding: 0 8px;
}
.probe-hypothesis {
  margin: 0 12px 10px;
  padding: 9px 10px;
  border: 1px solid var(--line-soft);
  border-radius: 9px;
  background: var(--panel-muted);
}
.probe-hypothesis p {
  margin: 0 0 6px;
  color: var(--ink-65);
  font-size: 11px;
  line-height: 1.5;
}
.probe-hypothesis dl {
  display: grid;
  gap: 4px;
  margin: 0;
}
.probe-hypothesis div {
  display: grid;
  grid-template-columns: 28px 1fr;
  gap: 6px;
  font-size: 10px;
  line-height: 1.45;
}
.probe-hypothesis dt {
  color: var(--text-faint);
}
.probe-hypothesis dd {
  margin: 0;
  color: var(--ink-50);
}
.probe-hint {
  margin: -4px 12px 8px;
  color: var(--amber);
  font-size: 10px;
  line-height: 1.5;
}
.probe-actions {
  display: flex;
  gap: 7px;
  padding: 0 12px 10px;
}
.primary-btn,
.danger-btn,
.ghost-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 32px;
  padding: 0 10px;
  border-radius: 8px;
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
.primary-btn {
  flex: 1;
  border: 1px solid var(--accent);
  background: var(--accent);
  color: var(--panel-strong);
}
.danger-btn {
  flex: 1;
  border: 1px solid var(--danger);
  background: var(--danger);
  color: var(--panel-strong);
}
.ghost-btn {
  border: 1px solid var(--line-strong);
  background: transparent;
  color: var(--ink-65);
}
.primary-btn:disabled,
.danger-btn:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}
.probe-notes {
  display: grid;
  gap: 5px;
  padding: 0 12px 10px;
  color: var(--ink-55);
  font-size: 10px;
}
.probe-notes textarea {
  padding: 7px 8px;
  resize: vertical;
  line-height: 1.45;
}
.probe-metrics {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 1px;
  margin: 0 12px 10px;
  border: 1px solid var(--line-soft);
  border-radius: 9px;
  background: var(--line-soft);
  overflow: hidden;
}
.probe-metrics div {
  display: grid;
  gap: 2px;
  padding: 7px 8px;
  background: var(--panel);
}
.probe-metrics span {
  color: var(--text-faint);
  font-size: 9px;
  letter-spacing: 0.03em;
}
.probe-metrics strong {
  color: var(--ink);
  font-size: 12px;
  font-weight: 700;
}
.probe-metrics strong.bad {
  color: var(--danger);
}
.probe-error,
.probe-flash {
  margin: 0 12px 10px;
  padding: 7px 8px;
  border-radius: 8px;
  font-size: 10px;
  line-height: 1.45;
}
.probe-error {
  background: var(--danger-soft);
  color: var(--danger);
}
.probe-flash {
  background: var(--sage-soft);
  color: var(--sage-deep);
}
.probe-result {
  margin: 0 12px 12px;
  border-top: 1px solid var(--line-soft);
  padding-top: 8px;
  color: var(--ink-55);
  font-size: 10px;
}
.probe-result summary {
  cursor: pointer;
}
.probe-result pre {
  max-height: 150px;
  margin: 7px 0 0;
  padding: 8px;
  overflow: auto;
  border-radius: 7px;
  background: var(--panel-muted);
  color: var(--ink-65);
  font-family: var(--font-mono);
  font-size: 9px;
  line-height: 1.45;
  white-space: pre-wrap;
}
@keyframes pulse {
  0%, 100% { opacity: 0.35; }
  50% { opacity: 1; }
}
@media (max-width: 620px) {
  .probe-dock {
    right: 12px;
    bottom: 12px;
    left: 12px;
    width: auto;
    max-width: none;
  }
  .probe-metrics {
    grid-template-columns: repeat(2, 1fr);
  }
}
@media (prefers-reduced-motion: reduce) {
  .probe-live-dot { animation: none; }
}
</style>
