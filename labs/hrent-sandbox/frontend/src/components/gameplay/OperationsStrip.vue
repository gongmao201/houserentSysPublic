<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useOperationsStore } from '@/stores/operations'
import { useFeedbackStore } from '@/stores/feedback'
import { formatCurrency } from '@/modules/gameplay/presenters'
import type { DailyTask } from '@/types'
import AppIcon from '../ui/AppIcon.vue'
import DaySettlementDialog from './DaySettlementDialog.vue'

const operations = useOperationsStore()
const feedback = useFeedbackStore()
const { session, tasks, portfolio, sla, doneTaskCount, dayProgress, settlement, settling } = storeToRefs(operations)
const settlementOpen = ref(false)
const confirming = ref(false)
let confirmTimer: number | null = null

const dayLabel = computed(() => (session.value ? `DAY ${session.value.day} / ${session.value.totalDays}` : 'DAY —'))
const canReview = computed(
  () => Boolean(settlement.value && session.value && settlement.value.day === session.value.day),
)

function toneFor(task: DailyTask): string {
  if (task.status === 'DONE') return 'done'
  if (task.status === 'FAILED') return 'failed'
  return 'open'
}

function resetConfirm(): void {
  confirming.value = false
  if (confirmTimer !== null) {
    window.clearTimeout(confirmTimer)
    confirmTimer = null
  }
}

async function settle(): Promise<void> {
  if (canReview.value) {
    settlementOpen.value = true
    return
  }
  if (!confirming.value) {
    confirming.value = true
    confirmTimer = window.setTimeout(resetConfirm, 3800)
    return
  }
  resetConfirm()
  const result = await operations.settleCurrentDay()
  if (!result) {
    feedback.notify({
      tone: 'error',
      title: '结算失败',
      message: operations.error || '请确认后端服务在线。',
    })
    return
  }
  settlementOpen.value = true
  feedback.notify({
    tone: result.grade === 'C' ? 'warning' : 'success',
    title: `第 ${result.day} 天结算 · ${result.grade}`,
    message: `经营分 ${result.score}/100，${result.completed ? '三日试营业结束。' : `进入第 ${result.nextDay} 天。`}`,
  })
}

onBeforeUnmount(resetConfirm)
</script>

<template>
  <section v-if="session" class="operations-strip">
    <div class="ops-day">
      <span class="ops-day__eyebrow mono">TRIAL RUN</span>
      <strong class="mono">{{ dayLabel }}</strong>
      <div class="ops-day__bar"><i :style="{ width: `${dayProgress}%` }"></i></div>
      <small>{{ doneTaskCount }}/{{ tasks.length }} 今日任务</small>
    </div>

    <div class="ops-tasks">
      <article v-for="task in tasks" :key="task.id" class="ops-task" :class="`ops-task--${toneFor(task)}`">
        <span class="ops-task__mark">
          <AppIcon :name="task.status === 'DONE' ? 'check' : task.status === 'FAILED' ? 'close' : 'clock'" :size="10" />
        </span>
        <span class="ops-task__copy">
          <strong>{{ task.title }}</strong>
          <small>{{ task.progress || task.description }}</small>
        </span>
        <em class="mono">{{ task.status === 'DONE' ? `+${task.reward}` : task.status === 'FAILED' ? `-${task.penalty}` : `${task.reward}` }}</em>
      </article>
    </div>

    <div class="ops-metrics">
      <div class="ops-metric">
        <span>本月应收</span>
        <strong class="mono">{{ portfolio ? formatCurrency(portfolio.paidCents) : '—' }}</strong>
        <small v-if="portfolio">待收 {{ formatCurrency(portfolio.outstandingCents) }}</small>
      </div>
      <div class="ops-metric" :class="{ 'is-risk': sla && (sla.breachedCount || sla.highOpenCount) }">
        <span>工单风险</span>
        <strong class="mono">{{ sla ? `${sla.openCount} 开` : '—' }}</strong>
        <small v-if="sla">{{ sla.breachedCount }} 超时 · {{ sla.dueSoonCount }} 临近</small>
      </div>
    </div>

    <div class="ops-actions">
      <button
        type="button"
        class="ops-settle"
        :class="{ 'is-confirm': confirming }"
        :disabled="settling"
        @click="settle"
      >
        <AppIcon :name="canReview ? 'check' : 'arrowRight'" :size="11" />
        {{ settling ? '结算中…' : canReview ? '查看结算' : confirming ? '确认结算？' : '结算今日' }}
      </button>
      <button type="button" class="ops-sound" :aria-pressed="feedback.muted" @click="feedback.toggleMute()">
        {{ feedback.muted ? '静音' : '音效' }}
      </button>
    </div>

    <DaySettlementDialog
      :open="settlementOpen"
      :settlement="settlement"
      :settling="settling"
      @close="settlementOpen = false"
    />
  </section>
</template>

<style scoped>
.operations-strip {
  display: grid;
  min-height: 66px;
  flex: none;
  grid-template-columns: 148px minmax(0, 1fr) 170px auto;
  align-items: center;
  gap: 14px;
  padding: 9px 13px;
  border: 1px solid rgba(40, 54, 45, 0.12);
  border-radius: 15px;
  background:
    linear-gradient(90deg, rgba(255, 255, 255, 0.42), transparent 40%),
    rgba(248, 245, 235, 0.86);
  box-shadow: 0 6px 20px rgba(40, 54, 45, 0.04);
}

.ops-day {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding-right: 12px;
  border-right: 1px solid var(--line-soft);
}

.ops-day__eyebrow {
  color: var(--accent);
  font-size: 6px;
  font-weight: 650;
  letter-spacing: 0.14em;
}

.ops-day strong {
  color: var(--ink-75);
  font-size: 11px;
  letter-spacing: 0.02em;
}

.ops-day__bar {
  width: 100%;
  height: 4px;
  margin-top: 2px;
  overflow: hidden;
  border-radius: 99px;
  background: rgba(40, 54, 45, 0.1);
}

.ops-day__bar i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, #799b81, #4f785c);
  transition: width 220ms ease;
}

.ops-day small {
  color: var(--ink-40);
  font-size: 7px;
}

.ops-tasks {
  display: flex;
  min-width: 0;
  gap: 7px;
  overflow-x: auto;
  scrollbar-width: none;
}

.ops-tasks::-webkit-scrollbar {
  display: none;
}

.ops-task {
  display: flex;
  min-width: 168px;
  max-width: 235px;
  align-items: center;
  gap: 6px;
  padding: 7px 8px;
  border: 1px solid var(--line-soft);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.4);
}

.ops-task--done {
  border-color: rgba(79, 120, 92, 0.2);
  background: rgba(227, 239, 229, 0.5);
}

.ops-task--failed {
  border-color: rgba(183, 73, 53, 0.18);
  background: rgba(248, 232, 225, 0.45);
}

.ops-task__mark {
  display: grid;
  width: 18px;
  height: 18px;
  flex: none;
  border-radius: 50%;
  background: rgba(170, 125, 44, 0.12);
  color: #95671f;
  place-items: center;
}

.ops-task--done .ops-task__mark {
  background: rgba(79, 120, 92, 0.14);
  color: #4f785c;
}

.ops-task--failed .ops-task__mark {
  background: rgba(183, 73, 53, 0.12);
  color: #a54d3a;
}

.ops-task__copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.ops-task__copy strong {
  overflow: hidden;
  color: var(--ink-70);
  font-size: 8px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ops-task__copy small {
  overflow: hidden;
  color: var(--ink-40);
  font-size: 6.5px;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ops-task em {
  color: var(--ink-35);
  font-size: 7px;
  font-style: normal;
}

.ops-metrics {
  display: flex;
  gap: 12px;
  padding-left: 4px;
}

.ops-metric {
  display: flex;
  min-width: 68px;
  flex-direction: column;
  gap: 2px;
}

.ops-metric span {
  color: var(--ink-40);
  font-size: 6.5px;
}

.ops-metric strong {
  color: var(--ink-70);
  font-size: 10px;
}

.ops-metric small {
  color: var(--ink-35);
  font-size: 6.5px;
}

.ops-metric.is-risk strong {
  color: #a04f3c;
}

.ops-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.ops-settle {
  display: inline-flex;
  min-height: 30px;
  align-items: center;
  gap: 5px;
  padding: 0 10px;
  border: 1px solid rgba(40, 54, 45, 0.18);
  border-radius: 8px;
  background: var(--ink-80);
  color: #f9f4e8;
  font-size: 8px;
  white-space: nowrap;
}

.ops-settle.is-confirm {
  background: #a56235;
}

.ops-sound {
  padding: 5px 7px;
  border: 1px solid var(--line);
  border-radius: 7px;
  color: var(--ink-45);
  font-size: 7px;
}

@media (max-width: 1220px) {
  .operations-strip {
    grid-template-columns: 130px minmax(0, 1fr) auto;
  }

  .ops-metrics {
    display: none;
  }
}

@media (max-width: 900px) {
  .operations-strip {
    grid-template-columns: 112px minmax(0, 1fr);
  }

  .ops-actions {
    grid-column: 1 / -1;
    justify-content: flex-end;
  }
}
</style>
