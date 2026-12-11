<script setup lang="ts">
import { nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useGameplayStore } from '@/stores/gameplay'
import { FAULT_TYPE_LABEL } from '@/modules/gameplay/stateMachine'
import type { RepairFaultType, RepairUrgency } from '@/types'
import AppIcon from '../ui/AppIcon.vue'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()
const gameplay = useGameplayStore()
const { activeTenant, sending } = storeToRefs(gameplay)

const form = reactive({
  title: '',
  faultType: 'plumbing' as RepairFaultType,
  urgency: 'MEDIUM' as RepairUrgency,
  description: '',
})
const localError = ref('')

const faultOptions: RepairFaultType[] = ['plumbing', 'electricity', 'aircon', 'door_lock', 'other']
const urgencyOptions: Array<{ value: RepairUrgency; label: string; note: string }> = [
  { value: 'LOW', label: '低', note: '可预约处理' },
  { value: 'MEDIUM', label: '中', note: '24 小时内' },
  { value: 'HIGH', label: '高', note: '尽快上门' },
]

function reset(): void {
  form.title = ''
  form.faultType = 'plumbing'
  form.urgency = 'MEDIUM'
  form.description = ''
  localError.value = ''
  gameplay.clearError()
}

async function submit(): Promise<void> {
  const title = form.title.trim()
  const description = form.description.trim()
  if (title.length < 3) {
    localError.value = '请填写至少 3 个字的故障标题'
    return
  }
  if (description.length < 5) {
    localError.value = '请补充至少 5 个字的故障描述'
    return
  }
  if (!activeTenant.value) {
    localError.value = '尚未选择租客'
    return
  }
  localError.value = ''
  const created = await gameplay.createRepair({
    title,
    faultType: form.faultType,
    urgency: form.urgency,
    description,
    roomId: activeTenant.value.roomId,
  })
  if (created) emit('close')
  else localError.value = gameplay.error || '报修提交失败，请稍后重试'
}

function close(): void {
  if (sending.value) return
  emit('close')
}

let returnFocus: HTMLElement | null = null

function restoreFocus(): void {
  const target = returnFocus
  returnFocus = null
  if (!target?.isConnected) return
  nextTick(() => target.focus())
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !props.open) return
  event.preventDefault()
  event.stopImmediatePropagation()
  close()
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      reset()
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
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="open" class="repair-backdrop" @click.self="close">
        <section class="repair-dialog" role="dialog" aria-modal="true" aria-labelledby="repair-dialog-title">
          <header class="repair-dialog__head">
            <span class="repair-dialog__icon"><AppIcon name="wrench" :size="19" /></span>
            <div>
              <span class="mono">NEW WORK ORDER / {{ activeTenant?.roomLabel ?? '—' }}</span>
              <h2 id="repair-dialog-title">登记报修工单</h2>
            </div>
            <button type="button" class="repair-dialog__close" aria-label="关闭" @click="close">
              <AppIcon name="close" :size="16" />
            </button>
          </header>

          <div class="repair-dialog__tenant">
            <span class="tenant-chip-avatar" :style="{ background: activeTenant?.avatarTone }">
              {{ activeTenant?.name?.slice(-1) ?? '客' }}
            </span>
            <div>
              <span>报修发起人</span>
              <strong>{{ activeTenant?.name ?? '未选择租客' }} · {{ activeTenant?.roomLabel ?? '—' }}</strong>
            </div>
            <span class="tenant-mode mono">TENANT</span>
          </div>

          <div class="form-field">
            <label for="repair-title">故障标题 <em>必填</em></label>
            <input id="repair-title" v-model="form.title" maxlength="36" placeholder="例如：卫生间上水管持续渗水" />
          </div>

          <div class="form-field">
            <label>故障类型</label>
            <div class="fault-grid">
              <button
                v-for="type in faultOptions"
                :key="type"
                type="button"
                :class="{ 'is-active': form.faultType === type }"
                @click="form.faultType = type"
              >
                {{ FAULT_TYPE_LABEL[type] }}
              </button>
            </div>
          </div>

          <div class="form-field">
            <label>紧急程度</label>
            <div class="urgency-grid">
              <button
                v-for="item in urgencyOptions"
                :key="item.value"
                type="button"
                :class="[`urgency-${item.value.toLowerCase()}`, { 'is-active': form.urgency === item.value }]"
                @click="form.urgency = item.value"
              >
                <span>{{ item.label }}</span>
                <small>{{ item.note }}</small>
              </button>
            </div>
          </div>

          <div class="form-field">
            <label for="repair-description">故障描述 <em>必填</em></label>
            <textarea
              id="repair-description"
              v-model="form.description"
              rows="3"
              maxlength="240"
              placeholder="描述故障现象、出现时间，以及方便上门的时段…"
            ></textarea>
            <span class="char-count mono">{{ form.description.length }}/240</span>
          </div>

          <div class="repair-dialog__note">
            <AppIcon name="shield" :size="12" />
            <span>工单提交后会生成一条租客消息，并按 PENDING → IN_PROGRESS → RESOLVED 流转。</span>
          </div>

          <div v-if="localError" class="form-error">
            <AppIcon name="alert" :size="12" />
            {{ localError }}
          </div>

          <footer class="repair-dialog__actions">
            <button type="button" class="btn" :disabled="sending" @click="close">取消</button>
            <button type="button" class="btn btn--primary" :disabled="sending || !activeTenant" @click="submit">
              <span v-if="sending" class="mini-spinner"></span>
              <AppIcon v-else name="send" :size="13" />
              {{ sending ? '提交中…' : '提交报修单' }}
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
  z-index: 1000;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 22px;
  background: rgba(17, 28, 23, 0.46);
  backdrop-filter: blur(5px);
}

.repair-dialog {
  position: relative;
  width: min(475px, 100%);
  max-height: calc(100vh - 44px);
  padding: 22px;
  overflow-y: auto;
  border: 1px solid rgba(255, 255, 255, 0.58);
  border-radius: 18px;
  background: var(--panel-strong);
  box-shadow: 0 32px 100px rgba(15, 25, 19, 0.28);
}

.repair-dialog__head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.repair-dialog__icon {
  display: flex;
  width: 38px;
  height: 38px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  background: var(--amber-soft);
  color: #8e6420;
}

.repair-dialog__head > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.repair-dialog__head .mono {
  color: var(--ink-35);
  font-size: 5.8px;
  font-weight: 500;
  letter-spacing: 0.07em;
}

.repair-dialog__head h2 {
  margin: 0;
  color: var(--ink);
  font-family: var(--font-display);
  font-size: 19px;
  font-weight: 500;
  letter-spacing: -0.035em;
}

.repair-dialog__close {
  display: flex;
  width: 28px;
  height: 28px;
  align-items: center;
  justify-content: center;
  margin-left: auto;
  border-radius: 7px;
  color: var(--ink-35);
}

.repair-dialog__close:hover {
  background: var(--panel-muted);
  color: var(--ink);
}

.repair-dialog__tenant {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 14px;
  padding: 8px;
  border: 1px solid var(--line-soft);
  border-radius: 8px;
  background: var(--panel);
}

.tenant-chip-avatar {
  display: flex;
  width: 28px;
  height: 28px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  color: rgba(35, 48, 40, 0.75);
  font-family: var(--font-serif);
  font-size: 10px;
  font-weight: 600;
}

.repair-dialog__tenant > div {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 1px;
}

.repair-dialog__tenant span {
  color: var(--ink-35);
  font-size: 6px;
}

.repair-dialog__tenant strong {
  color: var(--ink-65);
  font-size: 8.5px;
  font-weight: 500;
}

.tenant-mode {
  padding: 2px 4px;
  border-radius: 3px;
  background: var(--panel-muted);
  color: var(--ink-35) !important;
  font-size: 5.5px !important;
}

.form-field {
  position: relative;
  margin-top: 12px;
}

.form-field > label {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 5px;
  color: var(--ink-55);
  font-size: 7.8px;
  font-weight: 500;
}

.form-field label em {
  color: var(--accent);
  font-size: 5.8px;
  font-style: normal;
}

.form-field input,
.form-field textarea {
  width: 100%;
  padding: 8px 9px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--panel-strong);
  color: var(--ink-80);
  font-size: 9.5px;
  line-height: 1.55;
  transition:
    border-color 150ms ease,
    box-shadow 150ms ease;
}

.form-field input:focus,
.form-field textarea:focus {
  border-color: var(--ink-35);
  box-shadow: 0 0 0 3px rgba(48, 64, 53, 0.05);
}

.form-field input::placeholder,
.form-field textarea::placeholder {
  color: var(--ink-30);
}

.char-count {
  position: absolute;
  right: 7px;
  bottom: 5px;
  color: var(--ink-25);
  font-size: 5.5px;
}

.fault-grid {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 3px;
}

.fault-grid button {
  min-height: 30px;
  border: 1px solid var(--line-soft);
  border-radius: 5px;
  color: var(--ink-45, #7f8981);
  font-size: 7px;
  transition:
    border-color 150ms ease,
    background-color 150ms ease,
    color 150ms ease;
}

.fault-grid button:hover {
  border-color: var(--line-strong);
  color: var(--ink-65);
}

.fault-grid button.is-active {
  border-color: var(--ink-65);
  background: var(--ink);
  color: #fff8eb;
}

.urgency-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
}

.urgency-grid button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 29px;
  border: 1px solid var(--line-soft);
  border-radius: 5px;
  color: var(--ink-45, #7f8981);
  transition:
    border-color 150ms ease,
    background-color 150ms ease;
}

.urgency-grid span {
  font-size: 7.5px;
  font-weight: 600;
}

.urgency-grid small {
  font-size: 5.5px;
  opacity: 0.55;
}

.urgency-low.is-active {
  border-color: var(--sage);
  background: var(--sage-soft);
  color: var(--sage-deep);
}

.urgency-medium.is-active {
  border-color: var(--amber);
  background: var(--amber-soft);
  color: #7d5819;
}

.urgency-high.is-active {
  border-color: var(--danger);
  background: var(--danger-soft);
  color: var(--danger);
}

.repair-dialog__note {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 12px;
  padding: 7px 8px;
  border-radius: 6px;
  background: var(--panel-muted);
  color: var(--ink-45, #7f8981);
  font-size: 6.6px;
  line-height: 1.55;
}

.repair-dialog__note :deep(svg) {
  flex: none;
  margin-top: 1px;
}

.form-error {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 9px;
  padding: 6px 8px;
  border-radius: 5px;
  background: var(--danger-soft);
  color: var(--danger);
  font-size: 7px;
}

.repair-dialog__actions {
  display: flex;
  justify-content: flex-end;
  gap: 7px;
  margin-top: 15px;
  padding-top: 12px;
  border-top: 1px solid var(--line-soft);
}

.repair-dialog__actions .btn {
  min-height: 32px;
  padding: 0 13px;
  font-size: 8.5px;
}

.mini-spinner {
  width: 10px;
  height: 10px;
  border: 1.2px solid rgba(255, 255, 255, 0.3);
  border-top-color: currentColor;
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
