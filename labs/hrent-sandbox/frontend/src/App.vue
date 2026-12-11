<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import AppSidebar from '@/components/ui/AppSidebar.vue'
import FloorplanView from '@/views/FloorplanView.vue'
import FeedbackHost from '@/components/ui/FeedbackHost.vue'
import ProbeDock from '@/components/lab/ProbeDock.vue'
import { useFloorplanStore } from '@/stores/floorplan'
import { useGameplayStore } from '@/stores/gameplay'
import { useOperationsStore } from '@/stores/operations'
import { useLabStore } from '@/stores/lab'
import type { ViewId } from '@/types'

// The 3D stage carries Three.js and the whole scene builder, so it stays out
// of the first-load bundle; the 2D workshop opens instantly without it.
const Viewer3DView = defineAsyncComponent(() => import('@/views/Viewer3DView.vue'))
const GameplayView = defineAsyncComponent(() => import('@/views/GameplayView.vue'))

const floorplan = useFloorplanStore()
const gameplay = useGameplayStore()
const operations = useOperationsStore()
const lab = useLabStore()
const { loading: floorplanLoading } = storeToRefs(floorplan)
const { loadingRoster, initialized } = storeToRefs(gameplay)

const views = {
  floorplan: FloorplanView,
  viewer: Viewer3DView,
  gameplay: GameplayView,
} as const

const validViews: ViewId[] = ['floorplan', 'viewer', 'gameplay']

function readView(): ViewId {
  const raw = globalThis.location?.hash.replace(/^#\/?/, '') ?? ''
  const view = raw.split('?')[0]
  return validViews.includes(view as ViewId) ? (view as ViewId) : 'floorplan'
}

const activeView = ref<ViewId>(readView())
const currentView = computed(() => views[activeView.value])
const booting = computed(() => floorplanLoading.value || (!initialized.value && loadingRoster.value))

function navigate(view: ViewId): void {
  if (!validViews.includes(view)) return
  if (activeView.value !== view) lab.action('view.changed', { from: activeView.value, to: view })
  activeView.value = view
  if (globalThis.location.hash !== `#/${view}`) {
    globalThis.history.replaceState(null, '', `#/${view}`)
  }
  window.scrollTo({ top: 0 })
}

function onHashChange(): void {
  activeView.value = readView()
}

onMounted(async () => {
  globalThis.addEventListener('hashchange', onHashChange)
  await Promise.allSettled([floorplan.load(), gameplay.initialize(), operations.load()])
})

onBeforeUnmount(() => {
  globalThis.removeEventListener('hashchange', onHashChange)
})
</script>

<template>
  <div class="app-shell">
    <AppSidebar :active="activeView" @navigate="navigate" />

    <main class="app-main">
      <div class="app-main__texture" aria-hidden="true"></div>
      <div class="app-main__glow app-main__glow--warm" aria-hidden="true"></div>
      <div class="app-main__glow app-main__glow--cool" aria-hidden="true"></div>

      <div class="boot-line" :class="{ 'is-active': booting }" aria-hidden="true"></div>

      <Transition name="view" mode="out-in">
        <component :is="currentView" :key="activeView" class="view-stage" @navigate="navigate" />
      </Transition>
      <ProbeDock />
    </main>

    <FeedbackHost />
  </div>
</template>

<style scoped>
.app-shell {
  display: grid;
  width: 100%;
  height: 100vh;
  grid-template-columns: 246px minmax(0, 1fr);
  overflow: hidden;
  background: var(--paper);
}

.app-main {
  position: relative;
  min-width: 0;
  height: 100vh;
  overflow: hidden;
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.35), transparent 22%),
    var(--paper);
}

.app-main__texture {
  position: absolute;
  z-index: 0;
  inset: 0;
  opacity: 0.5;
  background-image: url("data:image/svg+xml,%3Csvg width='120' height='120' viewBox='0 0 120 120' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.82' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23n)' opacity='.025'/%3E%3C/svg%3E");
  pointer-events: none;
}

.app-main__glow {
  position: absolute;
  z-index: 0;
  border-radius: 50%;
  filter: blur(4px);
  pointer-events: none;
}

.app-main__glow--warm {
  top: -220px;
  right: -130px;
  width: 560px;
  height: 460px;
  background: radial-gradient(circle, rgba(226, 179, 132, 0.14), transparent 68%);
}

.app-main__glow--cool {
  bottom: -280px;
  left: 8%;
  width: 680px;
  height: 520px;
  background: radial-gradient(circle, rgba(93, 123, 104, 0.12), transparent 66%);
}

.boot-line {
  position: absolute;
  z-index: 20;
  top: 0;
  right: 0;
  left: 0;
  height: 2px;
  overflow: hidden;
  opacity: 0;
  pointer-events: none;
  transition: opacity 180ms ease;
}

.boot-line.is-active {
  opacity: 1;
}

.boot-line::after {
  display: block;
  width: 38%;
  height: 100%;
  background: linear-gradient(90deg, transparent, var(--accent), transparent);
  animation: boot-scan 1.1s ease-in-out infinite;
  content: "";
}

@keyframes boot-scan {
  from {
    transform: translateX(-110%);
  }
  to {
    transform: translateX(360%);
  }
}

.view-stage {
  position: relative;
  z-index: 1;
  width: 100%;
  height: 100%;
}

.view-enter-active,
.view-leave-active {
  transition:
    opacity 210ms ease,
    transform 260ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

.view-enter-from {
  opacity: 0;
  transform: translateY(7px);
}

.view-leave-to {
  opacity: 0;
  transform: translateY(-3px);
}

@media (max-width: 1180px) {
  .app-shell {
    grid-template-columns: 218px minmax(0, 1fr);
  }
}

@media (max-width: 900px) {
  .app-shell {
    grid-template-columns: 72px minmax(0, 1fr);
  }
}

@media (max-height: 700px) {
  .app-main {
    overflow-y: auto;
  }
}
</style>

<style>
/* Pointer-locked first-person mode: collapse the dashboard chrome so the room
   fills the window, closer to Minecraft's full-screen survival view. */
body.walk-immersive .app-shell {
  grid-template-columns: minmax(0, 1fr);
}

body.walk-immersive .app-sidebar,
body.walk-immersive .sidebar {
  display: none;
}

body.walk-immersive .viewer-view {
  gap: 0;
  padding: 0;
}

body.walk-immersive .viewer-view > .page-header {
  display: none;
}

body.walk-immersive .viewer-workspace {
  border-radius: 0;
}

body.walk-immersive .app-main__texture,
body.walk-immersive .app-main__glow {
  display: none;
}
</style>
