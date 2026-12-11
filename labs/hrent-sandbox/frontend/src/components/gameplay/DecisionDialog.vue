<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useDecisionStore } from '@/stores/decisions'
import { useGameplayStore } from '@/stores/gameplay'
import { useFeedbackStore } from '@/stores/feedback'
import { formatCurrency } from '@/modules/gameplay/presenters'
import type { RentalApplicant } from '@/types'
import AppIcon from '../ui/AppIcon.vue'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()
const decisions = useDecisionStore()
const gameplay = useGameplayStore()
const feedback = useFeedbackStore()
const { state, busy, error } = storeToRefs(decisions)
const rentYuan = ref('')
let returnFocus: HTMLElement | null = null
let applying = false

const pricing = computed(() => state.value?.pricing ?? null)
const applicants = computed(() => state.value?.applicants ?? [])
const currentEvent = computed(() => state.value?.currentEvent ?? null)
const eventOpen = computed(() => currentEvent.value?.status === 'OPEN')
const projectedRisk = computed(() => Boolean(state.value && state.value.projectedEndCents < 0))
const acceptedApplicant = computed(() =>
  applicants.value.find((applicant) => applicant.status === 'ACCEPTED'),
)

function toneForScore(score: number): string {
  if (score >= 75) return 'good'
  if (score >= 50) return 'warn'
  return 'bad'
}

function quietLabel(applicant: RentalApplicant): string {
  if (applicant.quietNeed === 'quiet') return '要安静'
  if (applicant.quietNeed === 'street') return '不介意临街'
  return '安静随缘'
}

function petsLabel(applicant: RentalApplicant): string {
  if (applicant.petsNeed === 'yes') return '养宠'
  if (applicant.petsNeed === 'no') return '不养宠'
  return '宠物随缘'
}

function syncRent(): void {
  if (!state.value) return
  rentYuan.value = String(Math.round(state.value.pricing.monthlyRentCents / 100))
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
      if (!state.value) void decisions.load().then(syncRent)
      else syncRent()
      window.addEventListener('keydown', onKeyDown, true)
      nextTick(() => document.querySelector<HTMLInputElement>('.decision-rent-input')?.focus())
      return
    }
    window.removeEventListener('keydown', onKeyDown, true)
    returnFocus?.focus()
    returnFocus = null
  },
  { immediate: true },
)

watch(
  () => state.value?.pricing.monthlyRentCents,
  () => {
    if (!applying) syncRent()
  },
)

function onKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !props.open || busy.value) return
  event.preventDefault()
  event.stopImmediatePropagation()
  emit('close')
}

async function applyRent(): Promise<void> {
  const yuan = Number(rentYuan.value)
  if (!Number.isFinite(yuan) || yuan <= 0) {
    feedback.notify({ tone: 'warning', title: '定价无效', message: '请输入大于 0 的月租。' })
    return
  }
  applying = true
  const ok = await decisions.applyRent(Math.round(yuan * 100))
  applying = false
  if (ok) {
    syncRent()
    feedback.notify({
      tone: 'success',
      title: '定价已应用',
      message: `候选名单按 ${formatCurrency(Math.round(yuan * 100))} 重新生成。`,
    })
  }
}

async function refreshApplicants(): Promise<void> {
  const ok = await decisions.refreshApplicants()
  if (ok) feedback.notify({ tone: 'success', title: '候选名单已刷新', message: '按当前挂牌价重新生成。' })
}

async function accept(applicant: RentalApplicant): Promise<void> {
  const ok = await decisions.accept(applicant.id)
  if (!ok) return
  await gameplay.refreshRoster()
  feedback.notify({
    tone: 'success',
    title: `${applicant.name} 已签约`,
    message: `首月租金 ${formatCurrency(applicant.agreedRentCents)}，可在租客名录查看。`,
  })
}

async function choose(choice: 'A' | 'B'): Promise<void> {
  const ok = await decisions.resolveEvent(choice)
  if (!ok) return
  await gameplay.refreshRoster()
  feedback.notify({
    tone: 'success',
    title: '事件已处理',
    message: '现金与租客关系已更新，结算页会给出“如果当初”对比。',
  })
}

onBeforeUnmount(() => window.removeEventListener('keydown', onKeyDown, true))
</script>

<template>
  <Teleport to="body">
    <Transition name="decision">
      <div v-if="open" class="decision-backdrop" @click.self="!busy && emit('close')">
        <section class="decision-card" role="dialog" aria-modal="true" aria-labelledby="decision-title">
          <button type="button" class="decision-close" aria-label="关闭决策台" :disabled="busy" @click="emit('close')">
            <AppIcon name="close" :size="16" />
          </button>

          <header class="decision-head">
            <div>
              <span class="mono decision-eyebrow">DAY {{ state?.sessionDay ?? '—' }} / LANDLORD DESK</span>
              <h2 id="decision-title">经营决策台</h2>
              <p>先定价，再选人，最后处理今天的事件。每个选择都会写进现金和结算复盘。</p>
            </div>
            <div class="decision-head__cash" :class="{ 'is-risk': projectedRisk }">
              <span>试营业现金</span>
              <strong class="mono">{{ state ? formatCurrency(state.cashCents) : '—' }}</strong>
              <small>{{ state ? `日终预计 ${formatCurrency(state.projectedEndCents)}` : '加载中' }}</small>
            </div>
          </header>

          <div v-if="error" class="decision-error">
            <AppIcon name="alert" :size="12" />
            <span>{{ error }}</span>
            <button type="button" aria-label="关闭错误" @click="decisions.clearError()">
              <AppIcon name="close" :size="11" />
            </button>
          </div>

          <div v-if="!state" class="decision-loading">
            <span class="decision-spinner"></span>
            正在读取决策状态…
          </div>

          <div v-else class="decision-body">
            <section class="decision-panel decision-pricing">
              <div class="decision-panel__head">
                <div>
                  <span class="decision-kicker mono">01 / PRICE & TENANT</span>
                  <h3>定价与招租</h3>
                </div>
                <span class="decision-ratio" :class="`is-${toneForScore(pricing?.demandScore ?? 0)}`">
                  需求 {{ pricing?.demandScore ?? 0 }}
                </span>
              </div>

              <div class="price-summary">
                <div>
                  <span>当前挂牌</span>
                  <strong class="mono">{{ pricing ? formatCurrency(pricing.monthlyRentCents) : '—' }}</strong>
                </div>
                <div>
                  <span>同户型市场</span>
                  <strong class="mono">{{ pricing ? formatCurrency(pricing.marketRentCents) : '—' }}</strong>
                </div>
                <div>
                  <span>预计空置</span>
                  <strong class="mono">{{ pricing ? `${pricing.daysToFill} 天` : '—' }}</strong>
                </div>
              </div>

              <div class="rent-editor">
                <label>
                  <span>月租定价</span>
                  <span class="rent-input-wrap">
                    <i>¥</i>
                    <input v-model="rentYuan" class="decision-rent-input mono" type="number" min="1" step="100" />
                  </span>
                </label>
                <button type="button" class="decision-secondary" :disabled="busy" @click="rentYuan = String(Math.round((pricing?.recommendedRentCents ?? 0) / 100)); applyRent()">
                  按市场价
                </button>
                <button type="button" class="decision-primary" :disabled="busy || decisions.hasAccepted" @click="applyRent">
                  {{ busy ? '应用中…' : '应用定价' }}
                </button>
              </div>

              <div class="price-scale">
                <span>低价薄利</span>
                <div class="price-scale__track">
                  <i :style="{ width: `${Math.max(8, Math.min(100, (pricing?.ratio ?? 1) * 62))}%` }"></i>
                  <b :style="{ left: `${Math.max(0, Math.min(100, (pricing?.ratio ?? 1) * 62))}%` }"></b>
                </div>
                <span>{{ pricing?.verdict ?? '' }}</span>
              </div>

              <div class="applicant-toolbar">
                <div>
                  <strong>{{ state.acceptedTenantId ? '已签约租客' : `${applicants.filter((item) => item.willAccept).length} 位可接受` }}</strong>
                  <small>{{ state.acceptedTenantId ? '本轮只能签一位，事件继续按天推进' : `预计来客 ${pricing?.expectedApplicants ?? 0} 位，预算不足会拒绝签约` }}</small>
                </div>
                <button type="button" class="decision-icon-btn" :disabled="busy || Boolean(state.acceptedTenantId)" title="刷新候选" @click="refreshApplicants">
                  <AppIcon name="refresh" :size="12" />
                </button>
              </div>

              <div class="applicant-grid">
                <article
                  v-for="(applicant, index) in applicants"
                  :key="applicant.id"
                  class="applicant-card"
                  :class="{ 'is-refused': !applicant.willAccept, 'is-accepted': applicant.status === 'ACCEPTED', 'is-rejected': applicant.status === 'REJECTED' }"
                  :style="{ animationDelay: `${index * 30}ms` }"
                >
                  <div class="applicant-top">
                    <span class="applicant-avatar" :style="{ background: applicant.avatarTone }">{{ applicant.name.slice(0, 1) }}</span>
                    <div class="applicant-name">
                      <strong>{{ applicant.name }}</strong>
                      <small>{{ applicant.occupation }}</small>
                    </div>
                    <span class="applicant-fit" :class="`is-${toneForScore(applicant.fitScore)}`">
                      <b class="mono">{{ applicant.fitScore }}</b>
                      <small>匹配</small>
                    </span>
                  </div>
                  <div class="applicant-facts">
                    <span class="mono">预算 {{ formatCurrency(applicant.budgetCents) }}</span>
                    <span>{{ quietLabel(applicant) }}</span>
                    <span>{{ petsLabel(applicant) }}</span>
                  </div>
                  <p>{{ applicant.riskNote || '预算与挂牌价匹配，可当天签约。' }}</p>
                  <div class="applicant-foot">
                    <strong class="mono">{{ formatCurrency(applicant.agreedRentCents) }}</strong>
                    <button
                      type="button"
                      class="applicant-accept"
                      :disabled="busy || Boolean(state.acceptedTenantId) || !applicant.willAccept || applicant.status !== 'OPEN'"
                      @click="accept(applicant)"
                    >
                      {{ applicant.status === 'ACCEPTED' ? '已签约' : applicant.status === 'REJECTED' ? '已放弃' : !applicant.willAccept ? '会拒绝' : '接受入住' }}
                    </button>
                  </div>
                </article>
              </div>

              <div v-if="!applicants.length" class="decision-empty">
                <AppIcon name="users" :size="14" />
                <span>还没有候选。输入定价后点“应用定价”生成名单。</span>
              </div>
            </section>

            <div class="decision-side">
              <section class="decision-panel decision-event">
                <div class="decision-panel__head">
                  <div>
                    <span class="decision-kicker mono">02 / TODAY EVENT</span>
                    <h3>今日突发事件</h3>
                  </div>
                  <span v-if="currentEvent" class="event-state" :class="{ 'is-open': eventOpen }">
                    {{ eventOpen ? '待处理' : '已落账' }}
                  </span>
                </div>

                <template v-if="currentEvent">
                  <strong class="event-title">{{ currentEvent.title }}</strong>
                  <p class="event-body">{{ currentEvent.body }}</p>

                  <div v-if="eventOpen" class="event-choices">
                    <button type="button" class="event-choice" :disabled="busy" @click="choose('A')">
                      <span class="event-choice__label">{{ currentEvent.optionA.label }}</span>
                      <span class="event-choice__numbers mono">
                        {{ formatCurrency(currentEvent.optionA.cashDeltaCents) }} · 信任 {{ currentEvent.optionA.trustDelta >= 0 ? '+' : '' }}{{ currentEvent.optionA.trustDelta }}
                      </span>
                      <small>{{ currentEvent.optionA.note }}</small>
                    </button>
                    <button type="button" class="event-choice is-alt" :disabled="busy" @click="choose('B')">
                      <span class="event-choice__label">{{ currentEvent.optionB.label }}</span>
                      <span class="event-choice__numbers mono">
                        {{ formatCurrency(currentEvent.optionB.cashDeltaCents) }} · 信任 {{ currentEvent.optionB.trustDelta >= 0 ? '+' : '' }}{{ currentEvent.optionB.trustDelta }}
                      </span>
                      <small>{{ currentEvent.optionB.note }}</small>
                    </button>
                  </div>

                  <div v-else class="event-resolved">
                    <span><AppIcon name="check" :size="11" /> 已选：{{ currentEvent.chosenLabel }}</span>
                    <small>现金 {{ formatCurrency(currentEvent.chosenCashDeltaCents ?? 0) }} · 信任 {{ currentEvent.chosenTrustDelta }}</small>
                  </div>
                </template>
                <div v-else class="decision-empty">今天没有新事件。</div>
              </section>

              <section class="decision-panel decision-cash">
                <div class="decision-panel__head">
                  <div>
                    <span class="decision-kicker mono">03 / CASH & REPLAY</span>
                    <h3>现金与复盘</h3>
                  </div>
                  <span class="decision-cash__state" :class="{ 'is-risk': projectedRisk }">
                    {{ projectedRisk ? '透支预警' : '仍可周转' }}
                  </span>
                </div>

                <div class="cash-ledger">
                  <div><span>起始现金</span><strong class="mono">{{ formatCurrency(state.startingCashCents) }}</strong></div>
                  <div><span>当前现金</span><strong class="mono" :class="{ 'is-risk': state.cashCents < 0 }">{{ formatCurrency(state.cashCents) }}</strong></div>
                  <div><span>日固定支出</span><strong class="mono">{{ formatCurrency(state.dailyCostCents) }}</strong></div>
                  <div><span>日终预计</span><strong class="mono" :class="{ 'is-risk': projectedRisk }">{{ formatCurrency(state.projectedEndCents) }}</strong></div>
                </div>

                <div v-if="state.failureReason" class="cash-failure">
                  <AppIcon name="alert" :size="11" />
                  <span>{{ state.failureReason }}，日终将直接进入失败结算。</span>
                </div>
                <div v-else-if="!acceptedApplicant" class="cash-hint">
                  <AppIcon name="alert" :size="11" />
                  <span>还没有新租客签约；只靠现有租客，三天后现金会被固定支出吃穿。</span>
                </div>

                <div v-if="state.recap.length" class="recap-list">
                  <h4>如果当初</h4>
                  <article v-for="item in state.recap" :key="item.eventId" class="recap-item">
                    <strong>{{ item.title }}</strong>
                    <span>
                      改选「{{ item.alternativeLabel }}」：现金
                      <b class="mono" :class="{ 'is-good': item.cashDifferenceCents >= 0 }">{{ item.cashDifferenceCents >= 0 ? '+' : '' }}{{ formatCurrency(item.cashDifferenceCents) }}</b>
                      ，信任
                      <b class="mono" :class="{ 'is-good': item.trustDifference >= 0 }">{{ item.trustDifference >= 0 ? '+' : '' }}{{ item.trustDifference }}</b>
                    </span>
                  </article>
                </div>
                <div v-else class="decision-empty">处理完今天的事件后，这里会出现“如果当初”的差异。</div>
              </section>
            </div>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.decision-backdrop {
  position: fixed;
  z-index: 125;
  display: grid;
  padding: 24px;
  background: rgba(24, 33, 28, 0.48);
  inset: 0;
  place-items: center;
  backdrop-filter: blur(5px);
}

.decision-card {
  position: relative;
  width: min(980px, 100%);
  max-height: calc(100vh - 48px);
  padding: 24px;
  overflow-y: auto;
  border: 1px solid rgba(40, 54, 45, 0.14);
  border-radius: 20px;
  background:
    radial-gradient(120% 90% at 8% 0%, rgba(255, 253, 247, 0.96), transparent 55%),
    #fbf7ed;
  box-shadow: 0 28px 80px rgba(19, 28, 22, 0.28);
}

.decision-close {
  position: absolute;
  top: 14px;
  right: 14px;
  display: flex;
  padding: 6px;
  border-radius: 50%;
  color: var(--ink-40);
}

.decision-close:hover {
  color: var(--ink-65);
}

.decision-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
  padding-right: 36px;
}

.decision-eyebrow {
  color: var(--accent);
  font-size: 8px;
  letter-spacing: 0.16em;
}

.decision-head h2 {
  margin: 6px 0 5px;
  font-family: var(--font-display);
  font-size: 29px;
  font-weight: 500;
  letter-spacing: -0.04em;
}

.decision-head p {
  max-width: 480px;
  margin: 0;
  color: var(--ink-55);
  font-size: 9px;
  line-height: 1.55;
}

.decision-head__cash {
  display: flex;
  min-width: 190px;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  padding: 10px 13px;
  border: 1px solid rgba(93, 123, 104, 0.18);
  border-radius: 12px;
  background: rgba(223, 232, 223, 0.56);
}

.decision-head__cash.is-risk {
  border-color: rgba(183, 73, 53, 0.22);
  background: rgba(246, 221, 215, 0.52);
}

.decision-head__cash span {
  color: var(--ink-40);
  font-size: 7px;
}

.decision-head__cash strong {
  color: var(--ink-65);
  font-size: 20px;
  font-weight: 700;
}

.decision-head__cash.is-risk strong {
  color: var(--danger);
}

.decision-head__cash small {
  color: var(--ink-45);
  font-size: 7px;
}

.decision-error {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 12px;
  padding: 8px 10px;
  border: 1px solid rgba(183, 73, 53, 0.18);
  border-radius: 8px;
  background: var(--danger-soft);
  color: #8c4836;
  font-size: 8px;
}

.decision-error span {
  flex: 1;
}

.decision-loading {
  display: flex;
  min-height: 220px;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--ink-45);
  font-size: 9px;
}

.decision-spinner {
  width: 12px;
  height: 12px;
  border: 2px solid var(--line);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.decision-body {
  display: grid;
  grid-template-columns: minmax(0, 1.12fr) minmax(0, 0.88fr);
  gap: 14px;
  margin-top: 16px;
}

.decision-side {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.decision-panel {
  padding: 17px;
  border: 1px solid rgba(40, 54, 45, 0.12);
  border-radius: 14px;
  background: var(--surface-raised);
  box-shadow: var(--shadow-soft);
}

.decision-panel__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.decision-kicker {
  color: var(--accent);
  font-size: 7px;
  letter-spacing: 0.13em;
}

.decision-panel h3 {
  margin: 3px 0 0;
  color: var(--ink-80);
  font-size: 16px;
  font-weight: 600;
}

.decision-ratio,
.event-state,
.decision-cash__state {
  padding: 4px 7px;
  border-radius: 99px;
  background: var(--panel-muted);
  color: var(--ink-45);
  font-size: 7px;
  white-space: nowrap;
}

.decision-ratio.is-good,
.event-state.is-open {
  background: var(--sage-soft);
  color: var(--sage-deep);
}

.decision-ratio.is-warn {
  background: var(--amber-soft);
  color: #8a5d18;
}

.decision-ratio.is-bad,
.decision-cash__state.is-risk {
  background: var(--danger-soft);
  color: var(--danger);
}

.price-summary {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: 13px;
}

.price-summary > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 9px;
  border-radius: 9px;
  background: var(--panel-muted);
}

.price-summary span {
  color: var(--ink-40);
  font-size: 7px;
}

.price-summary strong {
  color: var(--ink-65);
  font-size: 15px;
  font-weight: 700;
}

.rent-editor {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: end;
  gap: 7px;
  margin-top: 11px;
}

.rent-editor label {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.rent-editor label > span:first-child {
  color: var(--ink-40);
  font-size: 7px;
}

.rent-input-wrap {
  display: flex;
  height: 35px;
  align-items: center;
  gap: 4px;
  padding: 0 9px;
  border: 1px solid var(--line-strong);
  border-radius: 8px;
  background: #fffdf7;
}

.rent-input-wrap i {
  color: var(--ink-40);
  font-size: 10px;
  font-style: normal;
}

.decision-rent-input {
  width: 100%;
  border: 0;
  background: transparent;
  color: var(--ink-80);
  font-size: 15px;
  font-weight: 700;
  outline: none;
}

.decision-primary,
.decision-secondary {
  display: flex;
  height: 35px;
  align-items: center;
  justify-content: center;
  padding: 0 11px;
  border-radius: 8px;
  font-size: 8px;
  font-weight: 600;
  white-space: nowrap;
}

.decision-primary {
  background: var(--accent);
  color: #fffaf2;
}

.decision-secondary {
  border: 1px solid var(--line-strong);
  color: var(--ink-55);
}

.decision-primary:disabled,
.decision-secondary:disabled,
.decision-icon-btn:disabled,
.applicant-accept:disabled,
.event-choice:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.price-scale {
  display: grid;
  grid-template-columns: auto minmax(90px, 1fr) auto;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}

.price-scale > span {
  color: var(--ink-40);
  font-size: 7px;
  white-space: nowrap;
}

.price-scale__track {
  position: relative;
  height: 6px;
  border-radius: 7px;
  background: var(--panel-muted);
}

.price-scale__track i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, #b7cbb9, var(--sage));
  transition: width 180ms ease;
}

.price-scale__track b {
  position: absolute;
  top: -3px;
  width: 2px;
  height: 12px;
  background: var(--accent);
  transform: translateX(-1px);
}

.applicant-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--line-soft);
}

.applicant-toolbar strong {
  display: block;
  color: var(--ink-65);
  font-size: 9px;
}

.applicant-toolbar small {
  color: var(--ink-40);
  font-size: 7px;
}

.decision-icon-btn {
  display: grid;
  width: 27px;
  height: 27px;
  border: 1px solid var(--line-strong);
  border-radius: 8px;
  color: var(--ink-50);
  place-items: center;
}

.decision-icon-btn:hover {
  color: var(--accent);
}

.applicant-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-top: 10px;
}

.applicant-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px;
  border: 1px solid var(--line-soft);
  border-radius: 11px;
  background: rgba(250, 248, 241, 0.72);
  animation: card-in 220ms ease both;
}

.applicant-card.is-refused {
  border-color: rgba(183, 73, 53, 0.16);
  background: rgba(248, 232, 225, 0.3);
}

.applicant-card.is-accepted {
  border-color: rgba(79, 138, 107, 0.32);
  background: var(--sage-soft);
}

.applicant-card.is-rejected {
  opacity: 0.58;
}

.applicant-card.is-rejected .applicant-accept {
  background: transparent;
  color: var(--ink-40);
}

@keyframes card-in {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.applicant-top {
  display: flex;
  align-items: center;
  gap: 7px;
}

.applicant-avatar {
  display: grid;
  width: 26px;
  height: 26px;
  flex: none;
  border-radius: 50%;
  color: var(--ink-65);
  font-size: 10px;
  font-weight: 650;
  place-items: center;
}

.applicant-name {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 1px;
}

.applicant-name strong {
  color: var(--ink-65);
  font-size: 10px;
}

.applicant-name small {
  overflow: hidden;
  color: var(--ink-40);
  font-size: 7px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.applicant-fit {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
}

.applicant-fit b {
  font-size: 13px;
  line-height: 1;
}

.applicant-fit small {
  color: var(--ink-40);
  font-size: 6px;
}

.applicant-fit.is-good b {
  color: var(--score-good);
}

.applicant-fit.is-warn b {
  color: var(--score-warn);
}

.applicant-fit.is-bad b {
  color: var(--score-bad);
}

.applicant-facts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.applicant-facts span {
  padding: 3px 5px;
  border-radius: 5px;
  background: var(--panel-muted);
  color: var(--ink-50);
  font-size: 7px;
}

.applicant-card p {
  min-height: 24px;
  margin: 0;
  color: var(--ink-50);
  font-size: 7px;
  line-height: 1.45;
}

.applicant-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.applicant-foot strong {
  color: var(--ink-65);
  font-size: 12px;
}

.applicant-accept {
  padding: 5px 8px;
  border-radius: 6px;
  background: var(--sage-deep);
  color: #f6f4ec;
  font-size: 7px;
  font-weight: 600;
}

.applicant-accept:hover:not(:disabled) {
  background: var(--sage);
}

.applicant-card.is-refused .applicant-accept {
  background: transparent;
  color: var(--danger);
}

.event-title {
  display: block;
  margin-top: 12px;
  color: var(--ink-80);
  font-size: 13px;
}

.event-body {
  margin: 5px 0 0;
  color: var(--ink-55);
  font-size: 8px;
  line-height: 1.55;
}

.event-choices {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-top: 11px;
}

.event-choice {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 9px 10px;
  border: 1px solid rgba(183, 73, 53, 0.18);
  border-radius: 9px;
  background: rgba(251, 239, 233, 0.72);
  text-align: left;
}

.event-choice:hover:not(:disabled) {
  border-color: var(--accent);
}

.event-choice.is-alt {
  border-color: rgba(195, 138, 49, 0.22);
  background: rgba(241, 228, 200, 0.42);
}

.event-choice__label {
  color: var(--ink-65);
  font-size: 9px;
  font-weight: 650;
}

.event-choice__numbers {
  color: var(--ink-55);
  font-size: 7px;
}

.event-choice small {
  color: var(--ink-40);
  font-size: 7px;
  line-height: 1.45;
}

.event-resolved {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 12px;
  padding: 9px 10px;
  border-radius: 9px;
  background: var(--sage-soft);
  color: var(--sage-deep);
  font-size: 8px;
}

.event-resolved span {
  display: flex;
  align-items: center;
  gap: 4px;
  font-weight: 600;
}

.event-resolved small {
  color: rgba(52, 84, 68, 0.72);
  font-size: 7px;
}

.cash-ledger {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  margin-top: 12px;
}

.cash-ledger > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 8px;
  border-radius: 8px;
  background: var(--panel-muted);
}

.cash-ledger span {
  color: var(--ink-40);
  font-size: 7px;
}

.cash-ledger strong {
  color: var(--ink-65);
  font-size: 13px;
}

.cash-ledger strong.is-risk,
.decision-head__cash.is-risk strong {
  color: var(--danger);
}

.cash-failure,
.cash-hint {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  margin-top: 9px;
  padding: 7px 8px;
  border-radius: 7px;
  background: var(--danger-soft);
  color: #8c4836;
  font-size: 7px;
  line-height: 1.45;
}

.cash-hint {
  background: var(--amber-soft);
  color: #7c5619;
}

.cash-failure span,
.cash-hint span {
  flex: 1;
}

.recap-list {
  margin-top: 12px;
}

.recap-list h4 {
  margin: 0 0 6px;
  color: var(--ink-55);
  font-size: 8px;
  font-weight: 600;
}

.recap-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px 8px;
  border-left: 2px solid var(--accent);
  border-radius: 0 6px 6px 0;
  background: rgba(251, 239, 233, 0.48);
}

.recap-item strong {
  color: var(--ink-65);
  font-size: 8px;
}

.recap-item span {
  color: var(--ink-50);
  font-size: 7px;
  line-height: 1.45;
}

.recap-item b {
  color: var(--danger);
  font-weight: 650;
}

.recap-item b.is-good {
  color: var(--score-good);
}

.decision-empty {
  display: flex;
  min-height: 48px;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: var(--ink-40);
  font-size: 8px;
  text-align: center;
}

.decision-enter-active,
.decision-leave-active {
  transition: opacity 180ms ease;
}

.decision-enter-from,
.decision-leave-to {
  opacity: 0;
}

@media (max-width: 760px) {
  .decision-backdrop {
    padding: 10px;
  }

  .decision-card {
    max-height: calc(100vh - 20px);
    padding: 16px;
  }

  .decision-head {
    flex-direction: column;
    gap: 8px;
    padding-right: 22px;
  }

  .decision-head__cash {
    min-width: 0;
    align-items: flex-start;
  }

  .decision-body {
    grid-template-columns: minmax(0, 1fr);
  }

  .applicant-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .rent-editor {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .decision-secondary {
    grid-column: 1;
  }

  .decision-primary {
    grid-column: 2;
  }
}
</style>
