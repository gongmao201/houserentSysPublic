<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useGameplayStore } from '@/stores/gameplay'
import { useOperationsStore } from '@/stores/operations'
import { formatCurrency, formatShortDate } from '@/modules/gameplay/presenters'
import AppIcon from '../ui/AppIcon.vue'

const gameplay = useGameplayStore()
const operations = useOperationsStore()
const { activeTenant } = storeToRefs(gameplay)
const { ledger } = storeToRefs(operations)

const entries = computed(() => [...(ledger.value?.entries ?? [])].reverse().slice(0, 5))
const reconciled = computed(() => Boolean(ledger.value && ledger.value.outstandingCents === 0 && ledger.value.chargedCents > 0))
const statusLabel = computed(() => {
  if (!ledger.value) return '未生成'
  if (ledger.value.status === 'PAID') return '已核销'
  if (ledger.value.status === 'OVERDUE') return '逾期'
  return '待收'
})

const ENTRY_LABEL = {
  CHARGE: '账单',
  PAYMENT: '到账',
  REMINDER: '催缴',
  ADJUSTMENT: '调整',
}

function reload(): void {
  if (activeTenant.value) void operations.loadLedger(activeTenant.value.id)
}

onMounted(reload)
watch(() => activeTenant.value?.id, reload)
</script>

<template>
  <section v-if="activeTenant && activeTenant.role === 'tenant'" class="ledger-card">
    <header class="ledger-head">
      <div>
        <span class="ledger-eyebrow mono">LEASE LEDGER</span>
        <h3>租约账本</h3>
      </div>
      <span class="ledger-status" :class="{ 'is-ok': reconciled, 'is-risk': ledger?.status === 'OVERDUE' }">
        {{ statusLabel }}
      </span>
    </header>

    <div v-if="ledger" class="ledger-numbers">
      <div>
        <span>本期应收</span>
        <strong class="mono">{{ formatCurrency(ledger.chargedCents) }}</strong>
      </div>
      <div>
        <span>已收</span>
        <strong class="mono is-paid">{{ formatCurrency(ledger.paidCents) }}</strong>
      </div>
      <div>
        <span>未收</span>
        <strong class="mono" :class="{ 'is-risk': ledger.outstandingCents }">
          {{ formatCurrency(ledger.outstandingCents) }}
        </strong>
      </div>
    </div>

    <div v-if="ledger" class="ledger-period mono">
      <span>{{ ledger.period }}</span>
      <span>{{ reconciled ? 'LEDGER RECONCILED' : 'OUTSTANDING' }}</span>
    </div>

    <ul v-if="entries.length" class="ledger-entries">
      <li v-for="entry in entries" :key="entry.id">
        <span class="ledger-entry__type" :class="`is-${entry.entryType.toLowerCase()}`">
          {{ ENTRY_LABEL[entry.entryType] }}
        </span>
        <span class="ledger-entry__note">{{ entry.note || '—' }}</span>
        <span class="ledger-entry__amount mono">
          {{ entry.amountCents ? formatCurrency(entry.amountCents) : '—' }}
        </span>
        <span class="ledger-entry__date mono">{{ formatShortDate(entry.occurredAt) }}</span>
      </li>
    </ul>
    <p v-else class="ledger-empty">尚无账单条目；确认收租后自动写入 PAYMENT。</p>

    <p class="ledger-foot">
      <AppIcon name="shield" :size="9" />
      账本只追加，不覆盖历史；状态标签与 PAYMENT 条目双向核对。
    </p>
  </section>
</template>

<style scoped>
.ledger-card {
  margin-top: 12px;
  padding: 13px;
  border: 1px solid var(--line);
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.4);
}

.ledger-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.ledger-eyebrow {
  color: var(--ink-35);
  font-size: 6px;
  font-weight: 650;
  letter-spacing: 0.13em;
}

.ledger-head h3 {
  margin: 3px 0 0;
  color: var(--ink-75);
  font-size: 11px;
  font-weight: 600;
}

.ledger-status {
  padding: 3px 6px;
  border-radius: 99px;
  background: rgba(170, 125, 44, 0.1);
  color: #95671f;
  font-size: 6.5px;
}

.ledger-status.is-ok {
  background: rgba(79, 120, 92, 0.12);
  color: #4f785c;
}

.ledger-status.is-risk {
  background: rgba(183, 73, 53, 0.1);
  color: #a54d3a;
}

.ledger-numbers {
  display: grid;
  margin-top: 10px;
  gap: 5px;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.ledger-numbers div {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.ledger-numbers span {
  color: var(--ink-35);
  font-size: 6px;
}

.ledger-numbers strong {
  overflow: hidden;
  color: var(--ink-70);
  font-size: 9px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ledger-numbers .is-paid {
  color: #4f785c;
}

.ledger-numbers .is-risk {
  color: #a54d3a;
}

.ledger-period {
  display: flex;
  justify-content: space-between;
  margin: 8px 0 6px;
  padding: 4px 0;
  border-top: 1px dashed var(--line-soft);
  border-bottom: 1px dashed var(--line-soft);
  color: var(--ink-30);
  font-size: 6px;
}

.ledger-entries {
  display: flex;
  margin: 0;
  padding: 0;
  flex-direction: column;
  gap: 4px;
  list-style: none;
}

.ledger-entries li {
  display: grid;
  align-items: center;
  gap: 5px;
  grid-template-columns: 28px minmax(0, 1fr) auto 34px;
}

.ledger-entry__type {
  padding: 2px 3px;
  border-radius: 4px;
  background: rgba(40, 54, 45, 0.06);
  color: var(--ink-45);
  font-size: 6px;
  text-align: center;
}

.ledger-entry__type.is-payment {
  background: rgba(79, 120, 92, 0.12);
  color: #4f785c;
}

.ledger-entry__type.is-reminder {
  background: rgba(170, 125, 44, 0.1);
  color: #95671f;
}

.ledger-entry__note {
  overflow: hidden;
  color: var(--ink-55);
  font-size: 6.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ledger-entry__amount {
  color: var(--ink-65);
  font-size: 6.5px;
}

.ledger-entry__date {
  color: var(--ink-30);
  font-size: 6px;
  text-align: right;
}

.ledger-empty {
  margin: 6px 0;
  color: var(--ink-35);
  font-size: 7px;
}

.ledger-foot {
  display: flex;
  align-items: flex-start;
  gap: 4px;
  margin: 9px 0 0;
  color: var(--ink-30);
  font-size: 6px;
  line-height: 1.45;
}
</style>
