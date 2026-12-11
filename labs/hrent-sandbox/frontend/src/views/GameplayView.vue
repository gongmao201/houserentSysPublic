<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useGameplayStore } from '@/stores/gameplay'
import PageHeader from '@/components/ui/PageHeader.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import TenantList from '@/components/gameplay/TenantList.vue'
import ConversationPanel from '@/components/gameplay/ConversationPanel.vue'
import OperationsPanel from '@/components/gameplay/OperationsPanel.vue'
import OperationsStrip from '@/components/gameplay/OperationsStrip.vue'
import DecisionBar from '@/components/gameplay/DecisionBar.vue'
import RepairDialog from '@/components/gameplay/RepairDialog.vue'

const gameplay = useGameplayStore()
const { tenants, activeTenant, backendOnline, error, initialized } = storeToRefs(gameplay)
const repairDialogOpen = ref(false)

const overdueCount = computed(
  () => tenants.value.filter((tenant) => tenant.rentStatus === 'OVERDUE').length,
)
const tenantCount = computed(() => tenants.value.filter((tenant) => tenant.role === 'tenant').length)
const openRepairCount = computed(
  () => tenants.value.reduce((sum, tenant) => sum + tenant.openRepairCount, 0),
)

function openRepairDialog(): void {
  if (!activeTenant.value || activeTenant.value.role === 'prospect') return
  repairDialogOpen.value = true
}

onMounted(async () => {
  if (!initialized.value) await gameplay.initialize()
})
</script>

<template>
  <section class="gameplay-view">
    <PageHeader
      index="03"
      eyebrow="Tenant Relations"
      title="租客关系"
      subtitle="把对话、租金账单与报修工单放进同一条可追溯时间线。所有状态变更都通过追加消息完成，并支持导出带校验摘要的证据包。"
    >
      <template #actions>
        <div class="ops-summary">
          <span>
            <strong class="mono">{{ tenantCount }}</strong>
            在租
          </span>
          <i></i>
          <span :class="{ 'is-danger': overdueCount }">
            <strong class="mono">{{ overdueCount }}</strong>
            逾期
          </span>
          <i></i>
          <span :class="{ 'is-amber': openRepairCount }">
            <strong class="mono">{{ openRepairCount }}</strong>
            待修
          </span>
        </div>
        <div class="connection-chip" :class="{ 'is-offline': !backendOnline }">
          <span></span>
          {{ backendOnline ? '业务服务在线' : '业务服务离线' }}
        </div>
      </template>
    </PageHeader>

    <Transition name="alert">
      <div v-if="error" class="error-strip">
        <span class="error-strip__icon"><AppIcon name="alert" :size="13" /></span>
        <span>{{ error }}</span>
        <button type="button" aria-label="关闭错误提示" @click="gameplay.clearError()">
          <AppIcon name="close" :size="11" />
        </button>
      </div>
    </Transition>

    <OperationsStrip />
    <DecisionBar />

    <div class="gameplay-shell">
      <TenantList />
      <ConversationPanel @open-repair="openRepairDialog" />
      <OperationsPanel @open-repair="openRepairDialog" />
    </div>

    <RepairDialog :open="repairDialogOpen" @close="repairDialogOpen = false" />
  </section>
</template>

<style scoped>
.gameplay-view {
  display: flex;
  height: 100%;
  min-height: 0;
  flex-direction: column;
  gap: 15px;
  padding: 21px 25px 18px;
  overflow: hidden;
}

.ops-summary {
  display: flex;
  min-height: 31px;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: rgba(250, 248, 241, 0.72);
  color: var(--ink-45, #7f8981);
  font-size: 7px;
}

.ops-summary > span {
  display: flex;
  align-items: center;
  gap: 3px;
  white-space: nowrap;
}

.ops-summary strong {
  color: var(--ink-65);
  font-size: 8px;
  font-weight: 600;
}

.ops-summary .is-danger strong {
  color: var(--danger);
}

.ops-summary .is-amber strong {
  color: #9b6c20;
}

.ops-summary i {
  width: 1px;
  height: 9px;
  background: var(--line);
}

.connection-chip {
  display: inline-flex;
  min-height: 31px;
  align-items: center;
  gap: 6px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: rgba(250, 248, 241, 0.72);
  color: var(--ink-50);
  font-size: 7px;
}

.connection-chip > span {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--sage);
  box-shadow: 0 0 0 3px rgba(93, 123, 104, 0.1);
}

.connection-chip.is-offline {
  color: var(--danger);
}

.connection-chip.is-offline > span {
  background: var(--danger);
  box-shadow: 0 0 0 3px rgba(183, 73, 53, 0.1);
}

.error-strip {
  display: flex;
  min-height: 32px;
  flex: none;
  align-items: center;
  gap: 7px;
  padding: 6px 9px;
  border: 1px solid rgba(183, 73, 53, 0.15);
  border-radius: 8px;
  background: #fbf0ea;
  color: #8c4836;
  font-size: 8px;
  line-height: 1.45;
}

.error-strip__icon {
  display: flex;
  flex: none;
}

.error-strip > span:nth-child(2) {
  flex: 1;
}

.error-strip button {
  display: flex;
  padding: 3px;
  color: rgba(140, 72, 54, 0.5);
}

.error-strip button:hover {
  color: #8c4836;
}

.alert-enter-active,
.alert-leave-active {
  transition:
    opacity 180ms ease,
    transform 180ms ease;
}

.alert-enter-from,
.alert-leave-to {
  opacity: 0;
  transform: translateY(-3px);
}

.gameplay-shell {
  display: grid;
  min-height: 0;
  flex: 1;
  grid-template-columns: 248px minmax(0, 1fr) 288px;
  overflow: hidden;
  border: 1px solid rgba(40, 54, 45, 0.11);
  border-radius: 19px;
  background: var(--panel);
  box-shadow: var(--shadow-card);
  animation: gameplay-in 470ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
}

@keyframes gameplay-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}

@media (max-width: 1380px) {
  .gameplay-shell {
    grid-template-columns: 230px minmax(0, 1fr) 274px;
  }
}

@media (max-width: 1220px) {
  .gameplay-view {
    padding-right: 18px;
    padding-left: 18px;
  }

  .gameplay-shell {
    grid-template-columns: 210px minmax(0, 1fr) 262px;
  }

  .ops-summary {
    display: none;
  }
}

@media (max-height: 760px) {
  .gameplay-view {
    padding: 14px 18px 13px;
    gap: 11px;
  }
}

@media (max-width: 900px) {
  .gameplay-view {
    height: auto;
    min-height: 100%;
    gap: 9px;
    padding: 11px 10px;
    overflow: visible;
  }

  .gameplay-view :deep(.page-header) {
    gap: 0;
    padding: 0 2px;
  }

  .gameplay-view :deep(.page-header p),
  .gameplay-view :deep(.page-header__actions),
  .gameplay-view :deep(.build-tag) {
    display: none;
  }

  .gameplay-view :deep(.page-header__title-row) {
    gap: 8px;
  }

  .gameplay-view :deep(h1) {
    font-size: 27px;
  }

  .gameplay-view :deep(.eyebrow) {
    margin-bottom: 5px;
    font-size: 7px;
    letter-spacing: 0.08em;
  }

  .operations-strip {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 7px 10px;
    padding: 8px 10px;
  }

  .operations-strip :deep(.ops-day) {
    padding-right: 0;
    border-right: 0;
  }

  .operations-strip :deep(.ops-metrics) {
    display: none;
  }

  .operations-strip :deep(.ops-tasks) {
    grid-row: 2;
    grid-column: 1 / -1;
    display: flex;
    gap: 6px;
    overflow-x: auto;
    padding-bottom: 2px;
  }

  .operations-strip :deep(.ops-task) {
    min-width: 216px;
    flex: none;
  }

  .operations-strip :deep(.ops-actions) {
    grid-row: 1;
    grid-column: 2;
  }

  .gameplay-shell {
    display: flex;
    height: auto;
    flex: none;
    flex-direction: column;
    overflow: visible;
    border-radius: 14px;
  }

  .gameplay-shell :deep(.tenant-panel) {
    max-height: 430px;
    flex: none;
    border-right: 0;
    border-bottom: 1px solid var(--line-soft);
  }

  .gameplay-shell :deep(.conversation-panel) {
    height: 440px;
    flex: none;
    border-right: 0;
    border-bottom: 1px solid var(--line-soft);
  }

  .gameplay-shell :deep(.operations-panel) {
    height: 640px;
    flex: none;
    border-left: 0;
  }
}
</style>
