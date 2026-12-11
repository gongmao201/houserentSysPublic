<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useGameplayStore } from '@/stores/gameplay'
import { useFeedbackStore } from '@/stores/feedback'
import { useTourStore } from '@/stores/tours'
import LedgerCard from './LedgerCard.vue'
import DisputeCasePanel from './DisputeCasePanel.vue'
import RepairActionDialog from './RepairActionDialog.vue'
import {
  dueText,
  formatCurrency,
  formatDateTime,
  formatShortDate,
  RENT_STATUS_LABEL,
} from '@/modules/gameplay/presenters'
import {
  FAULT_TYPE_LABEL,
  nextRepairStatus,
  REPAIR_STATUS_LABEL,
  REPAIR_STATUS_NOTE,
  REPAIR_URGENCY_LABEL,
} from '@/modules/gameplay/stateMachine'
import { slaLabel, slaTone } from '@/modules/gameplay/operations'
import type { EvidenceTrigger, RepairStatus, RepairTicket } from '@/types'
import AppIcon from '../ui/AppIcon.vue'

const emit = defineEmits<{ openRepair: [] }>()
const gameplay = useGameplayStore()
const feedback = useFeedbackStore()
const tourStore = useTourStore()
const selectedRepair = ref<RepairTicket | null>(null)
const repairDialogOpen = computed(() => Boolean(selectedRepair.value))
const confirmingRent = ref(false)
let rentConfirmTimer: number | null = null
const {
  activeTenant,
  repairs,
  openRepairs,
  sending,
  exporting,
  exportReceipt,
  evidence,
  activeEvidence,
  activeEvidenceId,
  evidenceLoading,
  evidenceCreating,
  evidenceExporting,
  evidenceError,
} = storeToRefs(gameplay)

const TRIGGER_LABEL: Record<EvidenceTrigger, string> = {
  MODERATION: '监控截断',
  DISPUTE: '纠纷升级',
  REPAIR_CONFLICT: '报修争议',
  RENT_CONFLICT: '收租冲突',
  MANUAL: '手动留存',
}

const orderedRepairs = computed(() =>
  [...repairs.value].sort((a, b) => {
    const rank: Record<RepairStatus, number> = { PENDING: 0, IN_PROGRESS: 1, RESOLVED: 2 }
    return rank[a.status] - rank[b.status] || b.createdAt.localeCompare(a.createdAt)
  }),
)

const TOUR_STATUS_LABEL = {
  PENDING: '待确认',
  CONFIRMED: '已确认',
  CANCELLED: '已取消',
} as const

const activeTours = computed(() =>
  tourStore.bookings.filter((booking) => booking.status !== 'CANCELLED'),
)

onMounted(() => {
  tourStore.load()
})

async function setTourStatus(id: string, status: 'CONFIRMED' | 'CANCELLED'): Promise<void> {
  const ok = await tourStore.updateStatus(id, status)
  if (ok) {
    feedback.notify({
      tone: status === 'CONFIRMED' ? 'success' : 'info',
      title: status === 'CONFIRMED' ? '看房已确认' : '看房已取消',
      message: status === 'CONFIRMED' ? '租客会在参观页看到确认状态，请按约定时间到楼栋入口。' : '该时段名额已释放。',
    })
  }
}

const rentTone = computed(() => {
  const status = activeTenant.value?.rentStatus
  if (status === 'PAID') return 'sage'
  if (status === 'OVERDUE') return 'danger'
  if (status === 'DUE') return 'amber'
  return 'neutral'
})

const rentNotice = computed(() => {
  const tenant = activeTenant.value
  if (!tenant) return ''
  if (tenant.role === 'prospect') return '意向租客 · 尚未生成租金账单'
  return dueText(tenant)
})

const leaseRange = computed(() => {
  const tenant = activeTenant.value
  if (!tenant?.leaseStart || !tenant.leaseEnd) return '待签约'
  return `${formatShortDate(tenant.leaseStart)} — ${formatShortDate(tenant.leaseEnd)}`
})

const paidSeal = computed(() => {
  const tenant = activeTenant.value
  return tenant?.role === 'tenant' && tenant.rentStatus === 'PAID'
})

function actionLabel(status: RepairStatus): string {
  if (status === 'PENDING') return '受理工单'
  if (status === 'IN_PROGRESS') return '完结工单'
  return '已归档'
}

async function advanceRepair(ticket: RepairTicket): Promise<void> {
  if (!nextRepairStatus(ticket.status)) return
  selectedRepair.value = ticket
}

async function submitRepairAction(payload: {
  status: 'IN_PROGRESS' | 'RESOLVED'
  assignee: string | null
  estimatedCostCents: number | null
  actualCostCents: number | null
  resolutionNote: string | null
}): Promise<void> {
  const ticket = selectedRepair.value
  if (!ticket) return
  const ok = await gameplay.transitionRepair(ticket, payload.status, {
    assignee: payload.assignee,
    estimatedCostCents: payload.estimatedCostCents,
    actualCostCents: payload.actualCostCents,
    resolutionNote: payload.resolutionNote,
  })
  if (ok) {
    selectedRepair.value = null
    feedback.notify({
      tone: 'success',
      title: payload.status === 'IN_PROGRESS' ? '工单已受理' : '工单已完结',
      message:
        payload.status === 'IN_PROGRESS'
          ? `${ticket.title} 已派给 ${payload.assignee || '维修方'}。`
          : `${ticket.title} 已闭环，实际费用 ${payload.actualCostCents ? `¥${(payload.actualCostCents / 100).toFixed(2)}` : '未填'}。`,
    })
  }
}

async function requestConfirmRent(): Promise<void> {
  const tenant = activeTenant.value
  if (!tenant || tenant.role !== 'tenant' || tenant.rentStatus === 'PAID') return
  if (!confirmingRent.value) {
    confirmingRent.value = true
    rentConfirmTimer = window.setTimeout(() => {
      confirmingRent.value = false
      rentConfirmTimer = null
    }, 3800)
    return
  }
  if (rentConfirmTimer !== null) window.clearTimeout(rentConfirmTimer)
  confirmingRent.value = false
  const ok = await gameplay.confirmRent()
  if (ok) {
    feedback.notify({
      tone: 'success',
      title: '收租已入账',
      message: `${tenant.name} · ${tenant.roomLabel} · ${formatCurrency(tenant.monthlyRentCents)}`,
      detail: '账本已追加 PAYMENT，租客关系即时更新。',
    })
  }
}

async function confirmViewing(): Promise<void> {
  const ok = await gameplay.sendLandlordMessage('周六上午 10 点看房已确认，我会提前把楼栋入口和门禁方式发给你。', {
    kind: 'viewing',
  })
  if (ok) {
    feedback.notify({
      tone: 'success',
      title: '看房已确认',
      message: `${activeTenant.value?.name ?? '意向租客'} 已收到时间与门禁信息。`,
    })
  }
}

async function exportRecord(): Promise<void> {
  await gameplay.exportActiveThread()
}

async function upgradeDispute(trigger: 'DISPUTE' | 'REPAIR_CONFLICT' | 'RENT_CONFLICT' | 'MANUAL'): Promise<void> {
  await gameplay.upgradeDispute(trigger, trigger === 'RENT_CONFLICT' ? '收租沟通出现争议，房东手动升级' : '报修沟通出现争议，房东手动升级')
}

async function exportDisputeEvidence(): Promise<void> {
  await gameplay.exportEvidence()
}

function evidenceRiskTone(score: number): string {
  if (score >= 75) return 'danger'
  if (score >= 40) return 'amber'
  return 'sage'
}
</script>

<template>
  <aside class="operations-panel">
    <div v-if="activeTenant" class="operations-scroll">
      <section class="rent-card" :class="`rent-card--${rentTone}`">
        <header>
          <div>
            <span class="rent-card__eyebrow mono">
              {{ activeTenant.role === 'prospect' ? 'EXPECTED RENT' : 'MONTHLY RENT' }}
            </span>
            <div class="rent-card__amount">
              {{ formatCurrency(activeTenant.monthlyRentCents) }}
              <small>/ 月</small>
            </div>
          </div>
          <span class="rent-card__badge" :class="`rent-card__badge--${rentTone}`">
            <i></i>
            {{ RENT_STATUS_LABEL[activeTenant.rentStatus] }}
          </span>
        </header>

        <div class="rent-card__facts">
          <div>
            <span>租赁单元</span>
            <strong>{{ activeTenant.roomLabel }}</strong>
          </div>
          <div>
            <span>租约周期</span>
            <strong>{{ leaseRange }}</strong>
          </div>
        </div>

        <div class="rent-card__notice">
          <span>{{ rentNotice }}</span>
          <span v-if="paidSeal" class="paid-seal">已核销</span>
        </div>

        <template v-if="activeTenant.role === 'tenant'">
          <div v-if="!paidSeal" class="rent-actions">
            <button type="button" class="btn btn--primary rent-actions__main" :disabled="sending" @click="requestConfirmRent">
              <AppIcon name="check" :size="13" />
              {{ confirmingRent ? `确认 ${formatCurrency(activeTenant.monthlyRentCents)} 入账？` : '确认收租' }}
            </button>
            <button
              type="button"
              class="btn rent-actions__remind"
              :disabled="sending || (activeTenant.rentStatus !== 'OVERDUE' && activeTenant.rentStatus !== 'DUE')"
              @click="gameplay.remindRent()"
            >
              发送催租
            </button>
          </div>
          <div v-else class="rent-settled">
            <span><AppIcon name="check" :size="11" /> 本期租金已入账</span>
            <button type="button" class="link-button" @click="gameplay.remindRent()" disabled>账单已关闭</button>
          </div>
        </template>

        <template v-else>
          <div class="viewing-slot">
            <span class="viewing-slot__icon"><AppIcon name="key" :size="14" /></span>
            <div>
              <span>预约看房</span>
              <strong>周六上午 10:00 · {{ activeTenant.roomLabel }}</strong>
            </div>
          </div>
          <button type="button" class="btn btn--primary viewing-confirm" :disabled="sending" @click="confirmViewing">
            <AppIcon name="chat" :size="12" />
            发送看房确认
          </button>
        </template>

        <p class="rent-card__foot">
          收租动作会写入当前会话，并由后端事务同步账单状态。
        </p>
      </section>

      <LedgerCard />

      <section class="ops-section tour-bookings">
        <header class="ops-heading">
          <div>
            <span class="ops-heading__eyebrow mono">VISITORS</span>
            <h3>看房预约 <em v-if="activeTours.length">{{ activeTours.length }}</em></h3>
          </div>
          <span class="tour-source mono">{{ tourStore.loading ? '同步中' : '参观页提交' }}</span>
        </header>

        <div v-if="activeTours.length" class="tour-booking-list">
          <article v-for="booking in activeTours" :key="booking.id" class="tour-booking-card">
            <div class="tour-booking-card__top">
              <span class="tour-booking-slot mono">{{ booking.slot }}</span>
              <span class="tour-booking-status" :class="`is-${booking.status.toLowerCase()}`">
                {{ TOUR_STATUS_LABEL[booking.status] }}
              </span>
            </div>
            <h4>{{ booking.name }} · {{ booking.layoutName }}</h4>
            <p v-if="booking.note">{{ booking.note }}</p>
            <div class="tour-booking-card__meta mono">
              <span>{{ formatDateTime(booking.createdAt) }}</span>
              <span>{{ booking.id.slice(-6) }}</span>
            </div>
            <div v-if="booking.status === 'PENDING'" class="tour-booking-card__actions">
              <button type="button" :disabled="tourStore.saving" @click="setTourStatus(booking.id, 'CONFIRMED')">
                确认看房
              </button>
              <button
                type="button"
                class="is-ghost"
                :disabled="tourStore.saving"
                @click="setTourStatus(booking.id, 'CANCELLED')"
              >
                释放时段
              </button>
            </div>
          </article>
        </div>

        <div v-else class="repair-empty">
          <span><AppIcon name="clock" :size="17" /></span>
          <p>{{ tourStore.error || '暂无租客预约，分享 3D 参观链接后会自动进来' }}</p>
        </div>
      </section>

      <section class="ops-section repairs-section">
        <header class="ops-heading">
          <div>
            <span class="ops-heading__eyebrow mono">MAINTENANCE</span>
            <h3>报修工单 <em v-if="openRepairs.length">{{ openRepairs.length }}</em></h3>
          </div>
          <button
            type="button"
            class="add-repair"
            :disabled="activeTenant.role === 'prospect'"
            @click="emit('openRepair')"
          >
            <AppIcon name="plus" :size="11" />
            新建
          </button>
        </header>

        <div v-if="orderedRepairs.length" class="repair-list">
          <article
            v-for="ticket in orderedRepairs"
            :key="ticket.id"
            class="repair-card"
            :class="[`repair-card--${ticket.status.toLowerCase()}`, `repair-card--${ticket.urgency.toLowerCase()}`]"
          >
            <div class="repair-card__top">
              <span class="repair-status" :class="`repair-status--${ticket.status.toLowerCase()}`">
                <i></i>
                {{ REPAIR_STATUS_LABEL[ticket.status] }}
              </span>
              <span v-if="ticket.urgency === 'HIGH'" class="urgency-badge">
                {{ REPAIR_URGENCY_LABEL[ticket.urgency] }}优先级
              </span>
              <span v-else class="repair-card__type">{{ FAULT_TYPE_LABEL[ticket.faultType] }}</span>
            </div>

            <h4>{{ ticket.title }}</h4>
            <p class="repair-card__description">{{ ticket.description }}</p>

            <div class="repair-steps" :class="`repair-steps--${ticket.status.toLowerCase()}`">
              <span class="is-done"><i></i>待受理</span>
              <b></b>
              <span :class="{ 'is-done': ticket.status === 'IN_PROGRESS' || ticket.status === 'RESOLVED' }"><i></i>处理中</span>
              <b></b>
              <span :class="{ 'is-done': ticket.status === 'RESOLVED' }"><i></i>已完结</span>
            </div>

            <div class="repair-card__meta">
              <span>{{ activeTenant.roomLabel }} · {{ REPAIR_STATUS_NOTE[ticket.status] }}</span>
              <span class="mono">{{ formatDateTime(ticket.createdAt) }}</span>
            </div>

            <div class="repair-sla-row" :class="`is-${slaTone(ticket)}`">
              <span><AppIcon name="clock" :size="9" /> {{ slaLabel(ticket) }}</span>
              <span v-if="ticket.assignee" class="mono">{{ ticket.assignee }}</span>
              <span v-else class="mono">{{ new Date(ticket.slaDueAt).toLocaleDateString('zh-CN') }}</span>
            </div>
            <div v-if="ticket.estimatedCostCents || ticket.actualCostCents" class="repair-cost mono">
              预估 ¥{{ ((ticket.estimatedCostCents ?? 0) / 100).toFixed(2) }}
              <template v-if="ticket.actualCostCents !== null"> · 实际 ¥{{ (ticket.actualCostCents / 100).toFixed(2) }}</template>
            </div>

            <button
              v-if="ticket.status !== 'RESOLVED'"
              type="button"
              class="repair-action"
              :disabled="sending"
              @click="advanceRepair(ticket)"
            >
              {{ actionLabel(ticket.status) }}
              <AppIcon name="arrowRight" :size="11" />
            </button>
            <div v-else class="repair-resolved">
              <AppIcon name="check" :size="11" />
              已复核关闭{{ ticket.resolvedAt ? ` · ${formatDateTime(ticket.resolvedAt)}` : '' }}
            </div>
          </article>
        </div>

        <div v-else class="repair-empty">
          <span><AppIcon name="wrench" :size="17" /></span>
          <p>该租客暂无报修记录</p>
          <button v-if="activeTenant.role !== 'prospect'" type="button" @click="emit('openRepair')">登记第一张工单</button>
        </div>
      </section>

      <section class="dispute-evidence">
        <header class="ops-heading">
          <div>
            <span class="ops-heading__eyebrow mono">PURE EVIDENCE</span>
            <h3>纠纷证据 <em v-if="evidence.length">{{ evidence.length }}</em></h3>
          </div>
          <button type="button" class="add-repair" :disabled="evidenceLoading || evidenceCreating || !activeTenant" @click="upgradeDispute('DISPUTE')">
            <AppIcon name="plus" :size="11" />
            {{ evidenceCreating ? '生成中' : '升级' }}
          </button>
        </header>

        <div class="evidence-actions">
          <button type="button" :disabled="evidenceLoading || evidenceCreating" @click="upgradeDispute('REPAIR_CONFLICT')">报修争议</button>
          <button type="button" :disabled="evidenceLoading || evidenceCreating" @click="upgradeDispute('RENT_CONFLICT')">收租冲突</button>
        </div>

        <p v-if="evidenceError" class="evidence-error">{{ evidenceError }}</p>

        <div v-if="evidence.length" class="evidence-list">
          <button
            v-for="item in evidence.slice(0, 4)"
            :key="item.id"
            type="button"
            class="evidence-item"
            :class="{ 'is-active': item.id === activeEvidenceId }"
            @click="gameplay.selectEvidence(item.id)"
          >
            <span class="evidence-item__head">
              <strong class="mono">{{ item.id }}</strong>
              <span class="evidence-item__risk" :class="`evidence-item__risk--${evidenceRiskTone(item.riskScore)}`">
                {{ item.action }}
              </span>
            </span>
            <span class="evidence-item__meta">
              {{ TRIGGER_LABEL[item.trigger] }} · {{ item.ruleHits[0]?.label ?? '无规则命中' }}
            </span>
            <span class="evidence-item__meta mono">{{ formatDateTime(item.createdAt) }}</span>
          </button>
        </div>

        <div v-else class="evidence-empty">
          <span><AppIcon name="evidence" :size="15" /></span>
          <p>{{ evidenceLoading ? '正在读取证据链…' : '监控截断或升级纠纷后自动生成' }}</p>
        </div>

        <div v-if="activeEvidence" class="evidence-detail">
          <div class="evidence-detail__row">
            <span>截断动作</span>
            <strong>{{ activeEvidence.action }} · {{ Math.round(activeEvidence.riskScore) }} 分</strong>
          </div>
          <div class="evidence-detail__row">
            <span>上下文</span>
            <strong>{{ activeEvidence.contextBeforeCount ?? activeEvidence.contextBefore.length }} 前 / {{ activeEvidence.contextAfterCount ?? activeEvidence.contextAfter.length }} 后</strong>
          </div>
          <div class="evidence-detail__hash mono" :title="activeEvidence.headHash">
            HEAD / {{ activeEvidence.headHash.slice(0, 18) }}…
          </div>
          <button
            type="button"
            class="evidence-export"
            :disabled="evidenceExporting"
            @click="exportDisputeEvidence"
          >
            <span v-if="evidenceExporting" class="mini-spinner"></span>
            <AppIcon v-else name="download" :size="12" />
            {{ evidenceExporting ? '导出中…' : '导出证据 JSON' }}
          </button>
        </div>
      </section>

      <DisputeCasePanel />

      <section class="evidence-card">
        <div class="evidence-card__head">
          <span class="evidence-card__icon"><AppIcon name="shield" :size="16" /></span>
          <div>
            <span class="mono">RECORD EXPORT</span>
            <h3>会话证据包</h3>
          </div>
          <span class="evidence-card__format mono">JSON</span>
        </div>
        <p>消息、工单状态、操作时间与 SHA-256 校验摘要将打包为附件下载。</p>
        <button type="button" class="evidence-export" :disabled="exporting || !activeTenant" @click="exportRecord">
          <span v-if="exporting" class="mini-spinner"></span>
          <AppIcon v-else name="download" :size="13" />
          {{ exporting ? '正在生成证据包…' : '导出完整 JSON' }}
        </button>

        <div v-if="exportReceipt" class="export-receipt">
          <div class="export-receipt__top">
            <span class="export-receipt__status"><i></i> 最近导出</span>
            <span class="mono">{{ exportReceipt.source === 'server' ? 'SERVER' : 'LOCAL' }}</span>
          </div>
          <strong :title="exportReceipt.filename">{{ exportReceipt.filename }}</strong>
          <div class="export-receipt__digest mono" :title="exportReceipt.digest">
            SHA-256 / {{ exportReceipt.digest ? `${exportReceipt.digest.slice(0, 24)}…` : '未返回摘要' }}
          </div>
          <p v-if="exportReceipt.incomplete" class="export-receipt__warning">
            本地快照：不包含服务端完整证据链与封存上下文，不能等同于服务端证据包。
          </p>
        </div>

        <div class="evidence-card__foot">
          <span><AppIcon name="clock" :size="9" /> 操作时间随记录固化</span>
          <span class="mono">APPEND-ONLY</span>
        </div>
      </section>

      <div class="ops-note">
        <AppIcon name="spark" :size="12" />
        <p>演示数据仅用于交互验证。状态变更通过后端事务与消息记录同步，刷新页面不会丢失。</p>
      </div>
    </div>

    <div v-else class="ops-absent">
      <span><AppIcon name="wrench" :size="20" /></span>
      <p>选中租客后，可在此处理收租与报修。</p>
    </div>

    <RepairActionDialog
      :open="repairDialogOpen"
      :ticket="selectedRepair"
      :saving="sending"
      @close="selectedRepair = null"
      @submit="submitRepairAction"
    />
  </aside>
</template>

<style scoped>
.operations-panel {
  position: relative;
  min-height: 0;
  border-left: 1px solid var(--line-soft);
  background: #f6f3ea;
}

.operations-scroll {
  height: 100%;
  padding: 13px;
  overflow-y: auto;
}

.rent-card {
  position: relative;
  padding: 14px;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 13px;
  background:
    radial-gradient(circle at 100% 0%, rgba(228, 98, 63, 0.08), transparent 42%),
    var(--panel-strong);
  box-shadow: 0 8px 25px rgba(43, 54, 46, 0.045);
}

.rent-card::after {
  position: absolute;
  top: -23px;
  right: -18px;
  width: 88px;
  height: 88px;
  border: 1px solid rgba(48, 63, 53, 0.05);
  border-radius: 50%;
  content: "";
}

.rent-card--sage {
  background:
    radial-gradient(circle at 100% 0%, rgba(93, 123, 104, 0.1), transparent 45%),
    var(--panel-strong);
}

.rent-card--danger {
  border-color: rgba(183, 73, 53, 0.16);
  background:
    radial-gradient(circle at 100% 0%, rgba(183, 73, 53, 0.09), transparent 45%),
    var(--panel-strong);
}

.rent-card > header {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.rent-card__eyebrow {
  color: var(--ink-35);
  font-size: 6px;
  font-weight: 500;
  letter-spacing: 0.1em;
}

.rent-card__amount {
  margin-top: 4px;
  color: var(--ink);
  font-family: var(--font-serif);
  font-size: 27px;
  font-weight: 500;
  letter-spacing: -0.045em;
  line-height: 1;
}

.rent-card__amount small {
  margin-left: 2px;
  color: var(--ink-35);
  font-family: var(--font-sans);
  font-size: 7px;
  font-weight: 500;
  letter-spacing: 0;
}

.rent-card__badge {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  border-radius: 999px;
  font-size: 6.3px;
  font-weight: 600;
}

.rent-card__badge i {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: currentColor;
}

.rent-card__badge--sage {
  background: var(--sage-soft);
  color: var(--sage-deep);
}

.rent-card__badge--danger {
  background: var(--danger-soft);
  color: var(--danger);
}

.rent-card__badge--amber {
  background: var(--amber-soft);
  color: #8a611c;
}

.rent-card__badge--neutral {
  background: var(--panel-muted);
  color: var(--ink-40);
}

.rent-card__facts {
  display: grid;
  grid-template-columns: 1fr 1.25fr;
  gap: 7px;
  margin-top: 13px;
  padding-top: 11px;
  border-top: 1px solid var(--line-soft);
}

.rent-card__facts div {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.rent-card__facts span {
  color: var(--ink-35);
  font-size: 6.2px;
}

.rent-card__facts strong {
  overflow: hidden;
  color: var(--ink-65);
  font-size: 8px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rent-card__notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-top: 9px;
  padding: 6px 7px;
  border-radius: 5px;
  background: var(--panel-muted);
  color: var(--ink-45, #7f8981);
  font-size: 6.8px;
}

.rent-card--danger .rent-card__notice {
  background: #fbefea;
  color: var(--danger);
}

.paid-seal {
  flex: none;
  padding: 1px 4px;
  border: 1px solid rgba(93, 123, 104, 0.26);
  border-radius: 3px;
  color: var(--sage-deep);
  font-size: 5.8px;
  font-weight: 600;
}

.rent-actions {
  display: flex;
  gap: 5px;
  margin-top: 10px;
}

.rent-actions .btn {
  min-height: 31px;
  font-size: 8.5px;
}

.rent-actions__main {
  flex: 1.2;
}

.rent-actions__remind {
  flex: 1;
  color: var(--ink-55);
}

.rent-settled {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-top: 10px;
  padding: 7px;
  border: 1px dashed rgba(93, 123, 104, 0.28);
  border-radius: 6px;
  background: #f3f7f1;
}

.rent-settled span {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--sage-deep);
  font-size: 7px;
  font-weight: 500;
}

.link-button {
  color: var(--ink-30);
  font-size: 6.2px;
}

.viewing-slot {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 11px;
  padding: 8px;
  border: 1px solid var(--line-soft);
  border-radius: 7px;
  background: var(--panel-strong);
}

.viewing-slot__icon {
  display: flex;
  width: 27px;
  height: 27px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--blue-soft);
  color: #426f77;
}

.viewing-slot > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.viewing-slot span:not(.viewing-slot__icon) {
  color: var(--ink-35);
  font-size: 6.3px;
}

.viewing-slot strong {
  color: var(--ink-65);
  font-size: 8px;
  font-weight: 500;
}

.viewing-confirm {
  width: 100%;
  min-height: 31px;
  margin-top: 7px;
  font-size: 8.5px;
}

.rent-card__foot {
  margin: 9px 0 0;
  color: var(--ink-30);
  font-size: 6px;
  line-height: 1.5;
}

.ops-section {
  margin-top: 17px;
}

.ops-heading {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  padding: 0 1px 8px;
}

.ops-heading__eyebrow {
  color: var(--ink-35);
  font-size: 5.8px;
  letter-spacing: 0.09em;
}

.ops-heading h3 {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 3px 0 0;
  color: var(--ink-65);
  font-size: 11px;
  font-weight: 600;
}

.ops-heading h3 em {
  display: inline-flex;
  min-width: 15px;
  height: 15px;
  align-items: center;
  justify-content: center;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent-deep);
  font-family: var(--font-mono);
  font-size: 6.5px;
  font-style: normal;
}

.add-repair {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 5px;
  color: var(--ink-40);
  font-size: 6.4px;
}

.add-repair:hover {
  color: var(--accent-deep);
}

.add-repair:disabled {
  opacity: 0.35;
}

.tour-source {
  color: var(--ink-35);
  font-size: 7px;
}

.tour-booking-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.tour-booking-card {
  padding: 9px 10px;
  border: 1px solid rgba(231, 97, 63, 0.16);
  border-radius: 10px;
  background: rgba(231, 97, 63, 0.05);
}

.tour-booking-card__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.tour-booking-slot {
  color: var(--accent-deep);
  font-size: 8px;
  font-weight: 600;
}

.tour-booking-status {
  padding: 2px 6px;
  border-radius: 999px;
  background: rgba(201, 130, 42, 0.12);
  color: #8a5a1f;
  font-size: 7px;
  font-weight: 600;
}

.tour-booking-status.is-confirmed {
  background: rgba(63, 122, 85, 0.12);
  color: #2f6447;
}

.tour-booking-card h4 {
  margin: 5px 0 2px;
  font-size: 10px;
}

.tour-booking-card p {
  margin: 0 0 4px;
  color: var(--ink-50);
  font-size: 8px;
  line-height: 1.4;
}

.tour-booking-card__meta {
  display: flex;
  justify-content: space-between;
  color: var(--ink-35);
  font-size: 7px;
}

.tour-booking-card__actions {
  display: flex;
  gap: 5px;
  margin-top: 7px;
}

.tour-booking-card__actions button {
  flex: 1;
  height: 24px;
  border: 1px solid rgba(231, 97, 63, 0.35);
  border-radius: 6px;
  background: rgba(231, 97, 63, 0.12);
  color: var(--accent-deep);
  font-size: 8px;
  font-weight: 600;
}

.tour-booking-card__actions button.is-ghost {
  border-color: var(--line-soft);
  background: transparent;
  color: var(--ink-50);
  font-weight: 400;
}

.repair-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.repair-card {
  padding: 10px;
  border: 1px solid var(--line-soft);
  border-radius: 10px;
  background: var(--panel-strong);
  box-shadow: 0 3px 12px rgba(43, 54, 46, 0.025);
}

.repair-card--high {
  border-color: rgba(183, 73, 53, 0.16);
}

.repair-card__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.repair-status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 5px;
  border-radius: 3px;
  font-size: 6.2px;
  font-weight: 600;
}

.repair-status i {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: currentColor;
}

.repair-status--pending {
  background: var(--amber-soft);
  color: #87601e;
}

.repair-status--in_progress {
  background: var(--blue-soft);
  color: #3f6b73;
}

.repair-status--resolved {
  background: var(--sage-soft);
  color: var(--sage-deep);
}

.urgency-badge {
  color: var(--danger);
  font-size: 5.8px;
  font-weight: 600;
}

.repair-card__type {
  color: var(--ink-30);
  font-size: 5.8px;
}

.repair-card h4 {
  margin: 7px 0 0;
  color: var(--ink-80);
  font-size: 9px;
  font-weight: 600;
}

.repair-card__description {
  display: -webkit-box;
  margin: 4px 0 0;
  overflow: hidden;
  color: var(--ink-50);
  font-size: 7.2px;
  line-height: 1.55;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.repair-steps {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 8px;
}

.repair-steps span {
  display: flex;
  align-items: center;
  gap: 2px;
  color: var(--ink-25);
  font-size: 5.5px;
  white-space: nowrap;
}

.repair-steps span i {
  width: 4px;
  height: 4px;
  border: 1px solid currentColor;
  border-radius: 50%;
}

.repair-steps span.is-done {
  color: var(--sage);
}

.repair-steps--pending span:first-child {
  color: var(--amber);
}

.repair-steps--in_progress span:nth-of-type(2) {
  color: var(--blue);
}

.repair-steps b {
  flex: 1;
  height: 1px;
  background: var(--line-soft);
}

.repair-card__meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  margin-top: 7px;
  padding-top: 6px;
  border-top: 1px solid var(--line-soft);
  color: var(--ink-30);
  font-size: 5.8px;
}

.repair-sla-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  margin-top: 5px;
  padding: 4px 5px;
  border-radius: 5px;
  background: rgba(40, 54, 45, 0.04);
  color: var(--ink-40);
  font-size: 5.8px;
}

.repair-sla-row > span:first-child {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.repair-sla-row.is-amber {
  background: rgba(170, 125, 44, 0.09);
  color: #95671f;
}

.repair-sla-row.is-danger {
  background: rgba(183, 73, 53, 0.09);
  color: #a54d3a;
}

.repair-sla-row.is-sage {
  background: rgba(79, 120, 92, 0.09);
  color: #4f785c;
}

.repair-cost {
  margin-top: 4px;
  color: var(--ink-30);
  font-size: 5.8px;
}

.repair-action {
  display: flex;
  width: 100%;
  min-height: 25px;
  align-items: center;
  justify-content: center;
  gap: 5px;
  margin-top: 7px;
  border: 1px solid var(--line);
  border-radius: 5px;
  color: var(--ink-55);
  font-size: 6.8px;
  font-weight: 600;
  transition:
    border-color 150ms ease,
    background-color 150ms ease,
    color 150ms ease;
}

.repair-action:hover {
  border-color: var(--ink-35);
  background: var(--panel-muted);
  color: var(--ink);
}

.repair-action:disabled {
  opacity: 0.45;
}

.repair-resolved {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 7px;
  padding-top: 6px;
  border-top: 1px dashed var(--line-soft);
  color: var(--sage);
  font-size: 5.8px;
}

.repair-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 18px 12px;
  border: 1px dashed var(--line);
  border-radius: 9px;
  color: var(--ink-35);
  text-align: center;
}

.repair-empty > span {
  display: flex;
  width: 34px;
  height: 34px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--panel-muted);
}

.repair-empty p {
  margin: 7px 0 0;
  font-size: 7.5px;
}

.repair-empty button {
  margin-top: 5px;
  color: var(--accent-deep);
  font-size: 6.5px;
}

.dispute-evidence {
  margin-top: 17px;
  padding: 11px;
  border: 1px solid rgba(183, 73, 53, 0.13);
  border-radius: 10px;
  background:
    radial-gradient(circle at 100% 0%, rgba(183, 73, 53, 0.06), transparent 42%),
    var(--panel-strong);
}

.evidence-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  margin-bottom: 7px;
}

.evidence-actions button {
  min-height: 24px;
  border: 1px dashed var(--line);
  border-radius: 5px;
  color: var(--ink-45, #7f8981);
  font-size: 6.2px;
}

.evidence-actions button:hover {
  border-color: rgba(183, 73, 53, 0.28);
  color: var(--danger);
}

.evidence-actions button:disabled {
  opacity: 0.4;
}

.evidence-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.evidence-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 7px;
  border: 1px solid var(--line-soft);
  border-radius: 6px;
  background: rgba(255, 253, 247, 0.74);
  text-align: left;
}

.evidence-item:hover {
  border-color: var(--line-strong);
}

.evidence-item.is-active {
  border-color: rgba(183, 73, 53, 0.26);
  background: #fdf4ee;
}

.evidence-item__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
}

.evidence-item__head strong {
  overflow: hidden;
  color: var(--ink-65);
  font-size: 5.8px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.evidence-item__risk {
  flex: none;
  padding: 1px 4px;
  border-radius: 3px;
  font-family: var(--font-mono);
  font-size: 5.2px;
  font-weight: 600;
}

.evidence-item__risk--danger {
  background: var(--danger-soft);
  color: var(--danger);
}

.evidence-item__risk--amber {
  background: var(--amber-soft);
  color: #8a611c;
}

.evidence-item__risk--sage {
  background: var(--sage-soft);
  color: var(--sage-deep);
}

.evidence-item__meta {
  overflow: hidden;
  color: var(--ink-35);
  font-size: 5.6px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.evidence-empty {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px;
  border: 1px dashed var(--line-soft);
  border-radius: 6px;
  color: var(--ink-35);
}

.evidence-empty > span {
  display: flex;
  color: var(--ink-30);
}

.evidence-empty p {
  margin: 0;
  font-size: 6.2px;
  line-height: 1.45;
}

.evidence-detail {
  margin-top: 7px;
  padding-top: 7px;
  border-top: 1px dashed var(--line-soft);
}

.evidence-detail__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  margin-bottom: 3px;
  color: var(--ink-35);
  font-size: 5.8px;
}

.evidence-detail__row strong {
  color: var(--ink-60);
  font-size: 5.8px;
  font-weight: 500;
}

.evidence-detail__hash {
  overflow: hidden;
  margin: 4px 0;
  padding: 4px 5px;
  border-radius: 4px;
  background: var(--panel-muted);
  color: var(--ink-35);
  font-size: 5.2px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.evidence-error {
  margin: 0 0 6px;
  color: var(--danger);
  font-size: 6px;
  line-height: 1.4;
}

.evidence-card {
  margin-top: 17px;
  padding: 11px;
  border: 1px solid var(--line-soft);
  border-radius: 10px;
  background:
    radial-gradient(circle at 90% 0%, rgba(79, 125, 135, 0.08), transparent 45%),
    var(--panel-strong);
}

.evidence-card__head {
  display: flex;
  align-items: center;
  gap: 7px;
}

.evidence-card__icon {
  display: flex;
  width: 28px;
  height: 28px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  background: var(--blue-soft);
  color: #3f6e76;
}

.evidence-card__head > div {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.evidence-card__head span:not(.evidence-card__icon, .evidence-card__format) {
  color: var(--ink-35);
  font-size: 5.6px;
  letter-spacing: 0.07em;
}

.evidence-card__head h3 {
  margin: 0;
  color: var(--ink-65);
  font-size: 9px;
  font-weight: 600;
}

.evidence-card__format {
  margin-left: auto;
  padding: 2px 4px;
  border: 1px solid var(--line-soft);
  border-radius: 3px;
  color: var(--ink-35);
  font-size: 5.5px;
}

.evidence-card > p {
  margin: 8px 0;
  color: var(--ink-45, #7f8981);
  font-size: 6.8px;
  line-height: 1.55;
}

.evidence-export {
  display: flex;
  width: 100%;
  min-height: 29px;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--panel-strong);
  color: var(--ink-65);
  font-size: 7.2px;
  font-weight: 500;
  transition:
    border-color 150ms ease,
    color 150ms ease;
}

.evidence-export:hover {
  border-color: var(--ink-35);
  color: var(--ink);
}

.evidence-export:disabled {
  opacity: 0.45;
}

.mini-spinner {
  width: 10px;
  height: 10px;
  border: 1.2px solid rgba(50, 65, 55, 0.2);
  border-top-color: currentColor;
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.export-receipt {
  margin-top: 8px;
  padding: 7px;
  border: 1px solid rgba(93, 123, 104, 0.2);
  border-radius: 5px;
  background: #f4f8f2;
}

.export-receipt__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--ink-30);
  font-size: 5.5px;
}

.export-receipt__status {
  display: flex;
  align-items: center;
  gap: 3px;
  color: var(--sage-deep);
  font-weight: 600;
}

.export-receipt__status i {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: var(--sage);
}

.export-receipt strong {
  display: block;
  margin-top: 3px;
  overflow: hidden;
  color: var(--ink-65);
  font-family: var(--font-mono);
  font-size: 6.3px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.export-receipt__digest {
  margin-top: 3px;
  overflow: hidden;
  color: var(--ink-35);
  font-size: 5.4px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.evidence-card__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 7px;
  padding-top: 6px;
  border-top: 1px solid var(--line-soft);
  color: var(--ink-30);
  font-size: 5.5px;
}

.evidence-card__foot span:first-child {
  display: flex;
  align-items: center;
  gap: 3px;
}

.ops-note {
  display: flex;
  gap: 6px;
  margin-top: 11px;
  padding: 8px;
  color: var(--ink-30);
}

.ops-note :deep(svg) {
  flex: none;
  margin-top: 1px;
}

.ops-note p {
  margin: 0;
  font-size: 6px;
  line-height: 1.55;
}

.ops-absent {
  display: flex;
  height: 100%;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
  color: var(--ink-35);
  text-align: center;
}

.ops-absent > span {
  display: flex;
  width: 38px;
  height: 38px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--panel-muted);
}

.ops-absent p {
  margin: 0;
  font-size: 8px;
}
</style>
