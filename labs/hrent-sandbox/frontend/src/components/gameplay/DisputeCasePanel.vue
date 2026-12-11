<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useGameplayStore } from '@/stores/gameplay'
import { useOperationsStore } from '@/stores/operations'
import { useFeedbackStore } from '@/stores/feedback'
import { formatDateTime } from '@/modules/gameplay/presenters'
import type { DisputeCase, DisputeDecision } from '@/types'
import AppIcon from '../ui/AppIcon.vue'

const gameplay = useGameplayStore()
const operations = useOperationsStore()
const feedback = useFeedbackStore()
const { activeThread, activeEvidence, activeTenant } = storeToRefs(gameplay)
const { cases, caseSaving } = storeToRefs(operations)

const decisions: Array<{ value: DisputeDecision; label: string }> = [
  { value: 'COMPROMISE', label: '各退一步' },
  { value: 'TENANT_WIN', label: '租客有理' },
  { value: 'LANDLORD_WIN', label: '房东有理' },
  { value: 'WITHDRAWN', label: '撤回案卷' },
]
const draftDecision = ref<Record<string, DisputeDecision>>({})
const draftNote = ref<Record<string, string>>({})
const linking = ref('')

function decisionFor(caseId: string): DisputeDecision {
  return draftDecision.value[caseId] ?? 'COMPROMISE'
}

function noteFor(caseId: string): string {
  return draftNote.value[caseId] ?? ''
}

async function reload(): Promise<void> {
  if (activeThread.value) await operations.loadCases(activeThread.value.id)
}

async function createFromEvidence(): Promise<void> {
  const thread = activeThread.value
  if (!thread) return
  const created = await operations.createCase(thread.id, {
    evidenceId: activeEvidence.value?.id ?? null,
    repairId: gameplay.latestRepair?.id ?? null,
    note: '从当前证据包升级为纠纷案卷',
  })
  if (!created) {
    feedback.notify({ tone: 'error', title: '案卷创建失败', message: operations.error })
    return
  }
  feedback.notify({
    tone: 'success',
    title: '纠纷案卷已建立',
    message: `${created.title}，可继续关联快照并记录调解。`,
  })
}

async function linkEvidence(item: DisputeCase): Promise<void> {
  if (!activeEvidence.value || linking.value) return
  linking.value = item.id
  const updated = await operations.linkCase(item.id, {
    evidenceId: activeEvidence.value.id,
    note: '补录当前证据包',
  })
  linking.value = ''
  if (updated) {
    feedback.notify({
      tone: 'info',
      title: '证据已归入案卷',
      message: `${activeEvidence.value.id} → ${item.id}`,
    })
  }
}

async function resolve(item: DisputeCase): Promise<void> {
  const note = noteFor(item.id).trim()
  if (note.length < 2) {
    feedback.notify({
      tone: 'warning',
      title: '先写调解结论',
      message: '至少写一句处理约定，方便后续追责。',
    })
    return
  }
  const updated = await operations.resolveCase(item.id, decisionFor(item.id), note)
  if (!updated) {
    feedback.notify({ tone: 'error', title: '调解记录失败', message: operations.error })
    return
  }
  feedback.notify({
    tone: updated.decision === 'TENANT_WIN' ? 'warning' : 'success',
    title: '案卷已结案',
    message: `${updated.decision} · ${updated.resolutionNote}`,
  })
}

onMounted(reload)
watch(() => activeThread.value?.id, reload)
</script>

<template>
  <section class="case-panel">
    <header class="case-head">
      <div>
        <span class="case-eyebrow mono">DISPUTE DOSSIER</span>
        <h3>纠纷案卷 <em v-if="cases.length">{{ cases.length }}</em></h3>
      </div>
      <button type="button" class="case-new" :disabled="caseSaving || !activeThread" @click="createFromEvidence">
        <AppIcon name="plus" :size="10" />
        {{ caseSaving ? '建立中' : '升级证据' }}
      </button>
    </header>

    <p class="case-hint">
      把监控截断、报修冲突与 3D 快照归入同一案卷；调解结果会改变租客信任/焦虑。
    </p>

    <div v-if="cases.length" class="case-list">
      <article
        v-for="item in cases"
        :key="item.id"
        class="case-item"
        :class="[`case-item--${item.status.toLowerCase()}`, { 'is-open-case': item.status !== 'CLOSED' }]"
      >
        <div class="case-item__top">
          <span class="case-status" :class="`case-status--${item.status.toLowerCase()}`">
            {{ item.status === 'CLOSED' ? '已结案' : item.status === 'NEGOTIATING' ? '调解中' : '待处理' }}
          </span>
          <span class="case-item__id mono">{{ item.id }}</span>
        </div>
        <h4>{{ item.title }}</h4>
        <div class="case-item__meta mono">
          <span>{{ item.evidenceIds.length }} 证据</span>
          <i></i>
          <span>{{ item.snapshotIds.length }} 快照</span>
          <i></i>
          <span>{{ formatDateTime(item.createdAt) }}</span>
        </div>

        <div v-if="item.decision" class="case-verdict">
          <strong>{{ item.decision }}</strong>
          <span>{{ item.resolutionNote }}</span>
        </div>

        <template v-else>
          <div class="case-actions">
            <button
              type="button"
              :disabled="!activeEvidence || linking === item.id"
              @click="linkEvidence(item)"
            >
              <AppIcon name="evidence" :size="9" />
              {{ linking === item.id ? '关联中' : activeEvidence ? '关联当前证据' : '先选证据' }}
            </button>
          </div>
          <div class="case-resolve">
            <select v-model="draftDecision[item.id]">
              <option v-for="decision in decisions" :key="decision.value" :value="decision.value">
                {{ decision.label }}
              </option>
            </select>
            <input
              v-model="draftNote[item.id]"
              type="text"
              maxlength="160"
              placeholder="调解约定，例如：房东承担材料费，租客配合入户"
            />
            <button type="button" :disabled="caseSaving" @click="resolve(item)">记录调解</button>
          </div>
        </template>
      </article>
    </div>

    <div v-else class="case-empty">
      <AppIcon name="evidence" :size="14" />
      <p>{{ activeTenant ? '还没有案卷。先选中一条证据，再“升级证据”。' : '选中租客后查看案卷。' }}</p>
    </div>
  </section>
</template>

<style scoped>
.case-panel {
  margin-top: 12px;
  padding: 13px;
  border: 1px solid var(--line);
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.38);
}

.case-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.case-eyebrow {
  color: var(--ink-35);
  font-size: 6px;
  font-weight: 650;
  letter-spacing: 0.13em;
}

.case-head h3 {
  margin: 3px 0 0;
  color: var(--ink-75);
  font-size: 11px;
  font-weight: 600;
}

.case-head h3 em {
  margin-left: 3px;
  color: var(--accent);
  font-size: 8px;
  font-style: normal;
}

.case-new {
  display: inline-flex;
  min-height: 23px;
  align-items: center;
  gap: 3px;
  padding: 0 6px;
  border: 1px solid var(--line);
  border-radius: 6px;
  color: var(--ink-55);
  font-size: 6.5px;
}

.case-hint {
  margin: 7px 0 8px;
  color: var(--ink-35);
  font-size: 6.5px;
  line-height: 1.45;
}

.case-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.case-item {
  padding: 8px;
  border: 1px solid var(--line-soft);
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.36);
}

.case-item--closed {
  opacity: 0.72;
}

.case-item__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
}

.case-status {
  padding: 2px 5px;
  border-radius: 99px;
  background: rgba(170, 125, 44, 0.1);
  color: #95671f;
  font-size: 6px;
}

.case-status--closed {
  background: rgba(79, 120, 92, 0.12);
  color: #4f785c;
}

.case-status--negotiating {
  background: rgba(65, 99, 128, 0.1);
  color: #42637f;
}

.case-item__id {
  color: var(--ink-30);
  font-size: 5.8px;
}

.case-item h4 {
  margin: 5px 0 4px;
  overflow: hidden;
  color: var(--ink-70);
  font-size: 8px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.case-item__meta {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--ink-35);
  font-size: 5.8px;
}

.case-item__meta i {
  width: 2px;
  height: 2px;
  border-radius: 50%;
  background: var(--line);
}

.case-verdict {
  display: flex;
  margin-top: 6px;
  flex-direction: column;
  gap: 2px;
  padding: 5px 6px;
  border-radius: 6px;
  background: rgba(79, 120, 92, 0.08);
}

.case-verdict strong {
  color: #4f785c;
  font-size: 6.5px;
}

.case-verdict span {
  color: var(--ink-55);
  font-size: 6.5px;
  line-height: 1.4;
}

.case-actions {
  display: flex;
  margin-top: 6px;
}

.case-actions button {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 5px;
  border: 1px solid var(--line-soft);
  border-radius: 5px;
  color: var(--ink-50);
  font-size: 6px;
}

.case-resolve {
  display: grid;
  margin-top: 5px;
  gap: 4px;
  grid-template-columns: 74px minmax(0, 1fr) auto;
}

.case-resolve select,
.case-resolve input {
  min-width: 0;
  padding: 4px 5px;
  border: 1px solid var(--line-soft);
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.6);
  color: var(--ink-55);
  font-size: 6.5px;
}

.case-resolve button {
  padding: 4px 6px;
  border-radius: 5px;
  background: var(--ink-80);
  color: #f8f3e7;
  font-size: 6.5px;
}

.case-empty {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 9px 7px;
  border: 1px dashed var(--line);
  border-radius: 8px;
  color: var(--ink-35);
}

.case-empty p {
  margin: 0;
  font-size: 6.5px;
  line-height: 1.45;
}
</style>
