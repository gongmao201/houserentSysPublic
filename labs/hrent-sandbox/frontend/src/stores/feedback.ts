import { ref } from 'vue'
import { defineStore } from 'pinia'

export type FeedbackTone = 'success' | 'warning' | 'error' | 'info'

export interface FeedbackToast {
  id: string
  tone: FeedbackTone
  title: string
  message: string
  detail?: string
  at: number
}

const STORAGE_KEY = 'landlord-sandbox:feedbackMuted'
const TONES: Record<FeedbackTone, Array<{ frequency: number; duration: number; delay: number }>> = {
  success: [
    { frequency: 660, duration: 0.08, delay: 0 },
    { frequency: 880, duration: 0.1, delay: 0.08 },
  ],
  info: [{ frequency: 520, duration: 0.08, delay: 0 }],
  warning: [
    { frequency: 420, duration: 0.09, delay: 0 },
    { frequency: 330, duration: 0.12, delay: 0.08 },
  ],
  error: [
    { frequency: 240, duration: 0.12, delay: 0 },
    { frequency: 180, duration: 0.16, delay: 0.1 },
  ],
}

export const useFeedbackStore = defineStore('feedback', () => {
  const toasts = ref<FeedbackToast[]>([])
  const muted = ref(globalThis.localStorage?.getItem(STORAGE_KEY) === 'on')
  let audioContext: AudioContext | null = null

  function ensureAudio(): AudioContext | null {
    if (muted.value) return null
    const Ctor = globalThis.AudioContext
    if (!Ctor) return null
    if (!audioContext) audioContext = new Ctor()
    if (audioContext.state === 'suspended') void audioContext.resume()
    return audioContext
  }

  function playTone(tone: FeedbackTone): void {
    const context = ensureAudio()
    if (!context) return
    const start = context.currentTime
    for (const note of TONES[tone]) {
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = tone === 'error' ? 'triangle' : 'sine'
      oscillator.frequency.value = note.frequency
      gain.gain.setValueAtTime(0.0001, start + note.delay)
      gain.gain.exponentialRampToValueAtTime(0.035, start + note.delay + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.delay + note.duration)
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start(start + note.delay)
      oscillator.stop(start + note.delay + note.duration + 0.02)
    }
  }

  function notify(input: Omit<FeedbackToast, 'id' | 'at'>): string {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    toasts.value.push({ ...input, id, at: Date.now() })
    if (toasts.value.length > 4) toasts.value.splice(0, toasts.value.length - 4)
    playTone(input.tone)
    window.setTimeout(() => dismiss(id), input.tone === 'error' ? 7200 : 4400)
    return id
  }

  function dismiss(id: string): void {
    toasts.value = toasts.value.filter((toast) => toast.id !== id)
  }

  function toggleMute(): void {
    muted.value = !muted.value
    globalThis.localStorage?.setItem(STORAGE_KEY, muted.value ? 'on' : 'off')
    if (!muted.value) playTone('info')
  }

  return { toasts, muted, notify, dismiss, toggleMute, playTone }
})
