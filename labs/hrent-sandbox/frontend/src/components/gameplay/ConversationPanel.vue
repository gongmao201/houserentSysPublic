<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useGameplayStore } from '@/stores/gameplay'
import { moderateMessage, flagSummary } from '@/modules/gameplay/moderation'
import { buildChatContext, planDialogue } from '@/modules/gameplay/dialogue'
import {
  formatFullDate,
  RENT_STATUS_LABEL,
  tenantInitial,
  THREAD_TYPE_LABEL,
} from '@/modules/gameplay/presenters'
import AppIcon from '../ui/AppIcon.vue'
import MessageBubble from './MessageBubble.vue'

const emit = defineEmits<{ openRepair: [] }>()
const gameplay = useGameplayStore()
const {
  activeTenant,
  activeThread,
  activeThreadId,
  threads,
  messages,
  sending,
  exporting,
  loadingTenant,
  autoReply,
  backendOnline,
  lastReaction,
} = storeToRefs(gameplay)

const draft = ref('')
const speaker = ref<'landlord' | 'tenant'>('landlord')
const scrollEl = ref<HTMLDivElement | null>(null)

const LANDLORD_REPLIES: Record<string, string[]> = {
  'tenant-lu': ['周六下午两点安排楼道消杀，麻烦提前收好门口物品。', '收到，我让保洁把公共区域一并处理。', '好的，有情况随时在站内留言。'],
  'tenant-chen': ['理解你的情况，请在明早 10 点前补齐余款。', '房租今天需要完成支付，转账后请回复凭证。', '收到，我先记下你的还款时间。'],
  'tenant-su': ['师傅今天下午三点上门，请保持电话畅通。', '我已经催过师傅，稍后把进度同步给你。', '好的，维修完成后我再去复核一次。'],
  'tenant-zhou': ['周六上午十点可以看房，楼栋入口我提前发你。', '好的，到了给我发消息，我下楼接你。', '这套房目前可租，周六看完可以现场沟通。'],
}

const TENANT_REPLIES: Record<string, string[]> = {
  'tenant-lu': ['周六下午我在家，消杀直接过来就行。', '门口的东西我今晚收好。', '好的，谢谢提醒。'],
  'tenant-chen': ['今晚先转一半，明早补齐可以吗？', '工资到账晚了，能否宽限两天？', '我尽快处理，麻烦再等一下。'],
  'tenant-su': ['卫生间还在渗水，能再安排师傅看看吗？', '师傅大概什么时候能到？', '好的，我在家等师傅。'],
  'tenant-zhou': ['周六看房我十点到，可以吗？', '麻烦把楼栋入口发我一下。', '好的，我提前十分钟到。'],
}

const quickReplies = computed(() => {
  const id = activeTenant.value?.id ?? ''
  return (speaker.value === 'landlord' ? LANDLORD_REPLIES[id] : TENANT_REPLIES[id]) ?? []
})

const draftDecision = computed(() =>
  moderateMessage(
    draft.value,
    messages.value.slice(-6).map((message) => message.content),
  ),
)

/** 最近一条租客消息的意图与建议回复，避免房东面对空白输入框。 */
const lastTenantMessage = computed(() => {
  const list = messages.value
  for (let index = list.length - 1; index >= 0; index -= 1) {
    if (list[index].sender === 'tenant') return list[index]
  }
  return null
})
const assistantPlan = computed(() =>
  lastTenantMessage.value
    ? planDialogue(lastTenantMessage.value.content, {
        tenantName: activeTenant.value?.name,
        rentDue: activeTenant.value?.rentDueDate ?? undefined,
      })
    : null,
)
const contextBudget = computed(() =>
  buildChatContext(
    messages.value.map((message) => ({ role: message.sender, content: message.content })),
    { maxTurns: 8, maxChars: 1800 },
  ),
)

/** 本地 ollama qwen 代写：4 秒左右返回，用来把「建议话术」变成更自然的一句。 */
const aiDrafting = ref(false)
const aiStatus = ref('')
async function askQwenForDraft() {
  if (aiDrafting.value) return
  const tenant = activeTenant.value
  const incoming = lastTenantMessage.value?.content
  if (!tenant || !incoming) {
    aiStatus.value = '需要先有一条租客消息'
    return
  }
  aiDrafting.value = true
  aiStatus.value = 'qwen 正在组织回复…'
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 22_000)
  try {
    const facts = [
      `房间：${tenant.roomLabel}`,
      `月租：${(tenant.monthlyRentCents / 100).toFixed(0)} 元`,
      ...(tenant.rentDueDate ? [`本期到期：${tenant.rentDueDate}`] : []),
    ]
    const historyTurns = contextBudget.value.kept.slice()
    if (historyTurns.at(-1)?.role === 'tenant') historyTurns.pop()
    const history = historyTurns.map((turn) => ({
      role: turn.role === 'tenant' ? 'user' : 'assistant',
      content: turn.content,
    }))
    const response = await fetch('/api/v1/chat/tenant-reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        tenant_name: '房东',
        persona: '房东本人',
        incoming,
        facts,
        history,
        model: 'qwen2.5:3b',
        temperature: 0.5,
        mode: 'landlord_draft',
      }),
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const data = (await response.json()) as { reply?: string; provider?: string; latency_ms?: number }
    if (data.reply) {
      draft.value = data.reply
      aiStatus.value =
        data.provider === 'ollama'
          ? `qwen · ${Math.round((data.latency_ms ?? 0) / 100) / 10}s`
          : 'qwen 未采用 · 已填规则话术'
    } else {
      aiStatus.value = '没拿到回复，可先用建议话术'
    }
  } catch (error) {
    aiStatus.value = controller.signal.aborted ? 'qwen 超时，可先用建议话术' : '后端未就绪，可先用建议话术'
  } finally {
    window.clearTimeout(timer)
    aiDrafting.value = false
  }
}
const draftFlags = computed(() => draftDecision.value.ruleHits)
const draftFlagLabels = computed(() => flagSummary(draftFlags.value))
const draftWarning = computed(() => {
  if (!draftFlags.value.length) return ''
  if (draftDecision.value.action === 'BLOCK') {
    return `检测到 ${draftFlagLabels.value.join('、')}。发送后将被阻断并生成纠纷证据包，原文不会出现在对话流。`
  }
  if (draftDecision.value.action === 'TRUNCATE') {
    return `检测到 ${draftFlagLabels.value.join('、')}。发送后对外展示将替换为截断占位符，原文仅进入证据包。`
  }
  return `检测到 ${draftFlagLabels.value.join('、')}。消息会保留原文并标记风险。`
})
const canSend = computed(() => Boolean(draft.value.trim()) && Boolean(activeThread.value) && !sending.value)
const rentTone = computed(() => {
  const status = activeTenant.value?.rentStatus
  if (status === 'PAID') return 'sage'
  if (status === 'OVERDUE') return 'danger'
  if (status === 'DUE') return 'amber'
  return 'neutral'
})

const messageItems = computed(() =>
  messages.value.map((message, index) => {
    const previous = index > 0 ? messages.value[index - 1] : null
    const sameDay = previous
      ? new Date(previous.createdAt).toDateString() === new Date(message.createdAt).toDateString()
      : false
    return {
      message,
      showDay: !sameDay,
      compact: Boolean(previous && sameDay && previous.sender === message.sender),
    }
  }),
)

function dayLabel(iso: string): string {
  const date = new Date(iso)
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  return sameDay ? '今天' : formatFullDate(iso)
}

function scrollToBottom(smooth = false): void {
  nextTick(() => {
    if (!scrollEl.value) return
    scrollEl.value.scrollTo({ top: scrollEl.value.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
  })
}

function useQuickReply(text: string): void {
  draft.value = text
}

function chooseThread(threadId: string): void {
  gameplay.selectThread(threadId)
}

function inspectEvidence(evidenceId: string): void {
  gameplay.selectEvidence(evidenceId)
}

async function submit(): Promise<void> {
  const text = draft.value.trim()
  if (!text || sending.value || !activeThread.value) return
  const ok =
    speaker.value === 'landlord'
      ? await gameplay.sendLandlordMessage(text)
      : await gameplay.sendTenantMessage(text)
  if (ok) {
    draft.value = ''
    scrollToBottom(true)
  }
}

function onComposerKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  submit()
}

async function exportThread(): Promise<void> {
  await gameplay.exportActiveThread()
}

watch(
  () => [activeThreadId.value, messages.value.length] as const,
  () => scrollToBottom(),
)
watch(activeTenant, () => {
  draft.value = ''
  speaker.value = 'landlord'
  scrollToBottom()
})

onMounted(() => scrollToBottom())
</script>

<template>
  <section class="conversation-panel">
    <header v-if="activeTenant" class="chat-head">
      <div class="chat-contact">
        <span class="chat-avatar" :style="{ background: activeTenant.avatarTone }">
          {{ tenantInitial(activeTenant) }}
          <i></i>
        </span>
        <div class="chat-contact__copy">
          <div class="chat-contact__name">
            <h2>{{ activeTenant.name }}</h2>
            <span class="tenant-role">{{ activeTenant.role === 'prospect' ? '意向租客' : '在租租客' }}</span>
          </div>
          <p>
            <span>{{ activeTenant.roomLabel }}</span>
            <i></i>
            <span>{{ activeTenant.role === 'prospect' ? '预约看房中' : '租约有效' }}</span>
            <i></i>
            <span class="mono">APPEND-ONLY</span>
          </p>
        </div>
      </div>

      <div class="chat-head__actions">
        <span class="rent-status" :class="`rent-status--${rentTone}`">
          <i></i>
          {{ RENT_STATUS_LABEL[activeTenant.rentStatus] }}
        </span>
        <button
          type="button"
          class="export-button"
          :disabled="exporting || !activeThread"
          @click="exportThread"
        >
          <span v-if="exporting" class="mini-spinner"></span>
          <AppIcon v-else name="download" :size="13" />
          {{ exporting ? '导出中' : '导出 JSON' }}
        </button>
      </div>
    </header>

    <Transition name="reaction">
      <div
        v-if="lastReaction && activeTenant?.id === lastReaction.tenantId"
        class="tenant-reaction"
        :class="`tenant-reaction--${lastReaction.mood}`"
      >
        <span class="tenant-reaction__avatar" :style="{ background: activeTenant.avatarTone }">
          {{ tenantInitial(activeTenant) }}
        </span>
        <div class="tenant-reaction__copy">
          <span class="tenant-reaction__eyebrow mono">LIVE REACTION · {{ lastReaction.mood.toUpperCase() }}</span>
          <p>“{{ lastReaction.text }}”</p>
          <div class="tenant-reaction__deltas mono">
            <span :class="{ 'is-up': lastReaction.trustDelta > 0, 'is-down': lastReaction.trustDelta < 0 }">
              信任 {{ lastReaction.trustDelta > 0 ? '+' : '' }}{{ lastReaction.trustDelta }}
            </span>
            <span :class="{ 'is-up': lastReaction.anxietyDelta < 0, 'is-down': lastReaction.anxietyDelta > 0 }">
              焦虑 {{ lastReaction.anxietyDelta > 0 ? '+' : '' }}{{ lastReaction.anxietyDelta }}
            </span>
            <span>满意度 {{ lastReaction.satisfactionDelta > 0 ? '+' : '' }}{{ lastReaction.satisfactionDelta }}</span>
          </div>
        </div>
      </div>
    </Transition>

    <div v-if="activeTenant" class="thread-strip">
      <div class="thread-tabs">
        <button
          v-for="thread in threads"
          :key="thread.id"
          type="button"
          :class="{ 'is-active': thread.id === activeThread?.id }"
          @click="chooseThread(thread.id)"
        >
          <span class="thread-tabs__type">{{ THREAD_TYPE_LABEL[thread.type] }}</span>
          <span class="thread-tabs__title">{{ thread.title }}</span>
          <span class="thread-tabs__index mono">{{ String(threads.indexOf(thread) + 1).padStart(2, '0') }}</span>
        </button>
      </div>
      <span class="thread-count mono">{{ messages.length }} MESSAGES</span>
    </div>

    <div
      ref="scrollEl"
      class="message-scroll"
      :class="{ 'is-loading': loadingTenant }"
      role="log"
      aria-live="polite"
      aria-label="租客对话消息"
    >
      <div v-if="loadingTenant && !messages.length" class="chat-loading">
        <span></span>
        <p>正在同步对话与工单</p>
      </div>

      <template v-for="(item, index) in messageItems" :key="item.message.id">
        <div v-if="item.showDay" class="day-divider">
          <span></span>
          <strong>{{ dayLabel(item.message.createdAt) }}</strong>
          <span></span>
        </div>
        <MessageBubble
          :message="item.message"
          :tenant="activeTenant"
          :compact="item.compact && !item.showDay"
          :data-index="index"
          @inspect-evidence="inspectEvidence"
        />
      </template>

      <div v-if="!loadingTenant && !messages.length" class="empty-chat">
        <span><AppIcon name="chat" :size="20" /></span>
        <h3>还没有对话记录</h3>
        <p>以房东身份发出第一条消息，或切换到「模拟租客」发起咨询。</p>
      </div>
    </div>

    <footer class="composer">
      <div class="composer__toolbar">
        <span class="composer__label">
          <AppIcon name="spark" :size="11" />
          快捷回复
        </span>
        <button type="button" class="auto-reply" @click="gameplay.setAutoReply(!autoReply)">
          <span class="auto-reply__switch" :class="{ 'is-on': autoReply }"><i></i></span>
          模拟租客自动回复
        </button>
      </div>

      <div v-if="assistantPlan" class="dialogue-assist">
    <div class="dialogue-assist__head">
      <span class="dialogue-assist__intent">{{ assistantPlan.label }} · {{ Math.round(assistantPlan.confidence * 100) }}%</span>
      <span class="dialogue-assist__context mono">
        上下文 {{ contextBudget.kept.length }}/{{ contextBudget.turns }}
        <em v-if="contextBudget.dropped">· 摘要 {{ contextBudget.dropped }} 条</em>
      </span>
      <button
        type="button"
        class="dialogue-assist__ai"
        :disabled="aiDrafting || !lastTenantMessage"
        :title="aiStatus || '用本地 qwen 快写一句（约 3–5 秒，规则兜底）'"
        @click="askQwenForDraft"
      >
        {{ aiDrafting ? 'qwen 思考中…' : 'qwen 代写' }}
      </button>
    </div>
    <p class="dialogue-assist__note">{{ assistantPlan.note }}</p>
    <p v-if="aiStatus" class="dialogue-assist__ai-status">{{ aiStatus }}</p>
    <div class="dialogue-assist__chips">
      <button
        v-for="suggestion in assistantPlan.suggestions.slice(0, 3)"
        :key="suggestion"
        type="button"
        :title="suggestion"
        @click="useQuickReply(suggestion)"
      >
        {{ suggestion }}
      </button>
    </div>
  </div>

  <div v-if="quickReplies.length" class="quick-replies">
        <button
          v-for="reply in quickReplies"
          :key="reply"
          type="button"
          :title="reply"
          @click="useQuickReply(reply)"
        >
          {{ reply }}
        </button>
      </div>

      <div class="composer-box" :class="{ 'is-warning': draftFlags.length }">
        <textarea
          v-model="draft"
          rows="2"
          :placeholder="
            speaker === 'landlord'
              ? `回复 ${activeTenant?.name ?? '租客'}，保持沟通留痕…`
              : `以 ${activeTenant?.name ?? '租客'} 身份发一条模拟消息…`
          "
          :disabled="!activeThread || loadingTenant"
          aria-label="消息输入框"
          @keydown="onComposerKeydown"
        ></textarea>

        <div v-if="draftFlags.length" class="composer-warning" :class="`composer-warning--${draftDecision.action.toLowerCase()}`">
          <AppIcon name="alert" :size="11" />
          <span>{{ draftWarning }}</span>
        </div>

        <div class="composer__bottom">
          <div class="speaker-switch" role="group" aria-label="发送身份">
            <button
              type="button"
              :class="{ 'is-active': speaker === 'landlord' }"
              @click="speaker = 'landlord'"
            >
              房东
            </button>
            <button
              type="button"
              :class="{ 'is-active': speaker === 'tenant' }"
              @click="speaker = 'tenant'"
            >
              模拟租客
            </button>
          </div>

          <div class="composer__hint">
            <span v-if="draft.length" class="mono">{{ draft.length }}/600</span>
            <span>Enter 发送 · Shift+Enter 换行</span>
          </div>

          <button
            type="button"
            class="send-button"
            :class="{ 'is-sending': sending }"
            :disabled="!canSend"
            aria-label="发送消息"
            @click="submit"
          >
            <span v-if="sending" class="mini-spinner"></span>
            <AppIcon v-else name="send" :size="14" />
          </button>
        </div>
      </div>

      <div class="composer__foot">
        <span><i></i> 所有消息仅追加，不覆盖历史</span>
        <button v-if="activeTenant?.role !== 'prospect'" type="button" @click="emit('openRepair')">
          <AppIcon name="wrench" :size="10" />
          登记报修
        </button>
        <span v-else class="mono">VIEWING THREAD</span>
      </div>
    </footer>

    <div v-if="!activeTenant && !loadingTenant" class="chat-absent">
      <span><AppIcon name="chat" :size="22" /></span>
      <h2>选择一位租客</h2>
      <p>{{ backendOnline ? '从左侧名录开始一段有记录可循的沟通。' : '后端服务离线，请先启动 FastAPI 后刷新。' }}</p>
    </div>
  </section>
</template>

<style scoped>
.conversation-panel {
  position: relative;
  display: flex;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  background:
    radial-gradient(circle at 45% 0%, rgba(255, 255, 255, 0.6), transparent 38%),
    var(--panel);
}

.chat-head {
  display: flex;
  min-height: 67px;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 17px;
  border-bottom: 1px solid var(--line-soft);
}

.chat-contact {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 10px;
}

.chat-avatar {
  position: relative;
  display: flex;
  width: 38px;
  height: 38px;
  flex: none;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(38, 53, 43, 0.08);
  border-radius: 11px;
  color: rgba(35, 48, 40, 0.76);
  font-family: var(--font-serif);
  font-size: 13px;
  font-weight: 600;
  letter-spacing: -0.04em;
}

.chat-avatar i {
  position: absolute;
  right: -2px;
  bottom: -2px;
  width: 8px;
  height: 8px;
  border: 2px solid var(--panel);
  border-radius: 50%;
  background: var(--sage);
}

.chat-contact__copy {
  min-width: 0;
}

.chat-contact__name {
  display: flex;
  align-items: center;
  gap: 7px;
}

.chat-contact__name h2 {
  margin: 0;
  color: var(--ink);
  font-family: var(--font-display);
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.03em;
}

.tenant-role {
  padding: 2px 5px;
  border-radius: 3px;
  background: var(--panel-muted);
  color: var(--ink-40);
  font-size: 6px;
  font-weight: 500;
}

.chat-contact__copy p {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 3px 0 0;
  color: var(--ink-35);
  font-size: 7px;
}

.chat-contact__copy p i {
  width: 2px;
  height: 2px;
  border-radius: 50%;
  background: var(--ink-25);
}

.chat-contact__copy p .mono {
  color: var(--ink-30);
  font-size: 5.8px;
  letter-spacing: 0.03em;
}

.chat-head__actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 7px;
}

.rent-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 7px;
  border-radius: 999px;
  font-size: 6.8px;
  font-weight: 600;
}

.rent-status i {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
}

.rent-status--sage {
  background: var(--sage-soft);
  color: var(--sage-deep);
}

.rent-status--danger {
  background: var(--danger-soft);
  color: var(--danger);
}

.rent-status--amber {
  background: var(--amber-soft);
  color: #8c631e;
}

.rent-status--neutral {
  background: var(--panel-muted);
  color: var(--ink-40);
}

.export-button {
  display: inline-flex;
  min-height: 29px;
  align-items: center;
  gap: 5px;
  padding: 0 9px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--panel-strong);
  color: var(--ink-55);
  font-size: 7.5px;
  font-weight: 500;
  transition:
    border-color 150ms ease,
    color 150ms ease;
}

.export-button:hover {
  border-color: var(--ink-35);
  color: var(--ink);
}

.export-button:disabled {
  opacity: 0.5;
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

.tenant-reaction {
  display: flex;
  flex: none;
  align-items: flex-start;
  gap: 8px;
  margin: 0 17px;
  padding: 8px 9px;
  border: 1px solid rgba(79, 120, 92, 0.18);
  border-radius: 10px;
  background: rgba(232, 242, 233, 0.66);
}

.tenant-reaction--anxious,
.tenant-reaction--upset {
  border-color: rgba(183, 73, 53, 0.15);
  background: rgba(249, 235, 228, 0.68);
}

.tenant-reaction__avatar {
  display: grid;
  width: 22px;
  height: 22px;
  flex: none;
  border-radius: 50%;
  color: #344438;
  font-size: 8px;
  place-items: center;
}

.tenant-reaction__copy {
  min-width: 0;
  flex: 1;
}

.tenant-reaction__eyebrow {
  color: var(--ink-35);
  font-size: 6px;
  letter-spacing: 0.12em;
}

.tenant-reaction__copy p {
  margin: 3px 0 4px;
  color: var(--ink-70);
  font-size: 8px;
  line-height: 1.45;
}

.tenant-reaction__deltas {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  color: var(--ink-40);
  font-size: 6px;
}

.tenant-reaction__deltas .is-up {
  color: #4f785c;
}

.tenant-reaction__deltas .is-down {
  color: #a54d3a;
}

.reaction-enter-active,
.reaction-leave-active {
  transition: opacity 180ms ease, transform 180ms ease;
}

.reaction-enter-from,
.reaction-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

.thread-strip {
  display: flex;
  min-height: 36px;
  flex: none;
  align-items: center;
  gap: 10px;
  padding: 0 17px;
  border-bottom: 1px solid var(--line-soft);
  background: rgba(250, 248, 241, 0.62);
}

.thread-tabs {
  display: flex;
  min-width: 0;
  flex: 1;
  gap: 3px;
  overflow-x: auto;
}

.thread-tabs button {
  position: relative;
  display: inline-flex;
  min-width: 0;
  align-items: center;
  gap: 5px;
  padding: 12px 7px 10px;
  border-bottom: 1.5px solid transparent;
  color: var(--ink-40);
  font-size: 7.5px;
  white-space: nowrap;
  transition:
    border-color 150ms ease,
    color 150ms ease;
}

.thread-tabs button:hover {
  color: var(--ink-65);
}

.thread-tabs button.is-active {
  border-bottom-color: var(--accent);
  color: var(--ink-80);
}

.thread-tabs__type {
  padding: 1px 4px;
  border-radius: 3px;
  background: var(--panel-muted);
  color: var(--ink-40);
  font-size: 5.8px;
}

.thread-tabs button.is-active .thread-tabs__type {
  background: var(--accent-pale);
  color: var(--accent-deep);
}

.thread-tabs__title {
  overflow: hidden;
  text-overflow: ellipsis;
}

.thread-tabs__index {
  color: var(--ink-25);
  font-size: 5.5px;
}

.thread-count {
  flex: none;
  color: var(--ink-30);
  font-size: 5.8px;
  letter-spacing: 0.04em;
}

.message-scroll {
  position: relative;
  min-height: 0;
  flex: 1;
  padding: 15px 18px 18px;
  overflow-y: auto;
  scroll-behavior: smooth;
}

.message-scroll::before {
  position: absolute;
  inset: 0;
  opacity: 0.4;
  background-image: radial-gradient(rgba(64, 78, 68, 0.11) 0.6px, transparent 0.6px);
  background-size: 14px 14px;
  content: "";
  pointer-events: none;
  mask-image: linear-gradient(to bottom, transparent, #000 15%, #000 80%, transparent);
}

.message-scroll.is-loading {
  opacity: 0.72;
}

.day-divider {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 3px 0 14px;
}

.day-divider:not(:first-child) {
  margin-top: 20px;
}

.day-divider span {
  flex: 1;
  height: 1px;
  background: var(--line-soft);
}

.day-divider strong {
  color: var(--ink-30);
  font-family: var(--font-mono);
  font-size: 6px;
  font-weight: 500;
  letter-spacing: 0.03em;
}

.chat-loading,
.empty-chat {
  position: relative;
  display: flex;
  height: 100%;
  min-height: 220px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: var(--ink-35);
  text-align: center;
}

.chat-loading {
  gap: 9px;
  font-family: var(--font-mono);
  font-size: 7px;
  letter-spacing: 0.05em;
}

.chat-loading span {
  width: 18px;
  height: 18px;
  border: 1.5px solid var(--line);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

.empty-chat > span,
.chat-absent > span {
  display: flex;
  width: 42px;
  height: 42px;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--line-soft);
  border-radius: 50%;
  background: var(--panel-muted);
}

.empty-chat h3,
.chat-absent h2 {
  margin: 10px 0 0;
  color: var(--ink-65);
  font-size: 12px;
  font-weight: 500;
}

.empty-chat p,
.chat-absent p {
  max-width: 260px;
  margin: 5px 0 0;
  color: var(--ink-35);
  font-size: 8.5px;
  line-height: 1.6;
}

.composer {
  flex: none;
  padding: 0 16px 11px;
  border-top: 1px solid var(--line-soft);
  background: var(--panel);
}

.composer__toolbar {
  display: flex;
  min-height: 32px;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.composer__label {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--ink-35);
  font-family: var(--font-mono);
  font-size: 6.2px;
  font-weight: 500;
  letter-spacing: 0.04em;
}

.auto-reply {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--ink-35);
  font-size: 6.5px;
}

.auto-reply__switch {
  display: flex;
  width: 22px;
  height: 13px;
  align-items: center;
  padding: 2px;
  border-radius: 999px;
  background: var(--line-strong);
  transition: background-color 150ms ease;
}

.auto-reply__switch i {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16);
  transition: transform 150ms ease;
}

.auto-reply__switch.is-on {
  background: var(--sage);
}

.auto-reply__switch.is-on i {
  transform: translateX(9px);
}

.dialogue-assist {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 7px 9px;
  border: 1px solid rgba(231, 97, 63, 0.18);
  border-radius: 9px;
  background: rgba(231, 97, 63, 0.06);
}

.dialogue-assist__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.dialogue-assist__intent {
  color: var(--accent-deep);
  font-size: 9px;
  font-weight: 600;
}

.dialogue-assist__context {
  color: var(--ink-40);
  font-size: 8px;
}

.dialogue-assist__context em {
  font-style: normal;
  color: var(--ink-50);
}

.dialogue-assist__ai {
  flex: none;
  padding: 4px 8px;
  border: 1px solid rgba(231, 97, 63, 0.32);
  border-radius: 5px;
  background: rgba(231, 97, 63, 0.08);
  color: var(--accent-deep);
  font-size: 8px;
  font-weight: 600;
}

.dialogue-assist__ai:disabled {
  opacity: 0.45;
}

.dialogue-assist__ai-status {
  margin: 0;
  color: var(--ink-45);
  font-size: 8px;
}

.dialogue-assist__note {
  margin: 0;
  color: var(--ink-55);
  font-size: 8.5px;
  line-height: 1.45;
}

.dialogue-assist__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.dialogue-assist__chips button {
  max-width: 100%;
  padding: 5px 8px;
  overflow: hidden;
  border: 1px solid var(--line-soft);
  border-radius: 6px;
  background: var(--panel);
  color: var(--ink-65);
  font-size: 8.5px;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dialogue-assist__chips button:hover {
  border-color: var(--accent);
  color: var(--accent-deep);
}

.quick-replies {
  display: flex;
  gap: 5px;
  padding-bottom: 7px;
  overflow-x: auto;
}

.quick-replies::-webkit-scrollbar {
  height: 0;
}

.quick-replies button {
  flex: none;
  max-width: 225px;
  overflow: hidden;
  padding: 4px 7px;
  border: 1px solid var(--line-soft);
  border-radius: 5px;
  background: rgba(255, 253, 247, 0.75);
  color: var(--ink-50);
  font-size: 6.8px;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition:
    border-color 150ms ease,
    color 150ms ease;
}

.quick-replies button:hover {
  border-color: var(--line-strong);
  color: var(--ink-80);
}

.composer-box {
  padding: 8px 10px 7px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--panel-strong);
  transition:
    border-color 150ms ease,
    box-shadow 150ms ease;
}

.composer-box:focus-within {
  border-color: var(--ink-35);
  box-shadow: 0 0 0 3px rgba(48, 64, 53, 0.05);
}

.composer-box.is-warning {
  border-color: rgba(183, 73, 53, 0.25);
}

.composer-box textarea {
  width: 100%;
  min-height: 33px;
  max-height: 100px;
  padding: 0;
  background: transparent;
  color: var(--ink-80);
  font-size: 10px;
  line-height: 1.65;
}

.composer-box textarea::placeholder {
  color: var(--ink-30);
}

.composer-box textarea:disabled {
  opacity: 0.5;
}

.composer-warning {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  margin-top: 5px;
  padding: 5px 6px;
  border-radius: 4px;
  background: #fbf0e8;
  color: #9b553e;
  font-size: 6.5px;
  line-height: 1.5;
}

.composer-warning :deep(svg) {
  flex: none;
  margin-top: 1px;
}

.composer-warning--truncate {
  background: #fdf1e5;
  color: #93552e;
}

.composer-warning--block {
  border: 1px solid rgba(183, 73, 53, 0.16);
  background: #fbe9e4;
  color: var(--danger);
}

.composer__bottom {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 5px;
  padding-top: 6px;
  border-top: 1px solid var(--line-soft);
}

.speaker-switch {
  display: flex;
  gap: 2px;
  padding: 1px;
  border-radius: 5px;
  background: var(--panel-muted);
}

.speaker-switch button {
  padding: 3px 6px;
  border-radius: 4px;
  color: var(--ink-35);
  font-size: 6.3px;
  transition:
    background-color 150ms ease,
    color 150ms ease,
    box-shadow 150ms ease;
}

.speaker-switch button.is-active {
  background: var(--panel-strong);
  box-shadow: 0 1px 3px rgba(40, 52, 44, 0.08);
  color: var(--ink-65);
  font-weight: 600;
}

.composer__hint {
  display: flex;
  flex: 1;
  justify-content: flex-end;
  gap: 7px;
  color: var(--ink-30);
  font-size: 5.9px;
}

.composer__hint .mono {
  color: var(--ink-40);
  font-size: 6px;
}

.send-button {
  display: flex;
  width: 29px;
  height: 29px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: var(--ink);
  color: #fff8ec;
  transition:
    background-color 150ms ease,
    transform 150ms ease;
}

.send-button:hover {
  background: var(--accent);
}

.send-button:active {
  transform: scale(0.96);
}

.send-button:disabled {
  background: var(--line);
  color: var(--ink-35);
}

.send-button.is-sending {
  background: var(--sage);
}

.composer__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 6px;
  color: var(--ink-30);
  font-size: 6px;
}

.composer__foot > span:first-child {
  display: flex;
  align-items: center;
  gap: 4px;
}

.composer__foot i {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: var(--sage);
}

.composer__foot button {
  display: flex;
  align-items: center;
  gap: 3px;
  color: var(--ink-40);
  font-size: 6.3px;
}

.composer__foot button:hover {
  color: var(--accent-deep);
}

.chat-absent {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
}

@media (max-width: 1280px) {
  .chat-head {
    padding-right: 13px;
    padding-left: 13px;
  }

  .chat-contact__copy p .mono,
  .thread-count {
    display: none;
  }

  .message-scroll {
    padding-right: 13px;
    padding-left: 13px;
  }

  .composer {
    padding-right: 12px;
    padding-left: 12px;
  }

  .composer__hint span:last-child {
    display: none;
  }
}
</style>
