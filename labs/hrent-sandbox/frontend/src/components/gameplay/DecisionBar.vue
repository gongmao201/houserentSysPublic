<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useDecisionStore } from '@/stores/decisions'
import { formatCurrency } from '@/modules/gameplay/presenters'
import AppIcon from '../ui/AppIcon.vue'
import DecisionDialog from './DecisionDialog.vue'

const decisions = useDecisionStore()
const { state, openApplicants, hasAccepted } = storeToRefs(decisions)
const dialogOpen = ref(false)

const intakeCount = computed(() => openApplicants.value.filter((applicant) => applicant.willAccept).length)
const eventLabel = computed(() => {
  const event = state.value?.currentEvent
  if (!event) return '今日无事件'
  return event.status === 'OPEN' ? event.title : `${event.title} · 已处理`
})
const cashTone = computed(() => {
  if (!state.value) return 'ok'
  if (state.value.cashCents < 0) return 'bad'
  if (state.value.projectedEndCents < 0) return 'warn'
  return 'ok'
})

onMounted(() => {
  if (!state.value) void decisions.load()
})
</script>

<template>
  <section class="decision-bar" :class="`decision-bar--${cashTone}`">
    <div class="decision-bar__lead">
      <span class="mono">LANDLORD DESK</span>
      <strong>经营决策</strong>
    </div>

    <div class="decision-bar__cell">
      <span class="decision-bar__icon"><AppIcon name="home" :size="12" /></span>
      <span class="decision-bar__copy">
        <strong class="mono">{{ state ? formatCurrency(state.pricing.monthlyRentCents) : '—' }}</strong>
        <small>{{ state ? `市场 ${formatCurrency(state.pricing.marketRentCents)}` : '加载中' }}</small>
      </span>
    </div>

    <div class="decision-bar__cell">
      <span class="decision-bar__icon"><AppIcon name="users" :size="12" /></span>
      <span class="decision-bar__copy">
        <strong class="mono">{{ hasAccepted ? '已签约' : `${intakeCount} / ${openApplicants.length}` }}</strong>
        <small>{{ hasAccepted ? '新租客已入住' : '可接受 / 候选' }}</small>
      </span>
    </div>

    <div class="decision-bar__cell">
      <span class="decision-bar__icon"><AppIcon name="alert" :size="12" /></span>
      <span class="decision-bar__copy">
        <strong>{{ eventLabel }}</strong>
        <small>{{ state?.currentEvent?.status === 'OPEN' ? '两选一，今天不做也会发酵' : '今天的事件已落账' }}</small>
      </span>
    </div>

    <div class="decision-bar__cell decision-bar__cash">
      <span class="decision-bar__icon"><AppIcon name="wallet" :size="12" /></span>
      <span class="decision-bar__copy">
        <strong class="mono">{{ state ? formatCurrency(state.cashCents) : '—' }}</strong>
        <small>{{ state ? `日固定 ${formatCurrency(state.dailyCostCents)}` : '试营业现金' }}</small>
      </span>
    </div>

    <button type="button" class="decision-bar__open" @click="dialogOpen = true">
      进入决策台
      <AppIcon name="arrowRight" :size="11" />
    </button>

    <DecisionDialog :open="dialogOpen" @close="dialogOpen = false" />
  </section>
</template>

<style scoped>
.decision-bar {
  display: grid;
  min-height: 54px;
  flex: none;
  grid-template-columns: 108px repeat(4, minmax(0, 1fr)) auto;
  align-items: center;
  gap: 10px;
  padding: 7px 12px;
  border: 1px solid rgba(40, 54, 45, 0.12);
  border-radius: 13px;
  background:
    linear-gradient(90deg, rgba(255, 253, 247, 0.82), rgba(250, 248, 241, 0.66)),
    var(--surface-raised);
  box-shadow: 0 5px 18px rgba(40, 54, 45, 0.04);
}

.decision-bar--warn {
  border-color: rgba(195, 138, 49, 0.22);
}

.decision-bar--bad {
  border-color: rgba(183, 73, 53, 0.24);
  background: linear-gradient(90deg, rgba(250, 237, 232, 0.9), rgba(250, 248, 241, 0.72));
}

.decision-bar__lead {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-right: 10px;
  border-right: 1px solid var(--line-soft);
}

.decision-bar__lead span {
  color: var(--accent);
  font-size: 6px;
  letter-spacing: 0.14em;
}

.decision-bar__lead strong {
  color: var(--ink-75);
  font-size: 10px;
  font-weight: 650;
}

.decision-bar__cell {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
}

.decision-bar__icon {
  display: grid;
  width: 22px;
  height: 22px;
  flex: none;
  border-radius: 7px;
  background: var(--panel-muted);
  color: var(--ink-50);
  place-items: center;
}

.decision-bar__cash .decision-bar__icon {
  background: var(--sage-soft);
  color: var(--sage-deep);
}

.decision-bar--warn .decision-bar__cash .decision-bar__icon {
  background: var(--amber-soft);
  color: #8a5d18;
}

.decision-bar--bad .decision-bar__cash .decision-bar__icon {
  background: var(--danger-soft);
  color: var(--danger);
}

.decision-bar__copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 1px;
}

.decision-bar__copy strong {
  overflow: hidden;
  color: var(--ink-65);
  font-size: 9px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.decision-bar__copy small {
  overflow: hidden;
  color: var(--ink-40);
  font-size: 7px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.decision-bar__open {
  display: flex;
  min-height: 32px;
  align-items: center;
  gap: 5px;
  padding: 0 11px;
  border-radius: 9px;
  background: var(--accent);
  color: #fffaf2;
  font-size: 8px;
  font-weight: 600;
  white-space: nowrap;
}

.decision-bar__open:hover {
  background: var(--accent-deep);
}

@media (max-width: 760px) {
  .decision-bar {
    grid-template-columns: 1fr auto;
    gap: 6px;
  }

  .decision-bar__lead {
    border-right: none;
  }

  .decision-bar__cell:nth-of-type(2),
  .decision-bar__cell:nth-of-type(3) {
    display: none;
  }

  .decision-bar__open {
    grid-column: 2;
    grid-row: 1 / span 2;
  }
}
</style>
