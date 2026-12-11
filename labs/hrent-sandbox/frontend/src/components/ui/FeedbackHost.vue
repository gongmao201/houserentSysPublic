<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { useFeedbackStore } from '@/stores/feedback'
import AppIcon from './AppIcon.vue'

const feedback = useFeedbackStore()
const { toasts, muted } = storeToRefs(feedback)

const ICONS: Record<string, string> = {
  success: 'check',
  warning: 'alert',
  error: 'alert',
  info: 'spark',
}
</script>

<template>
  <Teleport to="body">
    <div class="feedback-host" aria-live="polite">
      <TransitionGroup name="feedback">
        <article
          v-for="toast in toasts"
          :key="toast.id"
          class="feedback-toast"
          :class="`feedback-toast--${toast.tone}`"
        >
          <span class="feedback-toast__icon"><AppIcon :name="ICONS[toast.tone] ?? 'spark'" :size="14" /></span>
          <div class="feedback-toast__copy">
            <strong>{{ toast.title }}</strong>
            <p>{{ toast.message }}</p>
            <small v-if="toast.detail" class="mono">{{ toast.detail }}</small>
          </div>
          <button type="button" aria-label="关闭提示" @click="feedback.dismiss(toast.id)">
            <AppIcon name="close" :size="10" />
          </button>
        </article>
      </TransitionGroup>
      <button type="button" class="mute-chip" :aria-pressed="muted" @click="feedback.toggleMute()">
        {{ muted ? '声音 关' : '声音 开' }}
      </button>
    </div>
  </Teleport>
</template>

<style scoped>
.feedback-host {
  position: fixed;
  z-index: 120;
  right: 18px;
  bottom: 18px;
  display: flex;
  width: min(330px, calc(100vw - 36px));
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  pointer-events: none;
}

.feedback-toast {
  display: flex;
  width: 100%;
  align-items: flex-start;
  gap: 9px;
  padding: 10px 10px 10px 11px;
  border: 1px solid rgba(40, 54, 45, 0.14);
  border-radius: 12px;
  background: rgba(250, 248, 241, 0.96);
  box-shadow: 0 14px 34px rgba(35, 47, 39, 0.16);
  pointer-events: auto;
  backdrop-filter: blur(16px);
}

.feedback-toast--success {
  border-color: rgba(79, 120, 92, 0.28);
}

.feedback-toast--warning {
  border-color: rgba(176, 124, 45, 0.32);
}

.feedback-toast--error {
  border-color: rgba(183, 73, 53, 0.3);
  background: #fbf0ea;
}

.feedback-toast__icon {
  display: flex;
  width: 24px;
  height: 24px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: rgba(93, 123, 104, 0.14);
  color: #4a6b57;
}

.feedback-toast--warning .feedback-toast__icon {
  background: rgba(176, 124, 45, 0.14);
  color: #94651e;
}

.feedback-toast--error .feedback-toast__icon {
  background: rgba(183, 73, 53, 0.12);
  color: #9e4b39;
}

.feedback-toast__copy {
  min-width: 0;
  flex: 1;
}

.feedback-toast__copy strong {
  display: block;
  color: var(--ink-80);
  font-size: 10px;
  font-weight: 650;
}

.feedback-toast__copy p {
  margin: 3px 0 0;
  color: var(--ink-60);
  font-size: 9px;
  line-height: 1.55;
}

.feedback-toast__copy small {
  display: block;
  margin-top: 4px;
  color: var(--ink-40);
  font-size: 7px;
  letter-spacing: 0.04em;
}

.feedback-toast > button {
  display: flex;
  padding: 2px;
  color: var(--ink-30);
}

.mute-chip {
  padding: 5px 8px;
  border: 1px solid var(--line);
  border-radius: 99px;
  background: rgba(250, 248, 241, 0.8);
  color: var(--ink-45);
  font-size: 7px;
  pointer-events: auto;
}

.feedback-enter-active,
.feedback-leave-active {
  transition: opacity 180ms ease, transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.feedback-enter-from,
.feedback-leave-to {
  opacity: 0;
  transform: translateY(8px) scale(0.98);
}
</style>
