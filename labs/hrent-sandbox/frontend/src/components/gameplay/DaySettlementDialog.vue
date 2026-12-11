<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, watch } from 'vue'
import type { DaySettlement } from '@/types'
import { formatCurrency } from '@/modules/gameplay/presenters'
import AppIcon from '../ui/AppIcon.vue'

const props = defineProps<{
  open: boolean
  settlement: DaySettlement | null
  settling?: boolean
}>()
const emit = defineEmits<{ close: [] }>()
let returnFocus: HTMLElement | null = null

function requestClose(): void {
  if (props.settling) return
  emit('close')
}

function restoreFocus(): void {
  const target = returnFocus
  returnFocus = null
  if (!target?.isConnected) return
  nextTick(() => target.focus())
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !props.open || !props.settlement || props.settling) return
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

const gradeCopy = computed(() => {
  const grade = props.settlement?.grade
  if (grade === 'S') return '试营业口碑爆棚，租客愿意继续续约。'
  if (grade === 'A') return '经营节奏稳定，留下了一点可优化空间。'
  if (grade === 'B') return '勉强过关，未处理事项会在下一天继续发酵。'
  if (grade === 'C') return '今天更像在救火，租客关系已经出现明显磨损。'
  if (grade === 'F') return '现金被固定支出吃穿，试营业提前终止。'
  return ''
})
</script>

<template>
  <Teleport to="body">
    <Transition name="settle">
      <div v-if="open && settlement" class="settle-backdrop" @click.self="requestClose">
        <section class="settle-card" role="dialog" aria-modal="true" aria-labelledby="settle-title">
          <button type="button" class="settle-close" aria-label="关闭结算" @click="requestClose">
            <AppIcon name="close" :size="16" />
          </button>

          <header class="settle-head">
            <span class="settle-eyebrow mono">DAY {{ settlement.day }} / {{ settlement.failed ? 'RUNWAY CLOSED' : 'CLOSING' }}</span>
            <h2 id="settle-title">{{ settlement.failed ? '经营失败' : '日终结算' }}</h2>
            <p>{{ gradeCopy }}</p>
          </header>

          <div v-if="settlement.failed" class="settle-failure">
            <AppIcon name="alert" :size="12" />
            <div>
              <strong>{{ settlement.failureReason ?? '试营业现金透支' }}</strong>
              <span>现金已低于 0，试营业提前结束。复盘保留最后一次事件取舍，下一次可以从更保守的定价重开。</span>
            </div>
          </div>

          <div class="settle-finance">
            <div>
              <span>期末现金</span>
              <strong class="mono" :class="{ 'is-risk': (settlement.cashCents ?? 0) < 0 }">
                {{ settlement.cashCents === null ? '—' : formatCurrency(settlement.cashCents) }}
              </strong>
            </div>
            <div>
              <span>今日固定支出</span>
              <strong class="mono">{{ settlement.dailyCostCents === null ? '—' : formatCurrency(settlement.dailyCostCents) }}</strong>
            </div>
            <div>
              <span>加分 / 罚分</span>
              <strong class="mono">{{ settlement.bonuses.length }} / {{ settlement.penalties.length }}</strong>
            </div>
          </div>

          <div class="settle-score">
            <div class="settle-score__grade" :class="`settle-score__grade--${settlement.grade.toLowerCase()}`">
              {{ settlement.grade }}
            </div>
            <div class="settle-score__value">
              <strong class="mono">{{ settlement.score }}</strong>
              <span>/ 100 经营分</span>
            </div>
            <div class="settle-score__next">
              <span class="mono">{{ settlement.completed ? 'TRIAL COMPLETE' : `NEXT / DAY ${settlement.nextDay}` }}</span>
              <strong>{{ settlement.completed ? '三日试营业结束' : `进入第 ${settlement.nextDay} 天` }}</strong>
            </div>
          </div>

          <div class="settle-grid">
            <section class="settle-block">
              <h3>今日任务</h3>
              <ul>
                <li
                  v-for="result in settlement.taskResults"
                  :key="result.taskId"
                  :class="`is-${result.status.toLowerCase()}`"
                >
                  <span class="settle-task__mark">
                    <AppIcon :name="result.status === 'DONE' ? 'check' : 'close'" :size="10" />
                  </span>
                  <span>
                    <strong>{{ result.title }}</strong>
                    <small>{{ result.progress }}</small>
                  </span>
                  <em class="mono">{{ result.status === 'DONE' ? `+${result.reward}` : `-${result.penalty}` }}</em>
                </li>
              </ul>
            </section>

            <section class="settle-block settle-block--ledger">
              <h3>结算摘要</h3>
              <div v-for="bonus in settlement.bonuses" :key="bonus" class="settle-line is-bonus">
                <AppIcon name="spark" :size="10" />
                <span>{{ bonus }}</span>
              </div>
              <div v-for="penalty in settlement.penalties" :key="penalty" class="settle-line is-penalty">
                <AppIcon name="alert" :size="10" />
                <span>{{ penalty }}</span>
              </div>
              <div v-if="!settlement.bonuses.length && !settlement.penalties.length" class="settle-line is-muted">
                <span>只计算任务本身，没有额外加减分。</span>
              </div>
            </section>
          </div>

          <section v-if="settlement.decisionRecap.length" class="settle-recap">
            <h3>如果当初 · 事件取舍复盘</h3>
            <article v-for="item in settlement.decisionRecap" :key="item.eventId" class="settle-recap__item">
              <div class="settle-recap__title">
                <strong>{{ item.title }}</strong>
                <span>已选「{{ item.chosenLabel }}」</span>
              </div>
              <div class="settle-recap__compare">
                <div>
                  <span>已选</span>
                  <b class="mono">{{ formatCurrency(item.chosenCashDeltaCents) }} / 信任 {{ item.chosenTrustDelta }}</b>
                </div>
                <div>
                  <span>改选「{{ item.alternativeLabel }}」</span>
                  <b class="mono">{{ formatCurrency(item.alternativeCashDeltaCents) }} / 信任 {{ item.alternativeTrustDelta }}</b>
                </div>
                <div class="settle-recap__delta">
                  <span>机会差</span>
                  <b class="mono" :class="{ 'is-good': item.cashDifferenceCents >= 0 }">
                    现金 {{ item.cashDifferenceCents >= 0 ? '+' : '' }}{{ formatCurrency(item.cashDifferenceCents) }}
                    · 信任 {{ item.trustDifference >= 0 ? '+' : '' }}{{ item.trustDifference }}
                  </b>
                </div>
              </div>
            </article>
          </section>

          <footer class="settle-foot">
            <span>{{ settlement.failed ? '失败复盘已归档，下一次试营业会从零现金重新开始。' : '未完成任务会带进下一天，并改变租客信任/焦虑。' }}</span>
            <button type="button" class="btn btn--primary" :disabled="settling" @click="emit('close')">
              {{ settlement.failed ? '查看失败复盘' : settlement.completed ? '查看最终经营结果' : '进入下一天' }}
              <AppIcon name="arrowRight" :size="12" />
            </button>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.settle-backdrop {
  position: fixed;
  z-index: 110;
  display: grid;
  padding: 24px;
  background: rgba(24, 33, 28, 0.48);
  inset: 0;
  place-items: center;
  backdrop-filter: blur(5px);
}

.settle-card {
  position: relative;
  width: min(720px, 100%);
  max-height: calc(100vh - 48px);
  padding: 26px;
  overflow-y: auto;
  border: 1px solid rgba(40, 54, 45, 0.14);
  border-radius: 20px;
  background: #fbf7ed;
  box-shadow: 0 28px 80px rgba(19, 28, 22, 0.28);
}

.settle-close {
  position: absolute;
  top: 14px;
  right: 14px;
  display: flex;
  padding: 6px;
  border-radius: 50%;
  color: var(--ink-40);
}

.settle-eyebrow {
  color: var(--accent);
  font-size: 8px;
  letter-spacing: 0.16em;
}

.settle-head h2 {
  margin: 6px 0 5px;
  font-family: var(--font-display);
  font-size: 30px;
  font-weight: 500;
  letter-spacing: -0.04em;
}

.settle-head p {
  margin: 0;
  color: var(--ink-55);
  font-size: 10px;
}

.settle-score {
  display: flex;
  align-items: center;
  gap: 18px;
  margin: 20px 0;
  padding: 15px 17px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.48);
}

.settle-score__grade {
  display: grid;
  width: 62px;
  height: 62px;
  border-radius: 18px;
  background: #e7efe8;
  color: #41644f;
  font-family: var(--font-display);
  font-size: 34px;
  place-items: center;
}

.settle-score__grade--s {
  background: #f0e2b9;
  color: #896318;
}

.settle-score__grade--b {
  background: #f2e7d3;
  color: #8f6b35;
}

.settle-score__grade--c {
  background: #f4ddd5;
  color: #9d4b39;
}

.settle-score__grade--f {
  background: var(--danger);
  color: #fff4ec;
}

.settle-failure {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: -4px 0 16px;
  padding: 10px 12px;
  border: 1px solid rgba(183, 73, 53, 0.24);
  border-radius: 11px;
  background: var(--danger-soft);
  color: #8c4836;
}

.settle-failure div {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.settle-failure strong {
  font-size: 9px;
}

.settle-failure span {
  font-size: 7px;
  line-height: 1.5;
}

.settle-finance {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin: -6px 0 16px;
}

.settle-finance > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid var(--line-soft);
  border-radius: 9px;
  background: rgba(255, 253, 247, 0.52);
}

.settle-finance span {
  color: var(--ink-40);
  font-size: 7px;
}

.settle-finance strong {
  color: var(--ink-65);
  font-size: 14px;
}

.settle-finance strong.is-risk {
  color: var(--danger);
}

.settle-recap {
  margin-top: 12px;
  padding: 13px;
  border: 1px solid rgba(196, 138, 49, 0.2);
  border-radius: 12px;
  background: rgba(241, 228, 200, 0.34);
}

.settle-recap h3 {
  margin: 0 0 8px;
  color: #7c5619;
  font-size: 9px;
  font-weight: 650;
}

.settle-recap__item {
  padding: 8px 0;
  border-top: 1px dashed rgba(124, 86, 25, 0.18);
}

.settle-recap__title {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.settle-recap__title strong {
  color: var(--ink-70);
  font-size: 9px;
}

.settle-recap__title span {
  color: var(--ink-45);
  font-size: 7px;
}

.settle-recap__compare {
  display: grid;
  grid-template-columns: 0.8fr 1fr 1fr;
  gap: 8px;
  margin-top: 6px;
}

.settle-recap__compare > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.settle-recap__compare span {
  color: var(--ink-40);
  font-size: 7px;
}

.settle-recap__compare b {
  color: var(--ink-50);
  font-size: 7px;
  font-weight: 500;
}

.settle-recap__delta b {
  color: var(--danger);
}

.settle-recap__delta b.is-good {
  color: var(--score-good);
}

.settle-score__value {
  display: flex;
  align-items: baseline;
  gap: 5px;
}

.settle-score__value strong {
  font-size: 30px;
  letter-spacing: -0.05em;
}

.settle-score__value span {
  color: var(--ink-45);
  font-size: 8px;
}

.settle-score__next {
  display: flex;
  margin-left: auto;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  text-align: right;
}

.settle-score__next span {
  color: var(--ink-35);
  font-size: 7px;
}

.settle-score__next strong {
  color: var(--ink-70);
  font-size: 10px;
}

.settle-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 0.75fr);
  gap: 12px;
}

.settle-block {
  padding: 13px;
  border: 1px solid var(--line-soft);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.32);
}

.settle-block h3 {
  margin: 0 0 9px;
  color: var(--ink-65);
  font-size: 9px;
  font-weight: 650;
}

.settle-block ul {
  display: flex;
  margin: 0;
  padding: 0;
  flex-direction: column;
  gap: 7px;
  list-style: none;
}

.settle-block li {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 0;
  border-bottom: 1px dashed var(--line-soft);
}

.settle-block li:last-child {
  border-bottom: 0;
}

.settle-task__mark {
  display: grid;
  width: 18px;
  height: 18px;
  flex: none;
  border-radius: 50%;
  background: rgba(79, 120, 92, 0.14);
  color: #4f785c;
  place-items: center;
}

.settle-block li.is-failed .settle-task__mark {
  background: rgba(183, 73, 53, 0.12);
  color: #a54d3a;
}

.settle-block li > span:nth-child(2) {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.settle-block li strong {
  color: var(--ink-70);
  font-size: 9px;
  font-weight: 600;
}

.settle-block li small {
  color: var(--ink-40);
  font-size: 7px;
}

.settle-block li em {
  color: var(--ink-45);
  font-size: 8px;
  font-style: normal;
}

.settle-line {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 6px 0;
  color: var(--ink-60);
  font-size: 8px;
  line-height: 1.45;
}

.settle-line.is-bonus {
  color: #4f785c;
}

.settle-line.is-penalty {
  color: #a54d3a;
}

.settle-line.is-muted {
  color: var(--ink-35);
}

.settle-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid var(--line-soft);
}

.settle-foot span {
  color: var(--ink-40);
  font-size: 8px;
}

.settle-enter-active,
.settle-leave-active {
  transition: opacity 180ms ease;
}

.settle-enter-from,
.settle-leave-to {
  opacity: 0;
}

@media (max-width: 620px) {
  .settle-backdrop {
    padding: 10px;
  }

  .settle-card {
    padding: 18px;
  }

  .settle-grid {
    grid-template-columns: 1fr;
  }

  .settle-finance,
  .settle-recap__compare {
    grid-template-columns: 1fr;
  }

  .settle-score {
    flex-wrap: wrap;
  }

  .settle-score__next {
    width: 100%;
    margin-left: 0;
    align-items: flex-start;
    text-align: left;
  }

  .settle-foot {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
