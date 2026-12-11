<script setup lang="ts">
import { computed } from 'vue'
import type { GameMessage, Tenant } from '@/types'
import { highlightSegments } from '@/modules/gameplay/moderation'
import { formatMessageTime, tenantInitial } from '@/modules/gameplay/presenters'
import AppIcon from '../ui/AppIcon.vue'

const props = defineProps<{
  message: GameMessage
  tenant: Tenant | null
  compact?: boolean
}>()

const emit = defineEmits<{ inspectEvidence: [evidenceId: string] }>()

const isLandlord = computed(() => props.message.sender === 'landlord')
const isSystem = computed(() => props.message.sender === 'system')
const isRedacted = computed(
  () => props.message.moderation?.action === 'TRUNCATE' || props.message.moderation?.action === 'BLOCK',
)
const segments = computed(() =>
  isRedacted.value
    ? [{ text: props.message.content, labels: [] }]
    : highlightSegments(props.message.content, props.message.flags),
)
const isSimulated = computed(() => props.message.meta?.simulated === true)
const moderationLabel = computed(() => {
  const action = props.message.moderation?.action
  if (action === 'BLOCK') return '已阻断 · 原文仅证据包可见'
  if (action === 'TRUNCATE') return '已截断 · 原文仅证据包可见'
  if (action === 'FLAG') return '已标记 · 原文保留'
  return ''
})

const kindLabel = computed(() => {
  const labels: Record<string, string> = {
    rent_notice: '收租提醒',
    rent_paid: '收款确认',
    repair_update: '工单进度',
    viewing: '看房预约',
    system: '系统记录',
  }
  return labels[props.message.kind] ?? ''
})

const severityLabel: Record<string, string> = {
  low: '提示',
  medium: '中风险',
  high: '高风险',
}
</script>

<template>
  <div v-if="isSystem" class="system-message">
    <span></span>
    <p>{{ message.content }}</p>
    <time class="mono">{{ formatMessageTime(message.createdAt) }}</time>
  </div>

  <article
    v-else
    class="message"
    :class="{ 'is-landlord': isLandlord, 'is-tenant': !isLandlord, 'is-compact': compact }"
  >
    <div v-if="!isLandlord" class="message__avatar" :style="{ background: tenant?.avatarTone ?? '#E4D7C4' }">
      {{ tenant ? tenantInitial(tenant) : '客' }}
    </div>
    <div v-else class="message__avatar message__avatar--landlord">东</div>

    <div class="message__content">
      <div class="message__meta">
        <strong>{{ isLandlord ? '房东 · 你' : tenant?.name ?? '租客' }}</strong>
        <span v-if="isSimulated" class="simulated-tag">模拟租客</span>
        <span class="message__time mono">{{ formatMessageTime(message.createdAt) }}</span>
      </div>

      <div class="bubble" :class="{ 'is-flagged': message.flags.length }">
        <span v-if="kindLabel" class="kind-tag">{{ kindLabel }}</span>
        <p class="message__text">
          <template v-for="(segment, index) in segments" :key="index">
            <mark
              v-if="segment.severity"
              class="flag-mark"
              :class="`flag-mark--${segment.severity}`"
              :title="segment.labels.join(' / ')"
            >
              {{ segment.text }}
            </mark>
            <span v-else>{{ segment.text }}</span>
          </template>
        </p>
      </div>

      <div v-if="isRedacted" class="moderation-banner">
        <span class="moderation-banner__icon"><AppIcon name="evidence" :size="11" /></span>
        <span class="moderation-banner__copy">
          <strong>{{ moderationLabel }}</strong>
          <small v-if="message.moderation">风险分 {{ Math.round(message.moderation.score) }} / {{ Math.round(message.moderation.blockThreshold) }}</small>
        </span>
        <button
          v-if="message.evidenceId"
          type="button"
          class="moderation-banner__link mono"
          @click="emit('inspectEvidence', message.evidenceId)"
        >
          查看证据
        </button>
      </div>

      <div v-if="message.flags.length" class="flag-report">
        <span class="flag-report__title">
          <AppIcon name="alert" :size="11" />
          {{ isRedacted ? '命中规则 · 原文已封存' : '敏感词检测 · 原文已保留' }}
        </span>
        <span
          v-for="flag in message.flags"
          :key="`${flag.rule}-${flag.start}`"
          class="flag-chip"
          :class="`flag-chip--${flag.severity}`"
          :title="flag.message"
        >
          <i></i>
          {{ flag.label }}
          <em>{{ severityLabel[flag.severity] }}</em>
        </span>
      </div>

      <div v-if="message.delivery" class="delivery" :class="`delivery--${message.delivery}`">
        <span v-if="message.delivery === 'sending'">发送中…</span>
        <span v-else>发送失败 · 记录仍保留在本地</span>
      </div>
    </div>
  </article>
</template>

<style scoped>
.message {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  max-width: 100%;
  animation: message-in 220ms ease both;
}

.message + .message {
  margin-top: 13px;
}

.message.is-compact {
  margin-top: 5px;
}

@keyframes message-in {
  from {
    opacity: 0;
    transform: translateY(3px);
  }
}

.message.is-landlord {
  flex-direction: row-reverse;
}

.message__avatar {
  display: flex;
  width: 28px;
  height: 28px;
  flex: none;
  align-items: center;
  justify-content: center;
  margin-top: 2px;
  border: 1px solid rgba(40, 52, 43, 0.08);
  border-radius: 50%;
  color: rgba(35, 48, 40, 0.76);
  font-family: var(--font-serif);
  font-size: 9px;
  font-weight: 600;
  letter-spacing: -0.04em;
}

.message__avatar--landlord {
  background: var(--ink);
  color: #fff8ec;
  font-family: var(--font-sans);
  font-size: 8px;
  font-weight: 500;
}

.message__content {
  display: flex;
  max-width: min(76%, 560px);
  flex-direction: column;
  align-items: flex-start;
}

.message.is-landlord .message__content {
  align-items: flex-end;
}

.message__meta {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
  padding: 0 1px;
}

.message__meta strong {
  color: var(--ink-50);
  font-size: 7.5px;
  font-weight: 500;
}

.message__time {
  color: var(--ink-30);
  font-size: 6.2px;
}

.simulated-tag {
  padding: 1px 4px;
  border-radius: 3px;
  background: var(--blue-soft);
  color: #3f6a73;
  font-size: 5.8px;
  font-weight: 600;
}

.bubble {
  position: relative;
  max-width: 100%;
  padding: 9px 11px;
  border: 1px solid var(--line-soft);
  border-radius: 4px 12px 12px 12px;
  background: var(--panel-strong);
  box-shadow: 0 2px 8px rgba(38, 48, 41, 0.03);
}

.message.is-landlord .bubble {
  border-color: transparent;
  border-radius: 12px 4px 12px 12px;
  background: #e8efe7;
  box-shadow: none;
}

.bubble.is-flagged {
  border-color: rgba(183, 73, 53, 0.2);
}

.kind-tag {
  display: inline-flex;
  margin-bottom: 6px;
  padding: 2px 5px;
  border-radius: 3px;
  background: var(--panel-muted);
  color: var(--ink-40);
  font-size: 6px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.message.is-landlord .kind-tag {
  background: rgba(93, 123, 104, 0.12);
  color: var(--sage-deep);
}

.message__text {
  margin: 0;
  color: var(--ink-80);
  font-size: 10.5px;
  line-height: 1.72;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.message.is-landlord .message__text {
  color: #2f4036;
}

.flag-mark {
  padding: 0 1px;
  border-radius: 2px;
  color: inherit;
  background: transparent;
  text-decoration: underline;
  text-decoration-thickness: 1.5px;
  text-underline-offset: 3px;
}

.flag-mark--high {
  background: rgba(183, 73, 53, 0.08);
  text-decoration-color: rgba(183, 73, 53, 0.7);
}

.flag-mark--medium {
  background: rgba(195, 138, 49, 0.09);
  text-decoration-color: rgba(195, 138, 49, 0.75);
}

.flag-mark--low {
  text-decoration-color: rgba(79, 125, 135, 0.7);
}

.flag-report {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin-top: 6px;
  padding: 5px 6px;
  border: 1px solid rgba(183, 73, 53, 0.12);
  border-radius: 6px;
  background: rgba(255, 248, 243, 0.78);
}

.moderation-banner {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
  padding: 6px 7px;
  border: 1px solid rgba(183, 73, 53, 0.2);
  border-radius: 7px;
  background:
    linear-gradient(135deg, rgba(255, 241, 233, 0.95), rgba(255, 249, 241, 0.9));
}

.moderation-banner__icon {
  display: flex;
  width: 22px;
  height: 22px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: 5px;
  background: var(--danger-soft);
  color: var(--danger);
}

.moderation-banner__copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.moderation-banner__copy strong {
  color: #9d4c38;
  font-size: 7.2px;
  font-weight: 600;
}

.moderation-banner__copy small {
  color: rgba(157, 76, 56, 0.62);
  font-family: var(--font-mono);
  font-size: 5.8px;
}

.moderation-banner__link {
  flex: none;
  padding: 4px 7px;
  border: 1px solid rgba(183, 73, 53, 0.2);
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.55);
  color: #9d4c38;
  font-size: 6px;
}

.moderation-banner__link:hover {
  background: #fff;
  color: var(--danger);
}

.flag-report__title {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-right: 2px;
  color: #a25944;
  font-size: 6.2px;
  font-weight: 600;
}

.flag-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 5px;
  border-radius: 3px;
  font-size: 5.8px;
  font-weight: 500;
}

.flag-chip i {
  width: 3px;
  height: 3px;
  border-radius: 50%;
}

.flag-chip em {
  font-style: normal;
  opacity: 0.55;
}

.flag-chip--high {
  background: var(--danger-soft);
  color: var(--danger);
}

.flag-chip--high i {
  background: var(--danger);
}

.flag-chip--medium {
  background: var(--amber-soft);
  color: #86601d;
}

.flag-chip--medium i {
  background: var(--amber);
}

.flag-chip--low {
  background: var(--blue-soft);
  color: #3c6971;
}

.flag-chip--low i {
  background: var(--blue);
}

.delivery {
  margin-top: 3px;
  font-size: 6px;
}

.delivery--sending {
  color: var(--ink-30);
}

.delivery--failed {
  color: var(--danger);
}

.system-message {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  margin: 15px auto;
  padding: 5px 9px;
  border: 1px solid var(--line-soft);
  border-radius: 999px;
  background: rgba(255, 253, 247, 0.6);
  color: var(--ink-40);
  font-size: 6.8px;
}

.system-message > span {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: var(--sage);
}

.system-message p {
  margin: 0;
}

.system-message time {
  color: var(--ink-30);
  font-size: 5.8px;
}

@media (max-width: 1280px) {
  .message__content {
    max-width: 82%;
  }
}
</style>
