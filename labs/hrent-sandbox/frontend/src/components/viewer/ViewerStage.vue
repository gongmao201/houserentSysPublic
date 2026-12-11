<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useFloorplanStore } from '@/stores/floorplan'
import { useViewerStore } from '@/stores/viewer'
import { FloorplanViewer, isWebGLAvailable } from '@/engine/viewer3d/SceneViewer'
import { getViewerInstance, setViewerInstance } from '@/engine/viewer3d/viewerRuntime'
import { getDrawingBounds } from '@/engine/floorplan/renderer'
import { openingSpan } from '@/engine/floorplan/geometry'
import type { CameraPresetId, DoorOpenAngle, Floorplan, Point, ViewerPickInfo, WalkPosture, WindowOpenRatio } from '@/types'
import AppIcon from '../ui/AppIcon.vue'

const props = defineProps<{
  time: number
  azimuth: number
  elevation: number
}>()
const emit = defineEmits<{
  walkState: [state: { active: boolean; locked: boolean }]
  walkFocus: [pick: ViewerPickInfo | null]
  walkPosture: [state: { posture: WalkPosture; label: string }]
}>()

const floorplanStore = useFloorplanStore()
const { layout, loadState } = storeToRefs(floorplanStore)
const viewerStore = useViewerStore()
const { floorLevel, roofVisible, wallMode, cameraPreset, cameraNudgeRevision, interactionState, walkPose } = storeToRefs(viewerStore)

const stageRef = ref<HTMLDivElement | null>(null)
const containerRef = ref<HTMLDivElement | null>(null)
// Three.js 实例通过 viewerRuntime 的 WeakMap 挂在宿主元素上，
// 不进入 Vue 组件状态，避免 Devtools 检查时 structuredClone 失败。
function activeViewer(): FloorplanViewer | null {
  return getViewerInstance(containerRef.value)
}
const supported = ref(true)
const ready = ref(false)
const contextLost = ref(false)
const fatalError = ref('')
const walkState = ref<{ active: boolean; locked: boolean }>({ active: false, locked: false })
const highlightedRoomId = ref<string | null>(null)
const menu = ref<{ x: number; y: number; pick: ViewerPickInfo } | null>(null)

const svgModel = computed(() => buildSvgModel(layout.value))
const currentPick = computed(() => menu.value?.pick ?? null)
const menuTitle = computed(() => currentPick.value?.label ?? '')
const menuSubtitle = computed(() => {
  const pick = currentPick.value
  if (!pick) return ''
  if (pick.roomName) return `${pick.roomName} · ${kindLabel(pick.kind)}`
  return kindLabel(pick.kind)
})
const menuOptions = computed<Array<{ label: string; value: string; active: boolean; hint?: string }>>(() => {
  const pick = currentPick.value
  if (!pick) return []
  if (pick.kind === 'door') {
    const current = interactionState.value.doors[pick.objectId] ?? 30
    return [0, 30, 60, 90].map((angle) => ({
      label: `${angle}°`,
      value: String(angle),
      active: current === angle,
      hint: angle === 0 ? '关闭' : angle === 90 ? '全开' : angle === 30 ? '微开' : '半开',
    }))
  }
  if (pick.kind === 'window') {
    const current = interactionState.value.windows[pick.objectId] ?? 0
    return [0, 45, 90].map((angle) => ({
      label: `${angle}°`,
      value: String(angle),
      active: current === angle,
      hint: angle === 0 ? '关闭' : angle === 90 ? '全开' : '半开',
    }))
  }
  if (pick.kind === 'tv') {
    const on = interactionState.value.tvs[pick.objectId] ?? false
    return [
      { label: '开启', value: 'on', active: on },
      { label: '关闭', value: 'off', active: !on },
    ]
  }
  if (pick.kind === 'light') {
    const on = interactionState.value.lights[pick.objectId] ?? true
    return [
      { label: '开启', value: 'on', active: on },
      { label: '关闭', value: 'off', active: !on },
    ]
  }
  if (pick.kind === 'stove') {
    const on = interactionState.value.stoves[pick.objectId] ?? false
    return [
      { label: '点火', value: 'on', active: on },
      { label: '熄火', value: 'off', active: !on },
    ]
  }
  if (pick.kind === 'fridge') {
    const on = interactionState.value.fridges[pick.objectId] ?? false
    return [
      { label: '开门', value: 'on', active: on },
      { label: '关门', value: 'off', active: !on },
    ]
  }
  if (pick.kind === 'washer') {
    const on = interactionState.value.washers[pick.objectId] ?? false
    return [
      { label: '启动', value: 'on', active: on },
      { label: '停机', value: 'off', active: !on },
    ]
  }
  if (pick.kind === 'seat' || pick.kind === 'bed') {
    return [{ label: pick.kind === 'seat' ? '坐下' : '睡觉', value: 'info', active: true, hint: '漫游中按 E' }]
  }
  const on = interactionState.value.faucets[pick.objectId] ?? false
  return [
    { label: '开水', value: 'on', active: on },
    { label: '关水', value: 'off', active: !on },
  ]
})

function kindLabel(kind: ViewerPickInfo['kind']): string {
  return {
    door: '门扇开合',
    window: '窗户开合',
    tv: '电视屏幕',
    light: '室内光源',
    stove: '灶台点火',
    faucet: '水龙头',
    seat: '可坐家具',
    bed: '床位',
    fridge: '冰箱',
    washer: '洗衣机',
  }[kind]
}

function buildSvgModel(plan: Floorplan) {
  const bounds = getDrawingBounds(plan)
  const pad = 50
  const x = bounds.minX - pad
  const y = bounds.minY - pad
  const width = Math.max(100, bounds.maxX - bounds.minX + pad * 2)
  const height = Math.max(100, bounds.maxY - bounds.minY + pad * 2)
  const doors = plan.doors
    .map((door) => {
      const wall = plan.walls.find((candidate) => candidate.id === door.wallId)
      if (!wall) return null
      const span = openingSpan(wall, door)
      return { id: door.id, start: span.start, end: span.end }
    })
    .filter((door): door is { id: string; start: Point; end: Point } => Boolean(door))
  return { x, y, width, height, doors }
}

function instantiate(): void {
  const host = containerRef.value
  if (!host) return
  if (!isWebGLAvailable()) {
    supported.value = false
    return
  }
  viewerStore.syncWithPlan(toRaw(layout.value))
  try {
    const instance = new FloorplanViewer(host, toRaw(layout.value), {
      onContextLost: () => {
        contextLost.value = true
      },
      onContextRestored: () => {
        contextLost.value = false
      },
      onContextMenu: (pick, clientX, clientY) => showContextMenu(pick, clientX, clientY),
      onWalkStateChange: (state) => {
        walkState.value = state
        emit('walkState', state)
      },
      onWalkPoseChange: (pose) => viewerStore.setWalkPose(pose),
      onWalkFocusChange: (pick) => emit('walkFocus', pick),
      onWalkPostureChange: (state) => emit('walkPosture', state),
      onWalkInteract: (pick) => {
        if (pick.kind === 'door') {
          const current = interactionState.value.doors[pick.objectId] ?? 30
          viewerStore.setDoorAngle(pick.objectId, current > 0 ? 0 : 90)
        } else if (pick.kind === 'window') {
          const current = interactionState.value.windows[pick.objectId] ?? 0
          viewerStore.setWindowOpen(pick.objectId, current > 0 ? 0 : 90)
        } else if (pick.kind === 'tv') {
          viewerStore.toggleTv(pick.objectId)
        } else if (pick.kind === 'light') {
          viewerStore.toggleLight(pick.objectId)
        } else if (pick.kind === 'stove') {
          viewerStore.toggleStove(pick.objectId)
        } else if (pick.kind === 'faucet') {
          viewerStore.toggleFaucet(pick.objectId)
        } else if (pick.kind === 'fridge') {
          viewerStore.toggleFridge(pick.objectId)
        } else if (pick.kind === 'washer') {
          viewerStore.toggleWasher(pick.objectId)
        }
      },
    })
    setViewerInstance(host, instance)
    instance.setWalkPose(walkPose.value)
    instance.setFloorLevel(floorLevel.value)
    instance.setRoofVisible(roofVisible.value)
    instance.setWallMode(wallMode.value)
    instance.applyCameraPreset(cameraPreset.value)
    instance.applyInteractions(interactionState.value)
    instance.setLighting({ time: props.time, azimuth: props.azimuth, elevation: props.elevation })
    ready.value = true
  } catch (cause) {
    supported.value = false
    fatalError.value = cause instanceof Error ? cause.message : 'WebGL 初始化失败'
  }
}

function reload3D(): void {
  const host = containerRef.value
  getViewerInstance(host)?.dispose()
  setViewerInstance(host, null)
  contextLost.value = false
  ready.value = false
  fatalError.value = ''
  supported.value = true
  menu.value = null
  nextTick(instantiate)
}

function resetCamera(): void {
  viewerStore.setCameraPreset('birdseye')
  activeViewer()?.applyCameraPreset('birdseye')
}

function standUp(): void {
  activeViewer()?.standUpFromFurniture()
}

function setPreset(preset: CameraPresetId): void {
  viewerStore.setCameraPreset(preset)
  activeViewer()?.applyCameraPreset(preset)
}

function nudgeCamera(direction: 'left' | 'right' | 'up' | 'down' | 'forward' | 'back'): void {
  viewerStore.nudgeCamera(direction)
}

function rotateCamera(direction: 'left' | 'right'): void {
  activeViewer()?.rotateCamera(direction)
}

function zoomCamera(factor: number): void {
  activeViewer()?.zoomCamera(factor)
}

function topView(): void {
  activeViewer()?.topView()
}

function focusRoom(roomId: string, keepWalk = false, label = '', functionLabel = ''): void {
  const viewer = activeViewer()
  viewer?.focusRoom(roomId, keepWalk, label, functionLabel)
  highlightedRoomId.value = viewer?.getHighlightedRoomId() ?? null
}

function captureSnapshot(): string | null {
  return activeViewer()?.captureSnapshot() ?? null
}

function showContextMenu(pick: ViewerPickInfo | null, clientX: number, clientY: number): void {
  if (!pick) {
    menu.value = null
    return
  }
  const stage = stageRef.value
  if (!stage) return
  const rect = stage.getBoundingClientRect()
  const localX = clientX - rect.left
  const localY = clientY - rect.top
  const menuWidth = 224
  const menuHeight = pick.kind === 'door' || pick.kind === 'window' ? 248 : 190
  menu.value = {
    pick,
    x: Math.max(10, Math.min(localX, rect.width - menuWidth - 10)),
    y: Math.max(10, Math.min(localY, rect.height - menuHeight - 10)),
  }
}

function closeContextMenu(): void {
  menu.value = null
}

function onWindowPointerDown(event: PointerEvent): void {
  if (!menu.value) return
  const target = event.target as HTMLElement | null
  if (target?.closest('.object-context-menu')) return
  closeContextMenu()
}

function applyMenuChoice(value: string): void {
  const pick = currentPick.value
  if (!pick) return
  if (pick.kind === 'door') {
    viewerStore.setDoorAngle(pick.objectId, Number(value) as DoorOpenAngle)
  } else if (pick.kind === 'window') {
    viewerStore.setWindowOpen(pick.objectId, Number(value) as WindowOpenRatio)
  } else if (pick.kind === 'tv') {
    viewerStore.setTvPower(pick.objectId, value === 'on')
  } else if (pick.kind === 'light') {
    viewerStore.setLightPower(pick.objectId, value === 'on')
  } else if (pick.kind === 'stove') {
    viewerStore.setStovePower(pick.objectId, value === 'on')
  } else if (pick.kind === 'faucet') {
    viewerStore.setFaucetPower(pick.objectId, value === 'on')
  } else if (pick.kind === 'fridge') {
    viewerStore.setFridgeOpen(pick.objectId, value === 'on')
  } else if (pick.kind === 'washer') {
    viewerStore.setWasherRunning(pick.objectId, value === 'on')
  }
  closeContextMenu()
}

watch(
  () => [props.time, props.azimuth, props.elevation] as const,
  ([time, azimuth, elevation]) => {
    activeViewer()?.setLighting({ time, azimuth, elevation })
  },
)

watch(
  layout,
  (plan) => {
    const rawPlan = toRaw(plan)
    viewerStore.syncWithPlan(rawPlan)
    const instance = activeViewer()
    if (!instance) return
    instance.rebuild(rawPlan)
    instance.applyInteractions(interactionState.value)
    instance.setLighting({ time: props.time, azimuth: props.azimuth, elevation: props.elevation })
  },
  { deep: true },
)

watch(
  interactionState,
  (state) => {
    activeViewer()?.applyInteractions(state)
  },
  { deep: true },
)

watch(floorLevel, (level) => activeViewer()?.setFloorLevel(level))
watch(roofVisible, (visible) => activeViewer()?.setRoofVisible(visible))
watch(wallMode, (mode) => activeViewer()?.setWallMode(mode))
watch(cameraPreset, (preset) => activeViewer()?.applyCameraPreset(preset))
watch(cameraNudgeRevision, () => activeViewer()?.nudgeCamera(viewerStore.lastNudge))

defineExpose({
  resetCamera,
  reload3D,
  nudgeCamera,
  rotateCamera,
  zoomCamera,
  topView,
  setPreset,
  focusRoom,
  captureSnapshot,
  standUp,
  walkState,
})

function waitForLayoutReady(): Promise<void> {
  if (loadState.value === 'ready' || loadState.value === 'missing' || loadState.value === 'error') {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    const stop = watch(
      loadState,
      (state) => {
        if (state === 'ready' || state === 'missing' || state === 'error') {
          stop()
          resolve()
        }
      },
      { immediate: true },
    )
    window.setTimeout(() => {
      stop()
      resolve()
    }, 8000)
  })
}

onMounted(async () => {
  supported.value = isWebGLAvailable()
  window.addEventListener('pointerdown', onWindowPointerDown)
  window.addEventListener('keydown', onKeydown)
  if (!supported.value) return
  await nextTick()
  // Avoid hydrating viewer state from the placeholder seed layout before the
  // server version arrives; otherwise a v10 cache looks stale against a v1 seed.
  await waitForLayoutReady()
  instantiate()
})

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') closeContextMenu()
}

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', onWindowPointerDown)
  window.removeEventListener('keydown', onKeydown)
  const host = containerRef.value
  getViewerInstance(host)?.dispose()
  setViewerInstance(host, null)
})
</script>

<template>
  <div ref="stageRef" class="scene-stage" :data-focused-room="highlightedRoomId ?? ''">
    <div ref="containerRef" class="scene-stage__canvas" :class="{ 'is-hidden': !supported || !ready }"></div>

    <div v-if="!ready && supported && !fatalError" class="scene-loading">
      <span></span>
      <p>正在装配空间与光照</p>
    </div>

    <div v-if="!supported || fatalError" class="webgl-fallback">
      <div class="fallback-blueprint" aria-hidden="true">
        <svg :viewBox="`${svgModel.x} ${svgModel.y} ${svgModel.width} ${svgModel.height}`">
          <defs>
            <pattern id="fallback-grid" width="50" height="50" patternUnits="userSpaceOnUse">
              <path d="M50 0H0V50" fill="none" stroke="rgba(52,70,59,.08)" stroke-width="2" />
            </pattern>
          </defs>
          <rect :x="svgModel.x" :y="svgModel.y" :width="svgModel.width" :height="svgModel.height" fill="#f5f1e6" />
          <rect :x="svgModel.x" :y="svgModel.y" :width="svgModel.width" :height="svgModel.height" fill="url(#fallback-grid)" />
          <rect
            v-for="room in layout.rooms"
            :key="room.id"
            :x="room.x"
            :y="room.y"
            :width="room.width"
            :height="room.height"
            :fill="room.color"
            stroke="#35453b"
            stroke-width="10"
          />
          <line
            v-for="door in svgModel.doors"
            :key="door?.id"
            :x1="door?.start.x"
            :y1="door?.start.y"
            :x2="door?.end.x"
            :y2="door?.end.y"
            stroke="#b95838"
            stroke-width="20"
          />
          <text
            v-for="room in layout.rooms"
            :key="`${room.id}-label`"
            :x="room.x + room.width / 2"
            :y="room.y + room.height / 2"
            text-anchor="middle"
            fill="#26342c"
            font-size="36"
            font-family="sans-serif"
            font-weight="600"
          >
            {{ room.name }}
          </text>
        </svg>
      </div>
      <div class="fallback-card">
        <span class="fallback-card__icon"><AppIcon name="alert" :size="20" /></span>
        <span class="fallback-card__eyebrow mono">RENDERER FALLBACK</span>
        <h3>当前环境未启用 WebGL</h3>
        <p>
          已切换为平面投影预览。升级显卡驱动、启用浏览器硬件加速，或更换支持 WebGL 2 的浏览器后再试。
        </p>
        <p v-if="fatalError" class="fallback-card__error mono">{{ fatalError }}</p>
        <button type="button" class="btn btn--small" @click="reload3D">
          <AppIcon name="refresh" :size="13" />
          重试 WebGL
        </button>
      </div>
    </div>

    <Transition name="fade">
      <div v-if="contextLost" class="context-lost">
        <span class="context-lost__icon"><AppIcon name="alert" :size="18" /></span>
        <div>
          <strong>WebGL 上下文已丢失</strong>
          <p>场景渲染已暂停，图纸与业务数据不受影响。</p>
        </div>
        <button type="button" class="btn btn--small" @click="reload3D">重新装配 3D</button>
      </div>
    </Transition>

    <div
      v-if="menu"
      class="object-context-menu"
      :style="{ left: `${menu.x}px`, top: `${menu.y}px` }"
      role="menu"
      @pointerdown.stop
    >
        <div class="object-context-menu__head">
          <span class="object-context-menu__icon">
            <AppIcon :name="menu.pick.kind === 'light' ? 'lamp' : menu.pick.kind === 'tv' ? 'tv' : menu.pick.kind === 'door' ? 'door' : menu.pick.kind === 'window' ? 'window' : menu.pick.kind === 'stove' ? 'stove' : 'sink'" :size="15" />
          </span>
          <div>
            <strong>{{ menuTitle }}</strong>
            <small>{{ menuSubtitle }}</small>
          </div>
          <button type="button" class="object-context-menu__close" aria-label="关闭互动菜单" @click="closeContextMenu">
            <AppIcon name="close" :size="13" />
          </button>
        </div>
        <div class="object-context-menu__options">
          <button
            v-for="option in menuOptions"
            :key="option.value"
            type="button"
            class="object-context-menu__option"
            :class="{ 'is-active': option.active }"
            role="menuitem"
            @click="applyMenuChoice(option.value)"
          >
            <span>{{ option.label }}</span>
            <small v-if="option.hint">{{ option.hint }}</small>
            <AppIcon v-if="option.active" name="check" :size="12" />
          </button>
        </div>
        <p class="object-context-menu__hint">状态已同步到 Pinia · 右键其他物体继续操作</p>
      </div>

    <div v-if="!walkState.active" class="stage-hint mono">
      <span class="stage-hint__dot"></span>
      左键旋转 · 中键平移 · Q/E 旋转 · Z/X 缩放 · Home/End 墙体
    </div>
    <div class="stage-grain" aria-hidden="true"></div>
  </div>
</template>

<style scoped>
.scene-stage {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background:
    radial-gradient(circle at 50% 18%, rgba(255, 249, 231, 0.7), transparent 45%),
    linear-gradient(180deg, #dce7e1 0%, #eee7d7 100%);
}

.scene-stage__canvas {
  position: absolute;
  inset: 0;
}

.scene-stage__canvas.is-hidden {
  opacity: 0;
}

.stage-hint {
  position: absolute;
  z-index: 4;
  right: 17px;
  bottom: 16px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 9px;
  border: 1px solid rgba(45, 58, 50, 0.1);
  border-radius: 7px;
  background: rgba(255, 253, 246, 0.86);
  color: var(--ink-45);
  font-size: 6.5px;
  pointer-events: none;
  backdrop-filter: blur(8px);
}

.stage-hint__dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--accent);
}

.object-context-menu {
  position: absolute;
  z-index: 12;
  width: 224px;
  padding: 9px;
  border: 1px solid rgba(42, 56, 47, 0.14);
  border-radius: 11px;
  background: rgba(255, 253, 246, 0.98);
  box-shadow: 0 20px 55px rgba(27, 39, 32, 0.22);
  backdrop-filter: blur(16px);
}

.object-context-menu__head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 3px 8px;
  border-bottom: 1px solid var(--line-soft);
}

.object-context-menu__icon {
  display: flex;
  width: 26px;
  height: 26px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  background: var(--accent-pale);
  color: var(--accent);
}

.object-context-menu__head > div {
  min-width: 0;
  flex: 1;
}

.object-context-menu__head strong {
  display: block;
  overflow: hidden;
  color: var(--ink);
  font-size: 9px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.object-context-menu__head small {
  display: block;
  margin-top: 2px;
  color: var(--ink-40);
  font-size: 7px;
}

.object-context-menu__close {
  display: flex;
  width: 22px;
  height: 22px;
  align-items: center;
  justify-content: center;
  border-radius: 5px;
  color: var(--ink-35);
}

.object-context-menu__close:hover {
  background: var(--panel-muted);
  color: var(--ink);
}

.object-context-menu__options {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding-top: 7px;
}

.object-context-menu__option {
  display: flex;
  min-height: 29px;
  align-items: center;
  gap: 7px;
  padding: 0 8px;
  border-radius: 6px;
  color: var(--ink-60);
  font-family: var(--font-mono);
  font-size: 8.5px;
  text-align: left;
}

.object-context-menu__option span {
  min-width: 42px;
}

.object-context-menu__option small {
  flex: 1;
  color: var(--ink-35);
  font-family: var(--font-sans);
  font-size: 7px;
}

.object-context-menu__option:hover {
  background: var(--panel-muted);
  color: var(--ink);
}

.object-context-menu__option.is-active {
  background: var(--accent-pale);
  color: var(--accent);
}

.object-context-menu__option.is-active small {
  color: rgba(231, 97, 63, 0.7);
}

.object-context-menu__hint {
  margin: 7px 3px 0;
  color: var(--ink-30);
  font-size: 6.5px;
  line-height: 1.5;
}

.stage-grain {
  position: absolute;
  z-index: 2;
  inset: 0;
  pointer-events: none;
  background-image: url("data:image/svg+xml,%3Csvg width='100' height='100' viewBox='0 0 100 100' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100' height='100' filter='url(%23n)' opacity='.035'/%3E%3C/svg%3E");
  mix-blend-mode: soft-light;
}

.scene-loading {
  position: absolute;
  z-index: 4;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  background: rgba(239, 236, 225, 0.76);
  color: var(--ink-50);
  font-family: var(--font-mono);
  font-size: 8px;
  letter-spacing: 0.08em;
  backdrop-filter: blur(4px);
}

.scene-loading span {
  width: 21px;
  height: 21px;
  border: 1.5px solid rgba(54, 74, 62, 0.15);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.webgl-fallback {
  position: absolute;
  z-index: 5;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 28px;
}

.fallback-blueprint {
  position: absolute;
  inset: 30px;
  opacity: 0.55;
  filter: blur(1px);
}

.fallback-blueprint svg {
  width: 100%;
  height: 100%;
}

.fallback-card {
  position: relative;
  width: min(350px, 100%);
  padding: 24px;
  border: 1px solid rgba(50, 65, 56, 0.13);
  border-radius: 16px;
  background: rgba(255, 253, 246, 0.92);
  box-shadow: 0 26px 80px rgba(35, 47, 40, 0.14);
  text-align: center;
  backdrop-filter: blur(15px);
}

.fallback-card__icon {
  display: flex;
  width: 40px;
  height: 40px;
  align-items: center;
  justify-content: center;
  margin: 0 auto 12px;
  border-radius: 50%;
  background: var(--amber-soft);
  color: #94691f;
}

.fallback-card__eyebrow {
  color: var(--ink-40);
  font-size: 7px;
  font-weight: 600;
  letter-spacing: 0.1em;
}

.fallback-card h3 {
  margin: 8px 0 0;
  color: var(--ink);
  font-size: 19px;
  font-weight: 500;
  letter-spacing: -0.03em;
}

.fallback-card p {
  margin: 8px 0 13px;
  color: var(--ink-55);
  font-size: 10px;
  line-height: 1.7;
}

.fallback-card__error {
  color: var(--danger);
  font-size: 8px;
  word-break: break-word;
}

.fallback-card .btn {
  padding: 0 12px;
}

.context-lost {
  position: absolute;
  z-index: 8;
  top: 18px;
  left: 50%;
  display: flex;
  min-width: min(440px, calc(100% - 36px));
  align-items: center;
  gap: 10px;
  padding: 11px 12px;
  border: 1px solid rgba(183, 73, 53, 0.15);
  border-radius: 11px;
  background: rgba(255, 250, 242, 0.94);
  box-shadow: 0 16px 40px rgba(58, 41, 32, 0.14);
  transform: translateX(-50%);
  backdrop-filter: blur(12px);
}

.context-lost__icon {
  display: flex;
  width: 31px;
  height: 31px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--danger-soft);
  color: var(--danger);
}

.context-lost > div {
  min-width: 0;
  flex: 1;
}

.context-lost strong {
  display: block;
  font-size: 10px;
  font-weight: 600;
}

.context-lost p {
  margin: 2px 0 0;
  color: var(--ink-50);
  font-size: 8.5px;
}

@media (max-width: 760px) {
  .webgl-fallback {
    padding: 16px;
  }

  .object-context-menu {
    width: 208px;
  }

  .stage-hint {
    display: none;
  }
}
</style>
