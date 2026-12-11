<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { nextRepairStatus } from '@/modules/gameplay/stateMachine'
import type { RepairTicket } from '@/types'
import AppIcon from '../ui/AppIcon.vue'

const props = defineProps<{ open: boolean; ticket: RepairTicket | null; saving?: boolean }>()
const emit = defineEmits<{
  close: []
  submit: [
    payload: {
      status: 'IN_PROGRESS' | 'RESOLVED'
      assignee: string | null
      estimatedCostCents: number | null
      actualCostCents: number | null
      resolutionNote: string | null
    },
  ]
}>()

const assignee = ref('合作维修队')
const estimateYuan = ref('')
const actualYuan = ref('')
const note = ref('')
let returnFocus: HTMLElement | null = null

function requestClose(): void {
  if (props.saving) return
  emit('close')
}

function restoreFocus(): void {
  const target = returnFocus
  returnFocus = null
  if (!target?.isConnected) return
  nextTick(() => target.focus())
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !props.open || !props.ticket || props.saving) return
  event.preventDefault()
  event.stopImmediatePropagation()
  requestClose()
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      const active = document.activeElement
      returnFocus = active instanceof HTMLElement ? active : null
      window.addEventListener('keydown', onKeyDown, true)
      return
    }
    window.removeEventListener('keydown', onKeyDown, true)
    restoreFocus()
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown, true)
  restoreFocus()
})

const target = computed<'IN_PROGRESS' | 'RESOLVED' | null>(() => {
  const next = props.ticket ? nextRepairStatus(props.ticket.status) : null
  return next === 'IN_PROGRESS' || next === 'RESOLVED' ? next : null
})
const isResolve = computed(() => target.value === 'RESOLVED')
const canSubmit = computed(() => Boolean(target.value) && (!isResolve.value || note.value.trim().length >= 2))

watch(
  () => props.ticket?.id,
  () => {
    assignee.value = props.ticket?.assignee || '合作维修队'
    estimateYuan.value = props.ticket?.estimatedCostCents ? String(props.ticket.estimatedCostCents / 100) : ''
    actualYuan.value = props.ticket?.actualCostCents ? String(props.ticket.actualCostCents / 100) : ''
    note.value = props.ticket?.resolutionNote || ''
  },
)

function cents(value: string): number | null {
  const parsed = Number(value.trim())
  if (!Number.isFinite(parsed) || parsed < 0) return null
  return Math.round(parsed * 100)
}

function submit(): void {
  if (!target.value || !canSubmit.value) return
  emit('submit', {
    status: target.value,
    assignee: assignee.value.trim() || null,
    estimatedCostCents: cents(estimateYuan.value),
    actualCostCents: isResolve.value ? cents(actualYuan.value) : null,
    resolutionNote: isResolve.value ? note.value.trim() : null,
  })
}
</script>

<template>
  <Teleport to="body">
    <Transition name="repair-dialog">
      <div v-if="open && ticket" class="repair-backdrop" @click.self="requestClose">
        <section class="repair-modal" role="dialog" aria-modal="true" aria-labelledby="repair-action-title">
          <button type="button" class="repair-close" aria-label="关闭" @click="requestClose">
            <AppIcon name="close" :size="15" />
          </button>
          <span class="repair-eyebrow mono">{{ isResolve ? 'CLOSE TICKET' : 'DISPATCH TICKET' }}</span>
          <h2 id="repair-action-title">{{ isResolve ? '完结工单' : '受理并派单' }}</h2>
          <p class="repair-lede">{{ ticket.title }} · {{ ticket.roomId }}</p>

          <label v-if="!isResolve" class="repair-field">
            <span>维修师傅 / 处理方</span>
            <input v-model="assignee" maxlength="40" placeholder="例如：合作维修队 · 李师傅" />
          </label>

          <label v-if="!isResolve" class="repair-field">
            <span>预估费用（元）</span>
            <input v-model="estimateYuan" inputmode="decimal" placeholder="0.00" />
          </label>

          <label v-if="isResolve" class="repair-field">
            <span>处理说明（必填）</span>
            <textarea v-model="note" rows="3" maxlength="300" placeholder="例如：更换上水管接头并做 24 小时闭水测试。"></textarea>
          </label>

          <label v-if="isResolve" class="repair-field">
            <span>实际费用（元）</span>
            <input v-model="actualYuan" inputmode="decimal" placeholder="0.00" />
          </label>

          <div class="repair-sla">
            <AppIcon name="clock" :size="10" />
            <span>SLA {{ ticket.slaHours }}h · 截止 {{ new Date(ticket.slaDueAt).toLocaleString('zh-CN') }}</span>
          </div>

          <footer class="repair-actions">
            <button type="button" class="btn" @click="requestClose">取消</button>
            <button type="button" class="btn btn--primary" :disabled="!canSubmit || saving" @click="submit">
              {{ saving ? '提交中…' : isResolve ? '确认完结' : '确认派单' }}
            </button>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.repair-backdrop {
  position: fixed;
  z-index: 112;
  display: grid;
  padding: 20px;
  background: rgba(24, 33, 28, 0.45);
  inset: 0;
  place-items: center;
  backdrop-filter: blur(4px);
}

.repair-modal {
  position: relative;
  width: min(410px, 100%);
  padding: 22px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: #fbf7ed;
  box-shadow: 0 24px 70px rgba(20, 28, 23, 0.26);
}

.repair-close {
  position: absolute;
  top: 11px;
  right: 11px;
  display: flex;
  padding: 5px;
  color: var(--ink-35);
}

.repair-eyebrow {
  color: var(--accent);
  font-size: 7px;
  letter-spacing: 0.14em;
}

.repair-modal h2 {
  margin: 5px 0 3px;
  font-family: var(--font-display);
  font-size: 24px;
  font-weight: 500;
}

.repair-lede {
  margin: 0 0 14px;
  color: var(--ink-45);
  font-size: 8px;
}

.repair-field {
  display: flex;
  margin-bottom: 9px;
  flex-direction: column;
  gap: 4px;
}

.repair-field span {
  color: var(--ink-45);
  font-size: 7px;
}

.repair-field input,
.repair-field textarea {
  padding: 8px 9px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.55);
  color: var(--ink-75);
  font-size: 9px;
  resize: vertical;
}

.repair-sla {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 4px 0 14px;
  padding: 6px 7px;
  border-radius: 7px;
  background: rgba(170, 125, 44, 0.08);
  color: #95671f;
  font-size: 7px;
}

.repair-actions {
  display: flex;
  justify-content: flex-end;
  gap: 7px;
}

.repair-dialog-enter-active,
.repair-dialog-leave-active {
  transition: opacity 160ms ease;
}

.repair-dialog-enter-from,
.repair-dialog-leave-to {
  opacity: 0;
}
</style>
