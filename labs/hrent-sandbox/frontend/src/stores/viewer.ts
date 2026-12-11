import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import type {
  CameraPresetId,
  DoorOpenAngle,
  FloorLevel,
  Floorplan,
  SceneInteractionState,
  WalkPose,
  WallDisplayMode,
  WindowOpenRatio,
} from '@/types'
import { emptyInteractionState } from '@/engine/viewer3d/SceneViewer'
import { isWalkPose } from '@/engine/viewer3d/firstPerson'
import { floorSunProfile } from '@/engine/viewer3d/sunlight'

const STORAGE_PREFIX = 'landlord-sandbox:viewer:'
export const VIEWER_SCHEMA_VERSION = 4
const CAMERA_PRESETS: CameraPresetId[] = ['birdseye', 'entry', 'living', 'bedroom', 'walkthrough']
const WALL_MODES: WallDisplayMode[] = ['full', 'cutaway', 'down']

interface StoredViewerState {
  schemaVersion: number
  layoutVersion: number
  floorLevel: FloorLevel
  roofVisible: boolean
  wallMode: WallDisplayMode
  cameraPreset: CameraPresetId
  interactionState: SceneInteractionState
  walkPose: WalkPose | null
}

/**
 * Persisted viewer state is only trusted when both the storage schema and the
 * layout version still match. Anything else is a stale cache and is deleted
 * instead of being merged into the live scene.
 */
function loadStoredState(layoutId: string, layoutVersion: number): StoredViewerState | null {
  const key = `${STORAGE_PREFIX}${layoutId}`
  try {
    const raw = globalThis.localStorage?.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredViewerState>
    if (parsed.schemaVersion !== VIEWER_SCHEMA_VERSION || parsed.layoutVersion !== layoutVersion) {
      globalThis.localStorage?.removeItem(key)
      return null
    }
    if (!parsed.interactionState || typeof parsed.interactionState !== 'object') {
      globalThis.localStorage?.removeItem(key)
      return null
    }
    return {
      schemaVersion: VIEWER_SCHEMA_VERSION,
      layoutVersion,
      floorLevel: parsed.floorLevel === 'ground' || parsed.floorLevel === 'top' ? parsed.floorLevel : 'middle',
      roofVisible: Boolean(parsed.roofVisible),
      wallMode: WALL_MODES.includes(parsed.wallMode as WallDisplayMode)
        ? (parsed.wallMode as WallDisplayMode)
        : 'cutaway',
      cameraPreset: CAMERA_PRESETS.includes(parsed.cameraPreset as CameraPresetId)
        ? (parsed.cameraPreset as CameraPresetId)
        : 'birdseye',
      interactionState: parsed.interactionState,
      walkPose: isWalkPose(parsed.walkPose) ? parsed.walkPose : null,
    }
  } catch {
    globalThis.localStorage?.removeItem(key)
    return null
  }
}

export const useViewerStore = defineStore('viewer', () => {
  const layoutId = ref('')
  const layoutVersion = ref(0)
  const floorLevel = ref<FloorLevel>('middle')
  const roofVisible = ref(false)
  const wallMode = ref<WallDisplayMode>('cutaway')
  const cameraPreset = ref<CameraPresetId>('birdseye')
  const cameraNudgeRevision = ref(0)
  const interactionState = ref<SceneInteractionState>(emptyInteractionState())
  const walkPose = ref<WalkPose | null>(null)
  const lastNudge = ref<'left' | 'right' | 'up' | 'down' | 'forward' | 'back'>('forward')

  const floorProfile = computed(() => floorSunProfile(floorLevel.value))
  const sceneLightsOn = computed(() =>
    Object.values(interactionState.value.lights).filter(Boolean).length,
  )
  const activeDevices = computed(() => {
    const state = interactionState.value
    return {
      tvs: Object.values(state.tvs).filter(Boolean).length,
      stoves: Object.values(state.stoves).filter(Boolean).length,
      faucets: Object.values(state.faucets).filter(Boolean).length,
      windows: Object.values(state.windows).filter((value) => value > 0).length,
      fridges: Object.values(state.fridges).filter(Boolean).length,
      washers: Object.values(state.washers).filter(Boolean).length,
    }
  })

  function syncWithPlan(plan: Floorplan): void {
    const changedLayout = layoutId.value !== plan.id
    const stored = changedLayout ? loadStoredState(plan.id, plan.version) : null
    layoutId.value = plan.id
    layoutVersion.value = plan.version
    if (changedLayout) {
      floorLevel.value = stored?.floorLevel ?? 'middle'
      roofVisible.value = stored?.roofVisible ?? false
      wallMode.value = stored?.wallMode ?? 'cutaway'
      cameraPreset.value = stored?.cameraPreset ?? 'birdseye'
      walkPose.value = stored?.walkPose ?? null
    }

    // Switching layouts must not leak interaction state across projects, even
    // when both layouts happen to reuse ids such as "room-a101".
    const previous = changedLayout ? emptyInteractionState() : interactionState.value
    const next = emptyInteractionState()
    for (const door of plan.doors) {
      next.doors[door.id] = previous.doors[door.id] ?? stored?.interactionState.doors[door.id] ?? 30
    }
    for (const window of plan.windows) {
      next.windows[window.id] = previous.windows[window.id] ?? stored?.interactionState.windows[window.id] ?? 0
    }
    for (const furniture of plan.furniture ?? []) {
      if (furniture.type === 'tv') {
        next.tvs[furniture.id] = previous.tvs[furniture.id] ?? stored?.interactionState.tvs[furniture.id] ?? false
      }
      if (furniture.type === 'stove') {
        next.stoves[furniture.id] = previous.stoves[furniture.id] ?? stored?.interactionState.stoves[furniture.id] ?? false
      }
      if (furniture.type === 'sink') {
        next.faucets[furniture.id] = previous.faucets[furniture.id] ?? stored?.interactionState.faucets[furniture.id] ?? false
      }
      if (furniture.type === 'fridge') {
        next.fridges[furniture.id] = previous.fridges[furniture.id] ?? stored?.interactionState.fridges?.[furniture.id] ?? false
      }
      if (furniture.type === 'washing_machine') {
        next.washers[furniture.id] =
          previous.washers[furniture.id] ?? stored?.interactionState.washers?.[furniture.id] ?? false
      }
      if (furniture.type === 'lamp') {
        const key = `lamp-${furniture.id}`
        next.lights[key] = previous.lights[key] ?? stored?.interactionState.lights[key] ?? true
      }
    }
    for (const room of plan.rooms) {
      if ((room.functionType ?? 'other') === 'corridor' || room.name.includes('走廊')) continue
      const key = `light-${room.id}`
      next.lights[key] = previous.lights[key] ?? stored?.interactionState.lights[key] ?? true
    }
    interactionState.value = next
  }

  function setDoorAngle(id: string, angle: DoorOpenAngle): void {
    interactionState.value.doors[id] = angle
  }

  function setWindowOpen(id: string, ratio: WindowOpenRatio): void {
    interactionState.value.windows[id] = ratio
  }

  function setTvPower(id: string, on: boolean): void {
    interactionState.value.tvs[id] = on
  }

  function toggleTv(id: string): void {
    setTvPower(id, !interactionState.value.tvs[id])
  }

  function setLightPower(id: string, on: boolean): void {
    interactionState.value.lights[id] = on
  }

  function toggleLight(id: string): void {
    setLightPower(id, !(interactionState.value.lights[id] ?? true))
  }

  function setStovePower(id: string, on: boolean): void {
    interactionState.value.stoves[id] = on
  }

  function toggleStove(id: string): void {
    setStovePower(id, !interactionState.value.stoves[id])
  }

  function setFaucetPower(id: string, on: boolean): void {
    interactionState.value.faucets[id] = on
  }

  function toggleFaucet(id: string): void {
    setFaucetPower(id, !interactionState.value.faucets[id])
  }

  function setFridgeOpen(id: string, open: boolean): void {
    interactionState.value.fridges[id] = open
  }

  function toggleFridge(id: string): void {
    setFridgeOpen(id, !interactionState.value.fridges[id])
  }

  function setWasherRunning(id: string, running: boolean): void {
    interactionState.value.washers[id] = running
  }

  function toggleWasher(id: string): void {
    setWasherRunning(id, !interactionState.value.washers[id])
  }

  function setFloorLevel(level: FloorLevel): void {
    floorLevel.value = level
  }

  function setRoofVisible(visible: boolean): void {
    roofVisible.value = visible
  }

  function setWallMode(mode: WallDisplayMode): void {
    wallMode.value = mode
  }

  function setCameraPreset(preset: CameraPresetId): void {
    cameraPreset.value = preset
  }

  function nudgeCamera(direction: 'left' | 'right' | 'up' | 'down' | 'forward' | 'back'): void {
    lastNudge.value = direction
    cameraNudgeRevision.value += 1
  }

  function setWalkPose(pose: WalkPose | null): void {
    if (pose === null) {
      walkPose.value = null
      return
    }
    if (!isWalkPose(pose)) return
    walkPose.value = {
      x: pose.x,
      y: pose.y,
      z: pose.z,
      yaw: pose.yaw,
      pitch: pose.pitch,
    }
  }

  watch(
    [layoutId, layoutVersion, floorLevel, roofVisible, wallMode, cameraPreset, interactionState, walkPose],
    () => {
      if (!layoutId.value) return
      try {
        globalThis.localStorage?.setItem(
          `${STORAGE_PREFIX}${layoutId.value}`,
          JSON.stringify({
            schemaVersion: VIEWER_SCHEMA_VERSION,
            layoutVersion: layoutVersion.value,
            floorLevel: floorLevel.value,
            roofVisible: roofVisible.value,
            wallMode: wallMode.value,
            cameraPreset: cameraPreset.value,
            interactionState: interactionState.value,
            walkPose: walkPose.value,
          }),
        )
      } catch {
        // localStorage may be disabled; scene state still lives in Pinia.
      }
    },
    { deep: true },
  )

  return {
    layoutId,
    layoutVersion,
    floorLevel,
    roofVisible,
    wallMode,
    cameraPreset,
    cameraNudgeRevision,
    interactionState,
    walkPose,
    lastNudge,
    floorProfile,
    sceneLightsOn,
    activeDevices,
    syncWithPlan,
    setDoorAngle,
    setWindowOpen,
    setTvPower,
    toggleTv,
    setLightPower,
    toggleLight,
    setStovePower,
    toggleStove,
    setFaucetPower,
    toggleFaucet,
    setFridgeOpen,
    toggleFridge,
    setWasherRunning,
    toggleWasher,
    setFloorLevel,
    setRoofVisible,
    setWallMode,
    setCameraPreset,
    nudgeCamera,
    setWalkPose,
  }
})
