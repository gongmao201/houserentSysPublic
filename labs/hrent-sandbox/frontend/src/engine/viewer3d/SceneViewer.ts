import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type {
  CameraPresetId,
  DoorOpenAngle,
  FloorLevel,
  Floorplan,
  FurnitureType,
  SceneInteractionState,
  UtilityRouteKind,
  UtilityStatus,
  ViewerPickInfo,
  WalkPose,
  WalkPosture,
  WallDisplayMode,
  WindowOpenRatio,
} from '@/types'
import {
  buildScenePlan,
  ROOF_THICKNESS_CM,
  type SceneDoor,
  type SceneFurniture,
  type ScenePlan,
  type SceneRoom,
  type SceneWindow,
} from './converter'
import {
  clampPitch,
  collidesAt,
  emptyWalkWorld,
  isWalkPose,
  moveWithCollision,
  WALK_EYE_HEIGHT,
  WALK_GRAVITY,
  WALK_JUMP_SPEED,
  WALK_RADIUS,
  WALK_SPEED,
  WALK_SPRINT_SPEED,
  walkForward,
  type WalkWorld,
} from './firstPerson'
import {
  appearanceForTime,
  effectiveSunAngles,
  floorSunProfile,
  sunPosition,
  type SunAngles,
} from './sunlight'

export interface ViewerCallbacks {
  onContextLost?: () => void
  onContextRestored?: () => void
  onContextMenu?: (pick: ViewerPickInfo | null, clientX: number, clientY: number) => void
  onWalkStateChange?: (state: { active: boolean; locked: boolean }) => void
  onWalkPoseChange?: (pose: WalkPose) => void
  onWalkInteract?: (pick: ViewerPickInfo) => void
  onWalkFocusChange?: (pick: ViewerPickInfo | null) => void
  onWalkPostureChange?: (state: { posture: WalkPosture; label: string }) => void
}

export interface LightingState {
  time: number
  azimuth: number
  elevation: number
}

/**
 * Center-pick must ignore edge lines, label sprites and other decorations:
 * they lie on top of every surface and otherwise swallow the ray at ~0 m.
 */
export function firstSolidHit<T extends { object: THREE.Object3D }>(hits: T[]): T | null {
  return hits.find((hit) => hit.object instanceof THREE.Mesh) ?? null
}

interface DoorRecord {
  pivot: THREE.Group
  sign: number
  current: number
  target: number
  fade: NearFadeTarget
}

/** Meshes that turn translucent when the camera gets very close, so a door
 * leaf or fridge panel at arm's length does not black out the whole screen. */
interface NearFadeTarget {
  mesh: THREE.Mesh
  materials: THREE.MeshStandardMaterial[]
  faded: boolean
}

interface WallRecord {
  mesh: THREE.Mesh
  edges: THREE.LineSegments
  bottom: number
  height: number
  baseY: number
}

interface WindowRecord {
  glass: THREE.MeshPhysicalMaterial
  mesh: THREE.Mesh
  baseZ: number
}

interface TvRecord {
  screen: THREE.MeshStandardMaterial
  light: THREE.PointLight
}

interface LightRecord {
  light: THREE.PointLight
  bulb: THREE.MeshStandardMaterial
}

interface StoveRecord {
  burner: THREE.MeshStandardMaterial
}

interface FaucetRecord {
  stream: THREE.Mesh
}

interface FridgeRecord {
  pivot: THREE.Group
  target: number
  interiorLight: THREE.PointLight
  interiorGlow: THREE.MeshStandardMaterial
  fade: NearFadeTarget
}

interface WasherRecord {
  drum: THREE.Group
  status: THREE.MeshStandardMaterial
  speed: number
}

const CM = 0.01
const DEFAULT_DOOR_ANGLE: DoorOpenAngle = 30
const PIPE_RADIUS_M = 0.04
const PIPE_HEIGHT_M = 0.16
const PIPE_COLORS: Record<UtilityRouteKind, number> = {
  water: 0x4fa3d1,
  drain: 0x6e8b84,
  electric: 0xe3b23c,
  gas: 0xe07a3f,
}
const PIPE_GLOWS: Record<UtilityRouteKind, number> = {
  water: 0x7cc4e8,
  drain: 0x7cc4e8,
  electric: 0xf2d06b,
  gas: 0xf2d06b,
}
const PIPE_DANGER = 0xb74935

function pipeFlowTexture(color: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 96
  canvas.height = 24
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const base = `#${color.toString(16).padStart(6, '0')}`
    ctx.fillStyle = base
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.strokeStyle = 'rgba(255, 253, 248, 0.66)'
    ctx.lineWidth = 3
    for (const x of [18, 56, 94]) {
      ctx.beginPath()
      ctx.moveTo(x - 8, 5)
      ctx.lineTo(x, 12)
      ctx.lineTo(x - 8, 19)
      ctx.stroke()
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(5, 1)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function splitPathAtRatio(path: { x: number; y: number }[], ratio = 0.5): [{ x: number; y: number }[], { x: number; y: number }[]] {
  const lengths = path.slice(1).map((point, index) =>
    Math.hypot(point.x - path[index].x, point.y - path[index].y),
  )
  const total = lengths.reduce((sum, length) => sum + length, 0)
  const target = total * ratio
  let walked = 0
  for (let index = 0; index < lengths.length; index += 1) {
    if (walked + lengths[index] >= target && lengths[index] > 0) {
      const t = (target - walked) / lengths[index]
      const split = {
        x: path[index].x + (path[index + 1].x - path[index].x) * t,
        y: path[index].y + (path[index + 1].y - path[index].y) * t,
      }
      return [
        [...path.slice(0, index + 1), split],
        [split, ...path.slice(index + 1)],
      ]
    }
    walked += lengths[index]
  }
  const middle = Math.floor(path.length / 2)
  return [path.slice(0, middle + 1), path.slice(middle)]
}

/**
 * Furniture types that answer E, and the pick kind the rest of the app uses.
 * Kept next to the builders so a new interactive type only needs one edit.
 */
const WALK_INTERACTIVE_TYPES: Partial<Record<FurnitureType, ViewerPickInfo['kind']>> = {
  bed: 'bed',
  sofa: 'seat',
  chair: 'seat',
  tv: 'tv',
  stove: 'stove',
  sink: 'faucet',
  fridge: 'fridge',
  washing_machine: 'washer',
  lamp: 'light',
}

export function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return (
      Boolean(window.WebGL2RenderingContext && canvas.getContext('webgl2')) ||
      Boolean(window.WebGLRenderingContext && (canvas.getContext('webgl') || canvas.getContext('experimental-webgl')))
    )
  } catch {
    return false
  }
}

export function emptyInteractionState(): SceneInteractionState {
  return { doors: {}, windows: {}, tvs: {}, lights: {}, stoves: {}, faucets: {}, fridges: {}, washers: {} }
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (mesh.geometry) mesh.geometry.dispose()
    const material = (mesh as THREE.Mesh).material
    if (material) {
      const materials = Array.isArray(material) ? material : [material]
      for (const item of materials) {
        const record = item as THREE.MeshStandardMaterial & Record<string, unknown>
        for (const key of [
          'map',
          'emissiveMap',
          'alphaMap',
          'normalMap',
          'roughnessMap',
          'metalnessMap',
          'aoMap',
          'lightMap',
          'bumpMap',
        ]) {
          const texture = record[key] as THREE.Texture | null | undefined
          if (texture && typeof texture.dispose === 'function') texture.dispose()
        }
        item.dispose()
      }
    }
  })
}

function makeLabelSprite(name: string, area: number, tone: string, subtitle: string): THREE.Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 190
  const ctx = canvas.getContext('2d')
  if (!ctx) return new THREE.Sprite(new THREE.SpriteMaterial())
  ctx.clearRect(0, 0, 512, 190)
  ctx.fillStyle = 'rgba(21, 32, 27, 0.84)'
  const x = 28
  const y = 25
  const w = 456
  const h = 132
  const r = 28
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = tone
  ctx.beginPath()
  ctx.arc(64, 82, 10, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#FFF8EA'
  ctx.font = '600 45px "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(name, 91, 72)
  ctx.fillStyle = 'rgba(255, 248, 234, 0.64)'
  ctx.font = '500 24px "SFMono-Regular", Consolas, monospace'
  ctx.fillText(`${subtitle} · ${area.toFixed(1)} m²`, 91, 115)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.minFilter = THREE.LinearFilter
  texture.generateMipmaps = false
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false })
  const sprite = new THREE.Sprite(material)
  sprite.scale.set(1.85, 0.69, 1)
  sprite.renderOrder = 20
  return sprite
}

export class FloorplanViewer {
  private readonly container: HTMLElement
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera: THREE.PerspectiveCamera
  private readonly controls: OrbitControls
  private readonly resizeObserver: ResizeObserver
  private readonly callbacks: ViewerCallbacks
  private readonly sunLight: THREE.DirectionalLight
  private readonly fillLight: THREE.DirectionalLight
  private readonly hemiLight: THREE.HemisphereLight
  private readonly sunTarget = new THREE.Object3D()
  private readonly raycaster = new THREE.Raycaster()
  private readonly pointerNdc = new THREE.Vector2()
  private root: THREE.Group | null = null
  private utilityGroup: THREE.Group | null = null
  private utilityDirty = false
  private utilityFingerprint = ''
  private pendingUtilityPlan: Floorplan | null = null
  private readonly utilityFlowTextures = new Map<UtilityRouteKind, THREE.Texture>()
  private utilityLeakMaterial: THREE.MeshStandardMaterial | null = null
  private roofVisual: THREE.Mesh | null = null
  private roofShadow: THREE.Mesh | null = null
  private contextMassing: THREE.Group | null = null
  private labelGroup: THREE.Group | null = null
  private scenePlan: ScenePlan | null = null
  private readonly roomFloors = new Map<string, THREE.MeshStandardMaterial>()
  private readonly roomLabelSprites = new Map<string, THREE.Sprite>()
  private highlightedRoomId: string | null = null
  private skyTexture: THREE.CanvasTexture | null = null
  private animationFrame = 0
  // Near-fade only depends on camera position; skip the whole pass when the
  // camera has not moved and reuse one vector instead of allocating per frame.
  private readonly fadeSample = new THREE.Vector3()
  private fadeCameraKey = ''
  private contextLost = false
  private disposed = false
  private currentLighting: LightingState = { time: 14, azimuth: 190, elevation: 70 }
  private currentFloorLevel: FloorLevel = 'middle'
  private currentPreset: CameraPresetId = 'birdseye'
  private roofVisible = false
  private wallMode: WallDisplayMode = 'cutaway'
  private readonly wallRecords: WallRecord[] = []
  private readonly openingGroups: THREE.Group[] = []
  private preWalkWallMode: WallDisplayMode = 'cutaway'
  private interactionState: SceneInteractionState = emptyInteractionState()
  private sourcePlan: Floorplan | null = null
  private walkWorld: WalkWorld = emptyWalkWorld()
  private walkMode = false
  private walkLocked = false
  private walkPose: WalkPose = { x: 0, y: WALK_EYE_HEIGHT, z: 0, yaw: 0, pitch: 0 }
  private walkPoseInitialized = false
  private walkVelocityY = 0
  private walkOnGround = true
  private walkKeys = new Set<string>()
  private lastWalkPoseEmit = 0
  private walkBobPhase = 0
  private walkBobAmount = 0
  private walkFocusKey = ''
  private walkFocusAt = 0
  private preWalkRoofVisible = false
  private readonly onWalkKeyDown: (event: KeyboardEvent) => void
  private readonly onWalkKeyUp: (event: KeyboardEvent) => void
  private readonly onWalkMouseMove: (event: MouseEvent) => void
  private readonly onWalkPointerLockChange: () => void
  private readonly onWalkCanvasClick: (event: MouseEvent) => void
  private readonly doorPivots = new Map<string, DoorRecord>()
  private readonly windowUnits = new Map<string, WindowRecord>()
  private readonly tvUnits = new Map<string, TvRecord>()
  private readonly lightUnits = new Map<string, LightRecord>()
  private readonly stoveUnits = new Map<string, StoveRecord>()
  private readonly faucetUnits = new Map<string, FaucetRecord>()
  private readonly fridgeUnits = new Map<string, FridgeRecord>()
  private readonly washerUnits = new Map<string, WasherRecord>()
  private readonly openingMaterials: THREE.Material[] = []
  private readonly openingClipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1.14)
  private openingClipPlanes: THREE.Plane[] = []
  private walkPosture: WalkPosture = 'standing'
  private postureFurnitureId: string | null = null
  private postureTween: { fromY: number; fromPitch: number; toY: number; toPitch: number; elapsed: number } | null = null
  private handGroup: THREE.Group | null = null
  private footstepDistance = 0
  private lastStepAt = 0
  private wasAirborne = false
  private audioContext: AudioContext | null = null
  private noiseBuffer: AudioBuffer | null = null
  private readonly onLost: (event: Event) => void
  private readonly onRestored: () => void
  private readonly onContextMenuEvent: (event: MouseEvent) => void

  constructor(container: HTMLElement, plan: Floorplan, callbacks: ViewerCallbacks = {}) {
    this.container = container
    this.callbacks = callbacks
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    })
    this.renderer.setPixelRatio(this.pixelRatioFor(container.clientWidth, container.clientHeight))
    this.renderer.localClippingEnabled = true
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.domElement.style.display = 'block'
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    this.renderer.domElement.style.touchAction = 'none'
    container.appendChild(this.renderer.domElement)

    // Dev-only probe so automated playtests can assert the real pose instead of
    // racing the throttled store callback.
    if (import.meta.env.DEV) {
      ;(window as unknown as Record<string, unknown>).__walkDebug = {
        pose: () => ({ ...this.walkPose }),
        posture: () => this.walkPosture,
        keys: () => [...this.walkKeys],
        locked: () => this.walkLocked,
        collision: () => collidesAt(this.walkPose.x, this.walkPose.z, WALK_RADIUS, this.walkWorld),
        clearance: () => this.clearanceDistance(this.walkPose.x, this.walkPose.z, this.walkPose.yaw),
        focus: () => this.pickWalkTarget(2.8),
        nearFade: () => {
          const origin = this.camera.position.clone()
          const sample = new THREE.Vector3()
          const doors = [...this.doorPivots.values()].map((record) => {
            record.fade.mesh.getWorldPosition(sample)
            return {
              faded: record.fade.faded,
              distance: +sample.distanceTo(origin).toFixed(2),
              opacity: record.fade.materials.map((material) => material.opacity),
            }
          })
          return { camera: [origin.x, origin.y, origin.z].map((value) => +value.toFixed(2)), doors }
        },
      }
    }

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 120)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.07
    this.controls.minDistance = 0.8
    this.controls.maxDistance = 36
    this.controls.maxPolarAngle = Math.PI / 2 - 0.035
    this.controls.minPolarAngle = 0.1
    this.controls.screenSpacePanning = true
    // Sims-style camera: middle-drag pans the plan instead of dollying.
    this.controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN
    this.controls.target.set(0, 0.7, 0)
    this.scene.add(this.camera)
    this.handGroup = this.buildHandModel()
    this.handGroup.visible = false
    this.camera.add(this.handGroup)

    this.hemiLight = new THREE.HemisphereLight(0xe1ece7, 0x9b8f7e, 0.75)
    this.scene.add(this.hemiLight)

    this.sunLight = new THREE.DirectionalLight(0xfff4dd, 2)
    this.sunLight.castShadow = true
    this.sunLight.shadow.mapSize.set(2048, 2048)
    this.sunLight.shadow.bias = -0.00035
    this.sunLight.shadow.normalBias = 0.03
    this.sunLight.target = this.sunTarget
    this.scene.add(this.sunTarget)
    this.scene.add(this.sunLight)

    this.fillLight = new THREE.DirectionalLight(0xc6d8d3, 0.38)
    this.fillLight.position.set(-7, 6, -8)
    this.scene.add(this.fillLight)

    this.onLost = (event: Event) => {
      event.preventDefault()
      this.contextLost = true
      cancelAnimationFrame(this.animationFrame)
      this.callbacks.onContextLost?.()
    }
    this.onRestored = () => {
      this.contextLost = false
      this.callbacks.onContextRestored?.()
      if (!this.disposed) this.startLoop()
    }
    this.onContextMenuEvent = (event: MouseEvent) => {
      event.preventDefault()
      const pick = this.pickAt(event.clientX, event.clientY)
      this.callbacks.onContextMenu?.(pick, event.clientX, event.clientY)
    }
    this.renderer.domElement.addEventListener('webglcontextlost', this.onLost, false)
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onRestored, false)
    this.renderer.domElement.addEventListener('contextmenu', this.onContextMenuEvent, false)

    this.onWalkKeyDown = (event) => this.handleWalkKey(event, true)
    this.onWalkKeyUp = (event) => this.handleWalkKey(event, false)
    this.onWalkMouseMove = (event) => {
      if (!this.walkMode || !this.walkLocked) return
      const sensitivity = 0.0022
      this.walkPose.yaw -= event.movementX * sensitivity
      this.walkPose.pitch = clampPitch(this.walkPose.pitch - event.movementY * sensitivity)
      this.syncWalkCamera()
    }
    this.onWalkPointerLockChange = () => {
      this.walkLocked = document.pointerLockElement === this.renderer.domElement
      if (!this.walkLocked) this.walkKeys.clear()
      this.callbacks.onWalkStateChange?.({ active: this.walkMode, locked: this.walkLocked })
    }
    this.onWalkCanvasClick = () => {
      if (!this.walkMode || this.walkLocked) return
      this.ensureAudio()
      const request = this.renderer.domElement.requestPointerLock?.bind(this.renderer.domElement)
      try {
        request?.()
      } catch {
        this.callbacks.onWalkStateChange?.({ active: this.walkMode, locked: false })
      }
    }
    document.addEventListener('pointerlockchange', this.onWalkPointerLockChange)
    document.addEventListener('pointerlockerror', this.onWalkPointerLockChange)
    this.renderer.domElement.addEventListener('click', this.onWalkCanvasClick)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)

    this.resize()
    this.rebuild(plan)
    this.resetCamera()
    this.startLoop()
  }

  rebuild(plan: Floorplan): void {
    const previous = {
      root: this.root,
      scenePlan: this.scenePlan,
      roofVisual: this.roofVisual,
      roofShadow: this.roofShadow,
      contextMassing: this.contextMassing,
      labelGroup: this.labelGroup,
      walkWorld: this.walkWorld,
      walls: [...this.wallRecords],
      openingGroups: [...this.openingGroups],
      doors: new Map(this.doorPivots),
      windows: new Map(this.windowUnits),
      tvs: new Map(this.tvUnits),
      lights: new Map(this.lightUnits),
      stoves: new Map(this.stoveUnits),
      faucets: new Map(this.faucetUnits),
      fridges: new Map(this.fridgeUnits),
      washers: new Map(this.washerUnits),
    }

    const nextRoot = new THREE.Group()
    this.root = nextRoot
    this.doorPivots.clear()
    this.windowUnits.clear()
    this.tvUnits.clear()
    this.lightUnits.clear()
    this.stoveUnits.clear()
    this.faucetUnits.clear()
    this.fridgeUnits.clear()
    this.washerUnits.clear()
    this.openingMaterials.length = 0
    this.wallRecords.length = 0
    this.openingGroups.length = 0
    this.roofVisual = null
    this.roofShadow = null
    this.contextMassing = null
    this.labelGroup = null

    try {
      this.scenePlan = buildScenePlan(plan)
      this.walkWorld = this.buildWalkWorld(this.scenePlan, plan)
      this.buildGround(this.scenePlan)
      this.buildRooms(this.scenePlan)
      this.buildFurniture(this.scenePlan)
      this.buildWalls(this.scenePlan)
      this.buildOpenings(this.scenePlan)
      this.buildRoof(this.scenePlan)
      this.buildContextMassing(this.scenePlan)
      this.buildLabels(this.scenePlan)
      this.updateShadowFrustum()
      this.setFloorLevel(this.currentFloorLevel)
      this.applyWallMode()
      this.setRoofVisible(this.roofVisible)
      this.applyInteractions(this.interactionState)
      this.setLighting(this.currentLighting)
      // New door leaves must be evaluated against the current camera even if
      // the camera itself has not moved since the last plan.
      this.fadeCameraKey = ''
    } catch (cause) {
      // Keep the last good scene on screen if a malformed plan throws midway.
      this.scene.remove(nextRoot)
      disposeObject(nextRoot)
      this.root = previous.root
      this.scenePlan = previous.scenePlan
      this.roofVisual = previous.roofVisual
      this.roofShadow = previous.roofShadow
      this.contextMassing = previous.contextMassing
      this.labelGroup = previous.labelGroup
      this.walkWorld = previous.walkWorld
      this.wallRecords.length = 0
      this.wallRecords.push(...previous.walls)
      this.openingGroups.length = 0
      this.openingGroups.push(...previous.openingGroups)
      this.doorPivots.clear()
      previous.doors.forEach((value, key) => this.doorPivots.set(key, value))
      this.windowUnits.clear()
      previous.windows.forEach((value, key) => this.windowUnits.set(key, value))
      this.tvUnits.clear()
      previous.tvs.forEach((value, key) => this.tvUnits.set(key, value))
      this.lightUnits.clear()
      previous.lights.forEach((value, key) => this.lightUnits.set(key, value))
      this.stoveUnits.clear()
      previous.stoves.forEach((value, key) => this.stoveUnits.set(key, value))
      this.faucetUnits.clear()
      previous.faucets.forEach((value, key) => this.faucetUnits.set(key, value))
      this.fridgeUnits.clear()
      previous.fridges.forEach((value, key) => this.fridgeUnits.set(key, value))
      this.washerUnits.clear()
      previous.washers.forEach((value, key) => this.washerUnits.set(key, value))
      throw cause
    }

    this.sourcePlan = plan
    this.queueUtilityRebuild(plan)
    this.scene.add(nextRoot)
    if (previous.root) {
      this.scene.remove(previous.root)
      disposeObject(previous.root)
    }
  }

  private queueUtilityRebuild(plan: Floorplan): void {
    const fingerprint = JSON.stringify(plan.utility ?? { points: [], routes: [] })
    this.pendingUtilityPlan = plan
    if (fingerprint !== this.utilityFingerprint) this.utilityDirty = true
  }

  private flushUtilityRebuild(): void {
    if (!this.utilityDirty || !this.pendingUtilityPlan) return
    this.buildUtilityNetwork(this.pendingUtilityPlan)
    this.utilityFingerprint = JSON.stringify(this.pendingUtilityPlan.utility ?? { points: [], routes: [] })
    this.utilityDirty = false
    this.pendingUtilityPlan = null
  }

  private pipeCurve(path: { x: number; y: number }[]): THREE.CatmullRomCurve3 {
    const points = path.map(
      (point) => new THREE.Vector3(point.x * CM, PIPE_HEIGHT_M, point.y * CM),
    )
    return new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.08)
  }

  private pipeTube(path: { x: number; y: number }[]): THREE.BufferGeometry {
    return new THREE.TubeGeometry(
      this.pipeCurve(path),
      Math.max(10, path.length * 10),
      PIPE_RADIUS_M,
      8,
      false,
    )
  }

  /**
   * 独立 utilityGroup 不挂在 root 下：相机拖动、家具/墙体重建都不会动它。
   * 只有 utility 指纹变化才置脏，并在下一帧末一次性重建几何。
   */
  private buildUtilityNetwork(plan: Floorplan): void {
    if (this.utilityGroup) {
      this.scene.remove(this.utilityGroup)
      disposeObject(this.utilityGroup)
    }
    this.utilityFlowTextures.clear()
    this.utilityLeakMaterial = null

    const group = new THREE.Group()
    group.name = 'utility-network'
    const network = plan.utility ?? { points: [], routes: [] }

    for (const kind of ['water', 'drain', 'electric', 'gas'] as UtilityRouteKind[]) {
      const okRoutes = network.routes.filter((route) => route.kind === kind && route.status === 'OK')
      if (!okRoutes.length) continue
      const geometries = okRoutes.map((route) => this.pipeTube(route.path))
      const merged = mergeGeometries(geometries, false)
      geometries.forEach((geometry) => geometry.dispose())
      if (!merged) continue
      const texture = pipeFlowTexture(PIPE_COLORS[kind])
      this.utilityFlowTextures.set(kind, texture)
      const material = new THREE.MeshStandardMaterial({
        map: texture,
        color: 0xffffff,
        emissive: PIPE_GLOWS[kind],
        emissiveIntensity: 0.35,
        roughness: 0.35,
        metalness: 0.1,
      })
      const mesh = new THREE.Mesh(merged, material)
      mesh.name = `utility-${kind}-merged`
      mesh.castShadow = false
      mesh.receiveShadow = false
      group.add(mesh)
    }

    const leaks = network.routes.filter((route) => route.status === 'LEAK')
    if (leaks.length) {
      const material = new THREE.MeshStandardMaterial({
        color: PIPE_DANGER,
        emissive: PIPE_DANGER,
        emissiveIntensity: 1,
        roughness: 0.38,
        metalness: 0.08,
      })
      this.utilityLeakMaterial = material
      for (const route of leaks) {
        const mesh = new THREE.Mesh(this.pipeTube(route.path), material)
        mesh.name = `utility-${route.kind}-leak`
        group.add(mesh)
      }
    }

    for (const route of network.routes.filter((item) => item.status === 'BROKEN')) {
      const brokenMaterial = new THREE.MeshStandardMaterial({
        color: PIPE_DANGER,
        emissive: PIPE_DANGER,
        emissiveIntensity: 0.24,
        roughness: 0.42,
        metalness: 0.08,
      })
      const [first, second] = splitPathAtRatio(route.path)
      if (first.length >= 2) group.add(new THREE.Mesh(this.pipeTube(first), brokenMaterial))
      if (second.length >= 2) group.add(new THREE.Mesh(this.pipeTube(second), brokenMaterial))
      const split = first.at(-1) ?? route.path[0]
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(PIPE_RADIUS_M, 12, 8),
        brokenMaterial,
      )
      sphere.position.set(split.x * CM, PIPE_HEIGHT_M, split.y * CM)
      sphere.name = `utility-break-${route.id}`
      group.add(sphere)
    }

    this.utilityGroup = group
    this.scene.add(group)
  }

  private buildWalkWorld(plan: ScenePlan, source: Floorplan): WalkWorld {
    const segments = plan.wallPieces
      .filter((piece) => piece.role === 'full')
      .map((piece) => ({
        x1: piece.start.x * CM,
        z1: piece.start.y * CM,
        x2: piece.end.x * CM,
        z2: piece.end.y * CM,
      }))

    // Window openings are pass-through in the wall mesh (sill + lintel only),
    // but a person cannot walk through glass, so add a blocking span there.
    for (const window of plan.windows) {
      const half = (window.width * CM) / 2
      const dx = Math.cos(window.angle) * half
      const dz = Math.sin(window.angle) * half
      segments.push({
        x1: window.center.x * CM - dx,
        z1: window.center.y * CM - dz,
        x2: window.center.x * CM + dx,
        z2: window.center.y * CM + dz,
      })
    }

    const bounds = plan.bounds
    const pad = 0.18
    segments.push(
      { x1: bounds.minX * CM - pad, z1: bounds.minZ * CM - pad, x2: bounds.maxX * CM + pad, z2: bounds.minZ * CM - pad },
      { x1: bounds.maxX * CM + pad, z1: bounds.minZ * CM - pad, x2: bounds.maxX * CM + pad, z2: bounds.maxZ * CM + pad },
      { x1: bounds.maxX * CM + pad, z1: bounds.maxZ * CM + pad, x2: bounds.minX * CM - pad, z2: bounds.maxZ * CM + pad },
      { x1: bounds.minX * CM - pad, z1: bounds.maxZ * CM + pad, x2: bounds.minX * CM - pad, z2: bounds.minZ * CM - pad },
    )

    const solidTypes = new Set([
      'bed',
      'sofa',
      'table',
      'stove',
      'sink',
      'toilet',
      'shower',
      'fridge',
      'wardrobe',
      'washing_machine',
      'desk',
    ])
    const boxes = plan.furniture
      .filter((item) => item.mount === 'floor' && solidTypes.has(item.type))
      .map((item) => ({
        x: item.x * CM,
        z: item.z * CM,
        halfWidth: (item.width * CM) / 2,
        halfDepth: (item.depth * CM) / 2,
        rotation: (item.rotation * Math.PI) / 180,
      }))

    return { segments, boxes }
  }

  /** A light first-person "hand + inspection tablet" rig, built without assets. */
  private buildHandModel(): THREE.Group {
    const group = new THREE.Group()
    group.position.set(0.245, -0.3, -0.5)
    group.rotation.set(-0.16, -0.24, 0.14)
    group.scale.setScalar(0.62)
    const skin = new THREE.MeshStandardMaterial({ color: 0xd9ad8b, roughness: 0.72, depthTest: false })
    const sleeve = new THREE.MeshStandardMaterial({ color: 0x3c5a52, roughness: 0.86, depthTest: false })
    const tablet = new THREE.MeshStandardMaterial({ color: 0x1d2b26, roughness: 0.34, metalness: 0.25, depthTest: false })
    const screen = new THREE.MeshStandardMaterial({
      color: 0x9fd8cf,
      emissive: new THREE.Color(0x64c7b8),
      emissiveIntensity: 0.45,
      roughness: 0.28,
      depthTest: false,
    })

    const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.085, 0.2), sleeve)
    forearm.position.set(0.02, -0.06, 0.11)
    forearm.rotation.x = -0.28
    group.add(forearm)

    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.055, 0.105), skin)
    palm.position.set(0, 0, -0.02)
    group.add(palm)

    for (let index = 0; index < 3; index += 1) {
      const finger = new THREE.Mesh(new THREE.BoxGeometry(0.017, 0.02, 0.052), skin)
      finger.position.set(-0.024 + index * 0.023, 0.007, -0.078)
      finger.rotation.x = -0.12
      group.add(finger)
    }

    const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.028, 0.06), skin)
    thumb.position.set(-0.046, 0.016, -0.01)
    thumb.rotation.z = -0.42
    group.add(thumb)

    const board = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.012, 0.135), tablet)
    board.position.set(0.005, 0.055, -0.04)
    board.rotation.x = -0.5
    group.add(board)
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.172, 0.004, 0.118), screen)
    glass.position.set(0.005, 0.063, -0.04)
    glass.rotation.x = -0.5
    group.add(glass)

    group.traverse((object) => {
      object.castShadow = false
      object.receiveShadow = false
      object.renderOrder = 40
      const mesh = object as THREE.Mesh
      if (mesh.material) {
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const material of materials) material.depthTest = false
      }
    })
    return group
  }

  private buildGround(plan: ScenePlan): void {
    if (!this.root) return
    const width = (plan.bounds.maxX - plan.bounds.minX) * CM
    const depth = (plan.bounds.maxZ - plan.bounds.minZ) * CM
    const centerX = ((plan.bounds.minX + plan.bounds.maxX) / 2) * CM
    const centerZ = ((plan.bounds.minZ + plan.bounds.maxZ) / 2) * CM

    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.32, 0.15, depth + 0.32),
      new THREE.MeshStandardMaterial({ color: 0xcbc5b5, roughness: 0.92, metalness: 0 }),
    )
    slab.position.set(centerX, -0.1, centerZ)
    slab.receiveShadow = true
    this.root.add(slab)

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(Math.max(18, Math.max(width, depth) * 2.6), 64),
      new THREE.MeshStandardMaterial({ color: 0xded9cb, roughness: 1, metalness: 0 }),
    )
    ground.rotation.x = -Math.PI / 2
    ground.position.set(centerX, -0.19, centerZ)
    ground.receiveShadow = true
    this.root.add(ground)

    const grid = new THREE.GridHelper(Math.max(24, Math.max(width, depth) * 2.9), 40, 0xb8b09e, 0xcfc8b8)
    grid.position.set(centerX, -0.178, centerZ)
    const gridMaterials = Array.isArray(grid.material) ? grid.material : [grid.material]
    for (const material of gridMaterials) {
      material.transparent = true
      material.opacity = 0.22
    }
    this.root.add(grid)
  }

  private buildRooms(plan: ScenePlan): void {
    if (!this.root) return
    this.roomFloors.clear()
    for (const room of plan.rooms) {
      const isCorridor = plan.corridorRoomIds.includes(room.id)
      const material = new THREE.MeshStandardMaterial({
        color: new THREE.Color(room.color),
        roughness: isCorridor ? 0.95 : 0.8,
        metalness: 0,
      })
      const floor = new THREE.Mesh(
        new THREE.BoxGeometry(room.width * CM, 0.055, room.depth * CM),
        material,
      )
      floor.position.set((room.x + room.width / 2) * CM, -0.025, (room.z + room.depth / 2) * CM)
      floor.receiveShadow = true
      floor.castShadow = false
      this.root.add(floor)
      this.roomFloors.set(room.id, material)

      const rim = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(room.width * CM, 0.055, room.depth * CM)),
        new THREE.LineBasicMaterial({ color: 0x7f8477, transparent: true, opacity: 0.22 }),
      )
      rim.position.copy(floor.position)
      this.root.add(rim)
    }
    if (this.highlightedRoomId) this.setRoomHighlight(this.highlightedRoomId)
  }

  private buildWalls(plan: ScenePlan): void {
    if (!this.root) return
    const plaster = new THREE.MeshStandardMaterial({ color: 0xf1ecdf, roughness: 0.92, metalness: 0 })
    const plasterWarm = new THREE.MeshStandardMaterial({ color: 0xeae3d3, roughness: 0.92, metalness: 0 })

    for (const piece of plan.wallPieces) {
      const dx = (piece.end.x - piece.start.x) * CM
      const dz = (piece.end.y - piece.start.y) * CM
      const length = Math.hypot(dx, dz)
      if (length < 0.001) continue
      const height = (piece.top - piece.bottom) * CM
      const thickness = piece.thickness * CM
      const geometry = new THREE.BoxGeometry(length, height, thickness)
      const material = piece.role === 'full' ? plaster : plasterWarm
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.set(
        ((piece.start.x + piece.end.x) / 2) * CM,
        piece.bottom * CM + height / 2,
        ((piece.start.y + piece.end.y) / 2) * CM,
      )
      mesh.rotation.y = -Math.atan2(dz, dx)
      mesh.castShadow = true
      mesh.receiveShadow = true
      this.root.add(mesh)

      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geometry),
        new THREE.LineBasicMaterial({ color: 0x7f8376, transparent: true, opacity: 0.16 }),
      )
      edges.position.copy(mesh.position)
      edges.rotation.copy(mesh.rotation)
      this.root.add(edges)
      this.wallRecords.push({
        mesh,
        edges,
        bottom: piece.bottom * CM,
        height,
        baseY: piece.bottom * CM + height / 2,
      })
    }
  }

  private addPickData(
    group: THREE.Group,
    kind: ViewerPickInfo['kind'],
    objectId: string,
    label: string,
    roomId: string | null,
  ): void {
    const room = roomId && this.scenePlan ? this.scenePlan.rooms.find((candidate) => candidate.id === roomId) : null
    group.userData.interactive = true
    group.userData.kind = kind
    group.userData.objectId = objectId
    group.userData.label = label
    group.userData.roomId = roomId
    group.userData.roomName = room?.name ?? null
  }

  private addBox(
    group: THREE.Group,
    width: number,
    height: number,
    depth: number,
    color: number | string,
    x = 0,
    y = 0,
    z = 0,
    options: { roughness?: number; metalness?: number; transparent?: boolean; opacity?: number } = {},
  ): THREE.Mesh {
    const material = new THREE.MeshStandardMaterial({
      color: typeof color === 'string' ? new THREE.Color(color) : color,
      roughness: options.roughness ?? 0.72,
      metalness: options.metalness ?? 0,
      transparent: options.transparent,
      opacity: options.opacity ?? 1,
    })
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material)
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
    return mesh
  }

  private buildFurniture(plan: ScenePlan): void {
    if (!this.root) return
    for (const item of plan.furniture) this.root.add(this.buildFurnitureItem(item, plan))
  }

  private buildFurnitureItem(item: SceneFurniture, plan: ScenePlan): THREE.Group {
    const group = new THREE.Group()
    group.position.set(item.x * CM, 0, item.z * CM)
    group.rotation.y = -(item.rotation * Math.PI) / 180
    const width = item.width * CM
    const depth = item.depth * CM
    const height = item.height * CM
    const roomId = item.roomId

    if (item.type === 'bed') {
      this.addBox(group, width, 0.22, depth, '#B6A78F', 0, 0.11, 0)
      this.addBox(group, width * 0.93, 0.24, depth * 0.82, '#EFE6D5', 0, 0.33, depth * 0.05)
      this.addBox(group, width * 0.86, 0.15, depth * 0.2, '#F7F0E3', 0, 0.49, -depth * 0.28)
      this.addBox(group, width * 0.96, 0.6, 0.07, '#9A846B', 0, 0.3, -depth / 2)
      this.addPickData(group, 'bed', item.id, item.name, roomId)
    } else if (item.type === 'sofa') {
      this.addBox(group, width, 0.19, depth * 0.8, '#819486', 0, 0.15, 0.04)
      this.addBox(group, width * 0.9, 0.18, depth * 0.62, '#A9B9A7', 0, 0.32, 0.02)
      this.addBox(group, width, 0.34, depth * 0.16, '#7E9182', 0, 0.44, -depth * 0.33)
      this.addBox(group, 0.12, 0.42, depth * 0.84, '#74877A', -width / 2 + 0.06, 0.3, 0.02)
      this.addBox(group, 0.12, 0.42, depth * 0.84, '#74877A', width / 2 - 0.06, 0.3, 0.02)
      this.addPickData(group, 'seat', item.id, item.name, roomId)
    } else if (item.type === 'tv') {
      this.addBox(group, width * 0.85, 0.07, depth * 0.65, '#4D514B', 0, 0.035, 0)
      this.addBox(group, width * 0.08, 0.65, 0.06, '#424842', 0, 0.35, 0)
      const screenMaterial = new THREE.MeshStandardMaterial({
        color: 0x101817,
        emissive: new THREE.Color(0x000000),
        emissiveIntensity: 0,
        roughness: 0.22,
        metalness: 0.1,
      })
      const screen = new THREE.Mesh(new THREE.BoxGeometry(width * 0.92, height * 0.56, 0.035), screenMaterial)
      screen.position.set(0, height * 0.58, depth * 0.1)
      screen.castShadow = true
      screen.receiveShadow = true
      group.add(screen)
      const light = new THREE.PointLight(0x8dbcf0, 0, 3.2, 2)
      light.position.set(0, height * 0.56, depth * 0.35)
      group.add(light)
      this.tvUnits.set(item.id, { screen: screenMaterial, light })
      this.addPickData(group, 'tv', item.id, item.name, roomId)
    } else if (item.type === 'table' || item.type === 'desk') {
      this.addBox(group, width, 0.07, depth, item.color, 0, height - 0.035, 0)
      for (const [x, z] of [
        [-width / 2 + 0.06, -depth / 2 + 0.06],
        [width / 2 - 0.06, -depth / 2 + 0.06],
        [-width / 2 + 0.06, depth / 2 - 0.06],
        [width / 2 - 0.06, depth / 2 - 0.06],
      ]) {
        this.addBox(group, 0.055, height - 0.07, 0.055, '#6F5F4C', x, (height - 0.07) / 2, z)
      }
    } else if (item.type === 'nightstand') {
      this.addBox(group, width, height, depth, item.color, 0, height / 2, 0)
      this.addBox(group, width * 0.72, 0.025, 0.012, '#846E55', 0, height * 0.62, depth / 2 + 0.008)
      this.addBox(group, width * 0.72, 0.025, 0.012, '#846E55', 0, height * 0.38, depth / 2 + 0.008)
    } else if (item.type === 'stove') {
      this.addBox(group, width, height, depth, '#646E6A', 0, height / 2, 0)
      const burnerMaterial = new THREE.MeshStandardMaterial({
        color: 0x2B302E,
        emissive: new THREE.Color(0x000000),
        emissiveIntensity: 0,
        roughness: 0.35,
        metalness: 0.25,
      })
      for (const [x, z] of [
        [-width * 0.22, -depth * 0.18],
        [width * 0.22, -depth * 0.18],
        [-width * 0.22, depth * 0.2],
        [width * 0.22, depth * 0.2],
      ]) {
        const burner = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.015, 24), burnerMaterial)
        burner.position.set(x, height + 0.01, z)
        burner.castShadow = true
        group.add(burner)
      }
      this.stoveUnits.set(item.id, { burner: burnerMaterial })
      this.addPickData(group, 'stove', item.id, item.name, roomId)
    } else if (item.type === 'sink') {
      this.addBox(group, width, height * 0.82, depth, '#D5D9D5', 0, height * 0.41, 0)
      const basin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.12, 0.06, 24),
        new THREE.MeshStandardMaterial({ color: 0xBFC9C5, roughness: 0.22, metalness: 0.32 }),
      )
      basin.position.set(0, height * 0.84, 0)
      group.add(basin)
      this.addBox(group, 0.035, 0.26, 0.035, '#9EA9A4', 0, height * 0.94, -depth * 0.26)
      const stream = new THREE.Mesh(
        new THREE.CylinderGeometry(0.008, 0.012, 0.32, 8),
        new THREE.MeshBasicMaterial({ color: 0x9FD6E5, transparent: true, opacity: 0.72 }),
      )
      stream.position.set(0, height * 0.75, -depth * 0.2)
      stream.visible = false
      group.add(stream)
      this.faucetUnits.set(item.id, { stream })
      this.addPickData(group, 'faucet', item.id, item.name, roomId)
    } else if (item.type === 'toilet') {
      this.addBox(group, width * 0.7, height * 0.42, depth * 0.55, '#F1F0E9', 0, height * 0.21, depth * 0.12)
      this.addBox(group, width * 0.9, height * 0.58, depth * 0.22, '#E2E2D9', 0, height * 0.49, -depth * 0.28)
      const seat = new THREE.Mesh(
        new THREE.CylinderGeometry(width * 0.3, width * 0.34, 0.06, 24),
        new THREE.MeshStandardMaterial({ color: 0xF7F5EE, roughness: 0.3 }),
      )
      seat.position.set(0, height * 0.43, depth * 0.08)
      group.add(seat)
    } else if (item.type === 'shower') {
      this.addBox(group, width, 0.08, depth, '#D8DFDC', 0, 0.04, 0)
      this.addBox(group, 0.025, height * 0.8, depth, '#B8D2D4', -width / 2, height * 0.4, 0, {
        transparent: true,
        opacity: 0.28,
      })
      this.addBox(group, width, height * 0.8, 0.025, '#B8D2D4', 0, height * 0.4, -depth / 2, {
        transparent: true,
        opacity: 0.28,
      })
    } else if (item.type === 'fridge') {
      this.addBox(group, width, height, depth * 0.94, item.color, 0, height / 2, -depth * 0.03)
      const cavityMaterial = new THREE.MeshStandardMaterial({
        color: 0x31413c,
        emissive: new THREE.Color(0x000000),
        emissiveIntensity: 0,
        roughness: 0.55,
      })
      const cavity = new THREE.Mesh(new THREE.BoxGeometry(width * 0.86, height * 0.82, 0.025), cavityMaterial)
      cavity.position.set(0, height * 0.5, depth * 0.445)
      group.add(cavity)
      const pivot = new THREE.Group()
      pivot.position.set(-width / 2, 0, depth * 0.47)
      const doorPanel = new THREE.Mesh(
        new THREE.BoxGeometry(width * 0.96, height * 0.94, 0.035),
        new THREE.MeshStandardMaterial({ color: new THREE.Color(item.color ?? '#D2D7D4'), roughness: 0.5, metalness: 0.15 }),
      )
      doorPanel.position.set(width * 0.48, height * 0.5, 0)
      doorPanel.castShadow = true
      pivot.add(doorPanel)
      const handle = new THREE.Mesh(
        new THREE.BoxGeometry(0.022, height * 0.32, 0.025),
        new THREE.MeshStandardMaterial({ color: 0x7c8984, roughness: 0.3, metalness: 0.55 }),
      )
      handle.position.set(width * 0.88, height * 0.52, 0.04)
      pivot.add(handle)
      const interiorLight = new THREE.PointLight(0xffe3a8, 0, 2.2, 2)
      interiorLight.position.set(0, height * 0.55, depth * 0.2)
      group.add(interiorLight)
      group.add(pivot)
      this.fridgeUnits.set(item.id, {
        pivot,
        target: 0,
        interiorLight,
        interiorGlow: cavityMaterial,
        fade: this.makeNearFade(doorPanel, pivot),
      })
      this.addPickData(group, 'fridge', item.id, item.name, roomId)
    } else if (item.type === 'wardrobe') {
      this.addBox(group, width, height, depth, item.color, 0, height / 2, 0)
      this.addBox(group, width * 0.92, 0.025, 0.02, '#806A50', 0, height * 0.55, depth / 2 + 0.01)
      this.addBox(group, 0.018, height * 0.85, 0.025, '#806A50', 0, height / 2, depth / 2 + 0.012)
    } else if (item.type === 'washing_machine') {
      this.addBox(group, width, height, depth, '#D9DCD8', 0, height / 2, 0)
      const drum = new THREE.Group()
      drum.position.set(0, height * 0.54, depth / 2 + 0.016)
      const ring = new THREE.Mesh(
        new THREE.CylinderGeometry(width * 0.29, width * 0.29, 0.025, 28),
        new THREE.MeshStandardMaterial({ color: 0x829BA0, roughness: 0.22, metalness: 0.3 }),
      )
      ring.rotation.x = Math.PI / 2
      drum.add(ring)
      for (let index = 0; index < 3; index += 1) {
        const paddle = new THREE.Mesh(
          new THREE.BoxGeometry(width * 0.055, width * 0.16, 0.012),
          new THREE.MeshStandardMaterial({ color: 0xb9c8c6, roughness: 0.4 }),
        )
        paddle.position.set(Math.cos((index * Math.PI * 2) / 3) * width * 0.13, Math.sin((index * Math.PI * 2) / 3) * width * 0.13, 0.02)
        paddle.rotation.z = (index * Math.PI * 2) / 3
        drum.add(paddle)
      }
      group.add(drum)
      const status = new THREE.MeshStandardMaterial({
        color: 0x2f4a42,
        emissive: new THREE.Color(0x000000),
        emissiveIntensity: 0,
        roughness: 0.25,
      })
      const led = new THREE.Mesh(new THREE.BoxGeometry(width * 0.12, 0.012, 0.008), status)
      led.position.set(width * 0.3, height * 0.93, depth / 2 + 0.018)
      group.add(led)
      this.washerUnits.set(item.id, { drum, status, speed: 0 })
      this.addPickData(group, 'washer', item.id, item.name, roomId)
    } else if (item.type === 'chair') {
      this.addBox(group, width * 0.86, 0.06, depth * 0.8, item.color, 0, height * 0.55, 0)
      this.addBox(group, width * 0.86, height * 0.45, 0.06, item.color, 0, height * 0.75, -depth * 0.34)
      for (const [x, z] of [
        [-width * 0.33, -depth * 0.3],
        [width * 0.33, -depth * 0.3],
        [-width * 0.33, depth * 0.3],
        [width * 0.33, depth * 0.3],
      ]) {
        this.addBox(group, 0.035, height * 0.55, 0.035, '#6F5F4C', x, height * 0.275, z)
      }
      this.addPickData(group, 'seat', item.id, item.name, roomId)
    } else if (item.type === 'lamp') {
      this.addBox(group, width * 0.45, 0.035, depth * 0.45, '#5B5D56', 0, 0.018, 0)
      this.addBox(group, 0.025, height * 0.82, 0.025, '#70674F', 0, height * 0.42, 0)
      const shade = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.16, 0.18, 20, 1, true),
        new THREE.MeshStandardMaterial({
          color: 0xE1BE76,
          roughness: 0.58,
          side: THREE.DoubleSide,
          emissive: new THREE.Color(0xFFC45A),
          emissiveIntensity: 0.28,
        }),
      )
      shade.position.y = height * 0.86
      group.add(shade)
      const bulbMaterial = new THREE.MeshStandardMaterial({
        color: 0xFFF1C7,
        emissive: new THREE.Color(0xFFC45A),
        emissiveIntensity: 1.1,
        roughness: 0.2,
      })
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), bulbMaterial)
      bulb.position.y = height * 0.86
      group.add(bulb)
      const light = new THREE.PointLight(0xffc76b, 3.5, 4.2, 1.9)
      light.position.set(0, height * 0.86, 0)
      group.add(light)
      this.lightUnits.set(`lamp-${item.id}`, { light, bulb: bulbMaterial })
      this.addPickData(group, 'light', `lamp-${item.id}`, item.name, roomId)
    }

    return group
  }

  private buildDoor(door: SceneDoor): THREE.Group {
    const group = new THREE.Group()
    group.position.set(door.center.x * CM, 0, door.center.y * CM)
    group.rotation.y = -door.angle
    const width = door.width * CM
    const height = door.height * CM
    const frameMaterial = new THREE.MeshStandardMaterial({ color: 0xd7c8ae, roughness: 0.72 })
    const doorMaterial = new THREE.MeshStandardMaterial({ color: 0x9f6746, roughness: 0.65 })
    const trimThickness = 0.045
    const trimDepth = 0.08

    const sideGeometry = new THREE.BoxGeometry(trimThickness, height, trimDepth)
    for (const side of [-1, 1]) {
      const sideMesh = new THREE.Mesh(sideGeometry, frameMaterial)
      sideMesh.position.set(side * (width / 2 + trimThickness / 2), height / 2, 0)
      sideMesh.castShadow = true
      group.add(sideMesh)
    }
    const top = new THREE.Mesh(new THREE.BoxGeometry(width + trimThickness * 2, trimThickness, trimDepth), frameMaterial)
    top.position.set(0, height + trimThickness / 2, 0)
    top.castShadow = true
    group.add(top)

    const hingeX = door.swing === 'left' ? -width / 2 : width / 2
    const pivot = new THREE.Group()
    pivot.position.set(hingeX, 0, 0)
    const sign = door.swing === 'left' ? -1 : 1
    const initialAngle = this.interactionState.doors[door.id] ?? DEFAULT_DOOR_ANGLE
    const initialRadians = (initialAngle * Math.PI) / 180
    pivot.rotation.y = sign * initialRadians
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.035), doorMaterial)
    leaf.position.set(door.swing === 'left' ? width / 2 : -width / 2, height / 2, 0)
    leaf.castShadow = true
    leaf.receiveShadow = true
    pivot.add(leaf)

    const inset = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.62, height * 0.52, 0.008),
      new THREE.MeshStandardMaterial({ color: 0xb47c57, roughness: 0.76 }),
    )
    inset.position.set(0, 0.04, 0.022)
    leaf.add(inset)

    const handle = new THREE.Mesh(
      new THREE.SphereGeometry(0.025, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0x8a7556, roughness: 0.32, metalness: 0.55 }),
    )
    handle.position.set(door.swing === 'left' ? width * 0.39 : -width * 0.39, 0.02, 0.045)
    leaf.add(handle)
    group.add(pivot)
    this.doorPivots.set(door.id, {
      pivot,
      sign,
      current: sign * initialRadians,
      target: sign * initialRadians,
      fade: this.makeNearFade(leaf, leaf),
    })

    const threshold = new THREE.Mesh(
      new THREE.BoxGeometry(width, 0.025, 0.09),
      new THREE.MeshStandardMaterial({ color: 0x8b806c, roughness: 0.85 }),
    )
    threshold.position.y = 0.01
    group.add(threshold)
    this.addPickData(group, 'door', door.id, `门 · ${door.width} cm`, null)
    return group
  }

  private buildWindow(window: SceneWindow): THREE.Group {
    const group = new THREE.Group()
    group.position.set(window.center.x * CM, 0, window.center.y * CM)
    group.rotation.y = -window.angle
    const width = window.width * CM
    const height = window.height * CM
    const sill = Math.max(0.2, window.sill * CM)
    const frameMaterial = new THREE.MeshStandardMaterial({ color: 0xd9d7cc, roughness: 0.48, metalness: 0.15 })
    const glassMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x9fcbd4,
      transparent: true,
      opacity: 0.48,
      roughness: 0.08,
      metalness: 0,
      transmission: 0.55,
      thickness: 0.02,
    })
    const glass = new THREE.Mesh(new THREE.BoxGeometry(width - 0.05, height - 0.04, 0.018), glassMaterial)
    glass.position.set(0, sill + height / 2, 0)
    group.add(glass)

    const frameWidth = 0.05
    const depth = 0.075
    const bars = [
      { w: width, h: frameWidth, x: 0, y: sill + height - frameWidth / 2 },
      { w: width, h: frameWidth, x: 0, y: sill + frameWidth / 2 },
      { w: frameWidth, h: height, x: -width / 2 + frameWidth / 2, y: sill + height / 2 },
      { w: frameWidth, h: height, x: width / 2 - frameWidth / 2, y: sill + height / 2 },
      { w: frameWidth * 0.7, h: height - frameWidth * 2, x: 0, y: sill + height / 2 },
    ]
    for (const bar of bars) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(bar.w, bar.h, depth), frameMaterial)
      mesh.position.set(bar.x, bar.y, 0)
      mesh.castShadow = true
      group.add(mesh)
    }
    const sillMesh = new THREE.Mesh(new THREE.BoxGeometry(width + 0.12, 0.045, 0.18), frameMaterial)
    sillMesh.position.set(0, sill - 0.025, 0.025)
    sillMesh.castShadow = true
    group.add(sillMesh)
    this.windowUnits.set(window.id, { glass: glassMaterial, mesh: glass, baseZ: glass.position.z })
    this.addPickData(group, 'window', window.id, `窗 · ${window.width} cm`, null)
    return group
  }

  private buildPendant(room: SceneRoom): THREE.Group {
    const group = new THREE.Group()
    group.position.set((room.x + room.width / 2) * CM, 0, (room.z + room.depth / 2) * CM)

    const canopyMaterial = new THREE.MeshStandardMaterial({ color: 0x3e463f, roughness: 0.52, metalness: 0.32 })
    const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.025, 24), canopyMaterial)
    canopy.position.y = 2.785
    group.add(canopy)

    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.18, 8), canopyMaterial)
    cord.position.y = 2.685
    group.add(cord)

    const shade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.075, 0.19, 0.16, 24, 1, true),
      new THREE.MeshStandardMaterial({
        color: 0x4a5148,
        roughness: 0.46,
        metalness: 0.26,
        side: THREE.DoubleSide,
      }),
    )
    shade.position.y = 2.525
    shade.castShadow = true
    group.add(shade)

    const bulbMaterial = new THREE.MeshStandardMaterial({
      color: 0xfff2d4,
      emissive: new THREE.Color(0xffdf9e),
      emissiveIntensity: 1.8,
      roughness: 0.3,
    })
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), bulbMaterial)
    bulb.position.y = 2.455
    group.add(bulb)

    const light = new THREE.PointLight(0xffd89a, 4.2, 6.5, 1.8)
    light.position.set(0, 2.42, 0)
    group.add(light)
    const lightId = `light-${room.id}`
    this.lightUnits.set(lightId, { light, bulb: bulbMaterial })
    this.addPickData(group, 'light', lightId, `${room.name} 吸顶灯`, room.id)

    const proxy = new THREE.Mesh(
      new THREE.SphereGeometry(0.3, 10, 8),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    )
    proxy.position.y = 2.45
    group.add(proxy)
    return group
  }

  private buildOpenings(plan: ScenePlan): void {
    if (!this.root) return
    for (const door of plan.doors) {
      const group = this.buildDoor(door)
      this.openingGroups.push(group)
      this.root.add(group)
    }
    for (const window of plan.windows) {
      const group = this.buildWindow(window)
      this.openingGroups.push(group)
      this.root.add(group)
    }
    for (const group of this.openingGroups) {
      group.traverse((object) => {
        const mesh = object as THREE.Mesh
        const material = mesh.material
        if (!material) return
        const materials = Array.isArray(material) ? material : [material]
        for (const item of materials) {
          if (!this.openingMaterials.includes(item)) this.openingMaterials.push(item)
        }
      })
    }
    for (const room of plan.rooms) {
      if (plan.corridorRoomIds.includes(room.id)) continue
      this.root.add(this.buildPendant(room))
    }
  }

  private buildRoof(plan: ScenePlan): void {
    if (!this.root) return
    const width = (plan.bounds.maxX - plan.bounds.minX) * CM + 0.18
    const depth = (plan.bounds.maxZ - plan.bounds.minZ) * CM + 0.18
    const centerX = ((plan.bounds.minX + plan.bounds.maxX) / 2) * CM
    const centerZ = ((plan.bounds.minZ + plan.bounds.maxZ) / 2) * CM
    const roofY = (plan.roof.height + ROOF_THICKNESS_CM / 2) * CM

    // 物理屋顶：即使视觉上隐藏，仍参与 shadow map，防止太阳光穿透屋顶。
    const shadowMaterial = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    const shadowRoof = new THREE.Mesh(
      new THREE.BoxGeometry(width, ROOF_THICKNESS_CM * CM, depth),
      shadowMaterial,
    )
    shadowRoof.position.set(centerX, roofY, centerZ)
    shadowRoof.castShadow = true
    shadowRoof.receiveShadow = false
    this.root.add(shadowRoof)
    this.roofShadow = shadowRoof

    const visualMaterial = new THREE.MeshStandardMaterial({
      color: 0xe8e0d1,
      roughness: 0.9,
      metalness: 0,
      transparent: true,
      opacity: 0.17,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const visualRoof = new THREE.Mesh(new THREE.BoxGeometry(width, 0.035, depth), visualMaterial)
    visualRoof.position.set(centerX, roofY - 0.03, centerZ)
    visualRoof.receiveShadow = false
    visualRoof.castShadow = false
    visualRoof.visible = this.roofVisible
    this.root.add(visualRoof)
    this.roofVisual = visualRoof
  }

  private buildContextMassing(plan: ScenePlan): void {
    if (!this.root) return
    const group = new THREE.Group()
    const centerX = ((plan.bounds.minX + plan.bounds.maxX) / 2) * CM
    const centerZ = ((plan.bounds.minZ + plan.bounds.maxZ) / 2) * CM
    const modelWidth = (plan.bounds.maxX - plan.bounds.minX) * CM
    const modelDepth = (plan.bounds.maxZ - plan.bounds.minZ) * CM
    const material = new THREE.MeshStandardMaterial({ color: 0xb7b5a9, roughness: 1, metalness: 0 })
    const blocks = [
      { x: centerX - modelWidth * 0.72, z: centerZ - modelDepth * 0.55, w: 3.2, h: 7.5, d: 4.2 },
      { x: centerX + modelWidth * 0.7, z: centerZ - modelDepth * 0.38, w: 4.8, h: 5.8, d: 3.4 },
      { x: centerX - modelWidth * 0.2, z: centerZ - modelDepth * 0.95, w: 5.8, h: 9.2, d: 3.2 },
    ]
    for (const block of blocks) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(block.w, block.h, block.d), material)
      mesh.position.set(block.x, block.h / 2, block.z)
      mesh.castShadow = true
      mesh.receiveShadow = true
      group.add(mesh)
    }
    group.userData.contextMassing = true
    this.root.add(group)
    this.contextMassing = group
  }

  private buildLabels(plan: ScenePlan): void {
    if (!this.root) return
    const group = new THREE.Group()
    group.name = 'room-labels'
    this.roomLabelSprites.clear()
    for (const room of plan.rooms) {
      const isCorridor = plan.corridorRoomIds.includes(room.id)
      const sprite = makeLabelSprite(room.name, room.areaM2, room.color, room.functionLabel)
      if (isCorridor) sprite.scale.set(1.4, 0.52, 1)
      sprite.position.set(
        (room.x + room.width / 2) * CM,
        isCorridor ? 0.5 : 1.85,
        (room.z + room.depth / 2) * CM,
      )
      group.add(sprite)
      this.roomLabelSprites.set(room.id, sprite)
    }
    this.root.add(group)
    this.labelGroup = group
    this.updateLabelVisibility()
  }

  private updateShadowFrustum(): void {
    if (!this.scenePlan) return
    const size = Math.max(
      (this.scenePlan.bounds.maxX - this.scenePlan.bounds.minX) * CM,
      (this.scenePlan.bounds.maxZ - this.scenePlan.bounds.minZ) * CM,
    )
    const extent = Math.max(10, size * 1.35)
    const camera = this.sunLight.shadow.camera
    camera.left = -extent
    camera.right = extent
    camera.top = extent
    camera.bottom = -extent
    camera.near = 0.5
    camera.far = 60
    camera.updateProjectionMatrix()
  }

  private updateSky(top: string, bottom: string): void {
    if (!this.scenePlan) return
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 512
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const gradient = ctx.createLinearGradient(0, 0, 0, 512)
    gradient.addColorStop(0, top)
    gradient.addColorStop(1, bottom)
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 64, 512)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    if (this.skyTexture) this.skyTexture.dispose()
    this.skyTexture = texture
    this.scene.background = texture
  }

  setLighting(lighting: LightingState): void {
    this.currentLighting = { ...lighting }
    const level = this.currentFloorLevel
    const appearance = appearanceForTime(lighting.time, level)
    const center = this.scenePlan
      ? {
          x: ((this.scenePlan.bounds.minX + this.scenePlan.bounds.maxX) / 2) * CM,
          z: ((this.scenePlan.bounds.minZ + this.scenePlan.bounds.maxZ) / 2) * CM,
          y: 0.65,
        }
      : { x: 0, z: 0, y: 0.65 }
    const radius = Math.max(8, this.modelSize() * 0.9)
    const angles: SunAngles = effectiveSunAngles(
      { azimuth: lighting.azimuth, elevation: lighting.elevation },
      level,
    )
    const position = sunPosition(angles.azimuth, angles.elevation, radius)
    this.sunLight.position.set(center.x + position.x, position.y, center.z + position.z)
    this.sunLight.target.position.set(center.x, center.y, center.z)
    this.sunLight.target.updateMatrixWorld()
    this.sunLight.color.set(appearance.color)
    this.sunLight.intensity = appearance.intensity
    this.hemiLight.intensity = appearance.ambientIntensity
    this.renderer.toneMappingExposure = appearance.exposure
    this.fillLight.intensity = 0.2 + appearance.ambientIntensity * 0.25
    this.updateSky(appearance.backgroundTop, appearance.backgroundBottom)
    this.renderer.shadowMap.needsUpdate = true
  }

  setFloorLevel(level: FloorLevel): void {
    this.currentFloorLevel = level
    if (this.contextMassing) {
      const factor = level === 'ground' ? 1 : level === 'middle' ? 0.82 : 0.54
      this.contextMassing.scale.y = factor
    }
    this.setLighting(this.currentLighting)
  }

  setRoofVisible(visible: boolean): void {
    this.roofVisible = visible
    // A half-height dollhouse cannot carry a roof; the roof returns as soon as
    // the user switches back to full walls.
    if (this.roofVisual) this.roofVisual.visible = visible && this.wallMode === 'full'
    // 物理屋顶永远保留在场景中，视觉开关不改变 shadow caster。
    if (this.roofShadow) this.roofShadow.visible = true
  }

  /** Sims 4 build-mode wall states: full / cutaway / down. */
  setWallMode(mode: WallDisplayMode): void {
    this.wallMode = mode
    this.applyWallMode()
    if (this.roofVisual) this.roofVisual.visible = this.roofVisible && mode === 'full'
  }

  getWallMode(): WallDisplayMode {
    return this.wallMode
  }

  private applyWallMode(): void {
    const cutHeight = 1.14
    for (const record of this.wallRecords) {
      const visible = this.wallMode !== 'down'
      record.mesh.visible = visible
      record.edges.visible = visible
      if (!visible) continue
      if (this.wallMode === 'full') {
        record.mesh.scale.y = 1
        record.mesh.position.y = record.baseY
        record.edges.scale.y = 1
        record.edges.position.y = record.baseY
        continue
      }
      const height = Math.min(record.height, Math.max(0, cutHeight - record.bottom))
      if (height < 0.02) {
        record.mesh.visible = false
        record.edges.visible = false
        continue
      }
      const scale = height / record.height
      record.mesh.scale.y = scale
      record.mesh.position.y = record.bottom + height / 2
      record.edges.scale.y = scale
      record.edges.position.y = record.bottom + height / 2
    }
    // Cutaway is a real horizontal section: doors and windows below 1.14 m
    // stay visible while their upper halves are clipped by a local plane.
    // "No walls" still hides complete opening groups.
    const clipped = this.wallMode === 'cutaway'
    this.openingClipPlanes = clipped ? [this.openingClipPlane] : []
    for (const material of this.openingMaterials) {
      material.clippingPlanes = this.openingClipPlanes
      material.clipShadows = clipped
      material.needsUpdate = true
    }
    for (const group of this.openingGroups) group.visible = this.wallMode !== 'down'
  }

  applyInteractions(state: SceneInteractionState): void {
    this.interactionState = {
      doors: { ...state.doors },
      windows: { ...state.windows },
      tvs: { ...state.tvs },
      lights: { ...state.lights },
      stoves: { ...state.stoves },
      faucets: { ...state.faucets },
      fridges: { ...state.fridges },
      washers: { ...state.washers },
    }
    for (const [id] of this.doorPivots) this.setDoorAngle(id, this.interactionState.doors[id] ?? DEFAULT_DOOR_ANGLE)
    for (const [id] of this.windowUnits) this.setWindowOpen(id, this.interactionState.windows[id] ?? 0)
    for (const [id] of this.tvUnits) this.setTvPower(id, this.interactionState.tvs[id] ?? false)
    for (const [id] of this.lightUnits) this.setLightPower(id, this.interactionState.lights[id] ?? true)
    for (const [id] of this.stoveUnits) this.setStovePower(id, this.interactionState.stoves[id] ?? false)
    for (const [id] of this.faucetUnits) this.setFaucetPower(id, this.interactionState.faucets[id] ?? false)
    for (const [id] of this.fridgeUnits) this.setFridgeOpen(id, this.interactionState.fridges[id] ?? false)
    for (const [id] of this.washerUnits) this.setWasherRunning(id, this.interactionState.washers[id] ?? false)
  }

  setFridgeOpen(id: string, open: boolean): void {
    const record = this.fridgeUnits.get(id)
    if (!record) return
    record.target = open ? -1.85 : 0
    record.interiorLight.intensity = open ? 1.8 : 0
    record.interiorGlow.emissive.setHex(open ? 0xffd88a : 0x000000)
    record.interiorGlow.emissiveIntensity = open ? 0.55 : 0
  }

  setWasherRunning(id: string, running: boolean): void {
    const record = this.washerUnits.get(id)
    if (!record) return
    record.speed = running ? 3.4 : 0
    record.status.emissive.setHex(running ? 0x59d7c2 : 0x000000)
    record.status.emissiveIntensity = running ? 1.4 : 0
  }

  setDoorAngle(id: string, angle: DoorOpenAngle): void {
    const record = this.doorPivots.get(id)
    if (!record) return
    const radians = (angle * Math.PI) / 180
    record.target = record.sign * radians
  }

  setWindowOpen(id: string, ratio: WindowOpenRatio): void {
    const record = this.windowUnits.get(id)
    if (!record) return
    const amount = ratio / 90
    record.glass.opacity = 0.48 - amount * 0.26
    record.glass.color.set(ratio ? 0x84c5d2 : 0x9fcbd4)
    record.mesh.position.z = record.baseZ + amount * 0.075
  }

  setTvPower(id: string, on: boolean): void {
    const record = this.tvUnits.get(id)
    if (!record) return
    record.screen.emissive.set(on ? 0x7ba9db : 0x000000)
    record.screen.emissiveIntensity = on ? 1.6 : 0
    record.screen.color.set(on ? 0x4f84b8 : 0x101817)
    record.light.intensity = on ? 2.8 : 0
  }

  setLightPower(id: string, on: boolean): void {
    const record = this.lightUnits.get(id)
    if (!record) return
    record.light.intensity = on ? (id.startsWith('lamp-') ? 3.5 : 4.2) : 0
    record.bulb.emissiveIntensity = on ? 1.8 : 0.08
  }

  setStovePower(id: string, on: boolean): void {
    const record = this.stoveUnits.get(id)
    if (!record) return
    record.burner.emissive.set(on ? 0xff5b35 : 0x000000)
    record.burner.emissiveIntensity = on ? 1.9 : 0
  }

  setFaucetPower(id: string, on: boolean): void {
    const record = this.faucetUnits.get(id)
    if (!record) return
    record.stream.visible = on
    record.stream.scale.y = on ? 1 : 0.1
  }

  /**
   * First-person "walk the flat" mode. It is deliberately lightweight:
   * pointer-lock mouse look, WASD, sprint, jump and axis-sliding collision.
   * No character model, networking or full rigid-body physics.
   */
  setWalkPose(pose: WalkPose | null): void {
    if (pose === null || !isWalkPose(pose)) {
      this.walkPoseInitialized = false
      return
    }
    this.walkPose = { ...pose, pitch: clampPitch(pose.pitch) }
    this.walkPose.y = Math.max(WALK_EYE_HEIGHT, this.walkPose.y)
    this.walkPoseInitialized = true
    this.walkPosture = 'standing'
    this.postureFurnitureId = null
    if (this.walkMode) this.syncWalkCamera()
  }

  exitWalkMode(): void {
    if (!this.walkMode) return
    this.standUp()
    this.walkMode = false
    if (this.handGroup) this.handGroup.visible = false
    this.walkLocked = false
    this.walkKeys.clear()
    document.removeEventListener('keydown', this.onWalkKeyDown)
    document.removeEventListener('keyup', this.onWalkKeyUp)
    document.removeEventListener('mousemove', this.onWalkMouseMove)
    if (document.pointerLockElement === this.renderer.domElement) {
      try {
        document.exitPointerLock()
      } catch {
        // Browser may refuse when the document is not focused.
      }
    }
    this.controls.enabled = true
    const forward = new THREE.Vector3()
    this.camera.getWorldDirection(forward)
    this.controls.target.copy(this.camera.position).addScaledVector(forward, 3)
    this.controls.update()
    this.renderer.domElement.style.cursor = 'grab'
    this.setRoofVisible(this.preWalkRoofVisible)
    this.setWallMode(this.preWalkWallMode)
    this.callbacks.onWalkStateChange?.({ active: false, locked: false })
  }

  private enterWalkMode(): void {
    if (this.walkMode) return
    this.walkMode = true
    this.walkLocked = false
    this.walkKeys.clear()
    this.controls.enabled = false
    this.renderer.domElement.style.cursor = 'crosshair'
    this.preWalkRoofVisible = this.roofVisible
    this.preWalkWallMode = this.wallMode
    // First person must never see the dollhouse cut line.
    this.setWallMode('full')
    // A ceiling makes the first-person view read as an interior. Without it,
    // looking up exposes the sky and the "real room" illusion collapses.
    this.setRoofVisible(true)
    document.addEventListener('keydown', this.onWalkKeyDown)
    document.addEventListener('keyup', this.onWalkKeyUp)
    document.addEventListener('mousemove', this.onWalkMouseMove)

    if (!this.walkPoseInitialized) {
      const view = this.presetView('walkthrough')
      const direction = view.target.clone().sub(view.position)
      this.walkPose = {
        x: view.position.x,
        y: WALK_EYE_HEIGHT,
        z: view.position.z,
        yaw: Math.atan2(-direction.x, -direction.z),
        // Orbit presets often aim at a table or bed, which would start the
        // first-person camera staring at the floor. Keep the horizon near eye
        // level so the room reads like a place you are standing in.
        pitch: THREE.MathUtils.clamp(clampPitch(Math.asin(direction.clone().normalize().y)), -0.14, 0.08),
      }
      this.walkPoseInitialized = true
    }
    this.walkVelocityY = 0
    this.walkOnGround = true
    this.camera.fov = 68
    this.camera.updateProjectionMatrix()
    this.syncWalkCamera()
    this.callbacks.onWalkStateChange?.({ active: true, locked: false })
  }

  private handleWalkKey(event: KeyboardEvent, pressed: boolean): void {
    if (!this.walkMode) return
    const key = event.key.toLowerCase()
    if (['w', 'a', 's', 'd', 'shift', ' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
      if (pressed) {
        if (this.walkPosture !== 'standing') this.standUp()
        if (this.walkLocked) event.preventDefault()
        this.walkKeys.add(key)
      } else {
        this.walkKeys.delete(key)
      }
    }
    if (pressed && key === 'escape' && this.walkLocked) {
      this.standUp()
      try {
        document.exitPointerLock()
      } catch {
        // Ignore browsers that manage Esc themselves.
      }
    }
    if (pressed && key === 'e') {
      if (this.walkPosture !== 'standing') {
        this.standUp()
        return
      }
      const pick = this.pickWalkTarget(2.8)
      if (!pick) return
      if (pick.kind === 'seat' || pick.kind === 'bed') {
        this.usePostureFurniture(pick)
        return
      }
      this.callbacks.onWalkInteract?.(pick)
    }
  }

  private emitPosture(posture: WalkPosture, label: string): void {
    if (import.meta.env.DEV) {
      const w = window as unknown as { __walkEvents?: string[] }
      w.__walkEvents = w.__walkEvents ?? []
      w.__walkEvents.push(`${Math.round(performance.now())} ${posture} ${label}`)
    }
    this.callbacks.onWalkPostureChange?.({ posture, label })
  }

  private usePostureFurniture(pick: ViewerPickInfo): void {
    const item = this.scenePlan?.furniture.find((candidate) => candidate.id === pick.objectId)
    if (!item) return
    const radians = (item.rotation * Math.PI) / 180
    const forwardX = -Math.sin(radians)
    const forwardZ = Math.cos(radians)
    const yaw = Math.atan2(-forwardX, -forwardZ)
    const centerX = item.x * CM
    const centerZ = item.z * CM
    this.walkKeys.clear()
    this.walkVelocityY = 0
    this.walkOnGround = true
    this.postureFurnitureId = item.id
    if (pick.kind === 'seat') {
      this.walkPosture = 'seated'
      const seatHeight = item.type === 'sofa' ? 0.42 : Math.max(0.36, item.height * CM * 0.55)
      const eyeY = seatHeight + 0.8
      this.startPostureTween(eyeY, -0.03)
      // Sit slightly back against the backrest, and look into the room instead
      // of straight into the wall the chair happens to face.
      const seatX = centerX - forwardX * 0.07
      const seatZ = centerZ - forwardZ * 0.07
      const seatYaw = this.pickSeatYaw(seatX, seatZ, yaw, item.roomId)
      this.walkPose = { x: seatX, y: eyeY, z: seatZ, yaw: seatYaw, pitch: -0.03 }
      this.emitPosture('seated', pick.label)
    } else {
      this.walkPosture = 'sleeping'
      const bedHeight = Math.max(0.62, item.height * CM * 0.7)
      this.startPostureTween(bedHeight, 1.18)
      this.walkPose = { x: centerX, y: bedHeight, z: centerZ, yaw, pitch: 1.18 }
      this.emitPosture('sleeping', pick.label)
    }
    this.syncWalkCamera()
    this.callbacks.onWalkFocusChange?.(null)
    this.walkFocusKey = ''
  }

  /** Public hook so the HUD can auto-wake the player after a short sleep cut. */
  standUpFromFurniture(): void {
    if (!this.walkMode) return
    this.standUp()
  }

  /**
   * Where the player should look after getting up. A doorway 1 m away fills
   * the whole screen with a door panel, so candidates closer than 2 m are
   * rejected outright and the caller falls back to "longest sightline".
   */
  private wakeLookTarget(item: SceneFurniture): { x: number; z: number } | null {
    const room = this.scenePlan?.rooms.find((candidate) => candidate.id === item.roomId)
    if (!room) return null
    const cx = (room.x + room.width / 2) * CM
    const cz = (room.z + room.depth / 2) * CM
    const halfW = (room.width * CM) / 2 + 0.8
    const halfD = (room.depth * CM) / 2 + 0.8
    const inside = (point: { x: number; y: number }) =>
      Math.abs(point.x - cx) <= halfW && Math.abs(point.y - cz) <= halfD
    const originX = item.x * CM
    const originZ = item.z * CM
    const candidates: Array<{ point: { x: number; y: number }; bonus: number }> = []
    for (const door of this.scenePlan?.doors ?? []) candidates.push({ point: door.center, bonus: 1.25 })
    for (const window of this.scenePlan?.windows ?? []) candidates.push({ point: window.center, bonus: 1.0 })
    candidates.push({ point: { x: cx, y: cz }, bonus: 0.6 })
    let best: { point: { x: number; y: number }; score: number } | null = null
    for (const candidate of candidates) {
      if (!inside(candidate.point)) continue
      const distance = Math.hypot(candidate.point.x - originX, candidate.point.y - originZ)
      if (distance < 2 || distance > 7) continue
      const score = candidate.bonus + Math.min(distance, 4.5) * 0.3
      if (!best || score > best.score) best = { point: candidate.point, score }
    }
    return best ? { x: best.point.x, z: best.point.y } : null
  }

  /** How far can we see along that yaw before something blocks the view. */
  private clearanceDistance(x: number, z: number, yaw: number, max = 2.4): number {
    const forward = walkForward(yaw, 0)
    for (let step = 0.2; step <= max; step += 0.2) {
      if (collidesAt(x + forward.x * step, z + forward.z * step, WALK_RADIUS, this.walkWorld)) {
        return step
      }
    }
    return max
  }

  /** How far a door or window sits straight ahead, so seats do not stare into a leaf. */
  private openingAhead(x: number, z: number, yaw: number, max = 2.4): number {
    const forward = walkForward(yaw, 0)
    const points = [
      ...(this.scenePlan?.doors ?? []).map((door) => door.center),
      ...(this.scenePlan?.windows ?? []).map((window) => window.center),
    ]
    let nearest = max
    for (const point of points) {
      const dx = point.x - x
      const dz = point.y - z
      const ahead = dx * forward.x + dz * forward.z
      if (ahead <= 0.2 || ahead > max) continue
      const lateral = Math.abs(dx * forward.z - dz * forward.x)
      if (lateral < 0.6) nearest = Math.min(nearest, ahead)
    }
    return nearest
  }

  /** Distance to the nearest doorway, used to avoid waking up against a leaf. */
  private doorGap(x: number, z: number): number {
    let nearest = Number.POSITIVE_INFINITY
    for (const door of this.scenePlan?.doors ?? []) {
      nearest = Math.min(nearest, Math.hypot(door.center.x - x, door.center.y - z))
    }
    return nearest
  }

  /**
   * Usable view distance in a direction: walls stop the eye, but a door or
   * window leaf 1 m away is just as bad — it fills the screen even though it
   * is not a collider.
   */
  private viewClarity(x: number, z: number, yaw: number): number {
    return Math.min(this.clearanceDistance(x, z, yaw), this.openingAhead(x, z, yaw))
  }

  /**
   * Seats look into the room they belong to. Facing "backrest opposite" made
   * chairs in small rooms stare straight out through an open side into a
   * neighbour's door leaf; looking at the room centre keeps the view indoors.
   */
  private pickSeatYaw(x: number, z: number, baseYaw: number, roomId: string | null): number {
    const room = roomId ? this.scenePlan?.rooms.find((candidate) => candidate.id === roomId) : null
    const anchorYaw = room
      ? Math.atan2(-((room.x + room.width / 2) * CM - x), -((room.z + room.depth / 2) * CM - z))
      : baseYaw
    let bestYaw = anchorYaw
    let bestScore = -Infinity
    for (const offset of [0, 0.35, -0.35, 0.7, -0.7, 1, -1]) {
      const yaw = anchorYaw + offset
      const clarity = this.viewClarity(x, z, yaw)
      const score = clarity - Math.abs(offset) * 0.12
      if (score > bestScore) {
        bestScore = score
        bestYaw = yaw
      }
    }
    return bestYaw
  }

  /**
   * Pick a spot that is both outside the furniture footprint and has a clear
   * step in the direction the player will be looking. Standing up against a
   * wall or on the far side of a bed used to leave every WASD step blocked.
   */
  private findStandingPose(
    item: SceneFurniture,
    forwardX: number,
    forwardZ: number,
  ): { x: number; z: number; yaw: number } {
    const cx = item.x * CM
    const cz = item.z * CM
    const world = this.walkWorld
    const isFree = (x: number, z: number, extra = 0) =>
      !collidesAt(x, z, WALK_RADIUS + 0.02 + extra, world)
    const yawTowards = (x: number, z: number, tx: number, tz: number) => Math.atan2(-(tx - x), -(tz - z))
    const hasClearStep = (x: number, z: number, yaw: number) => {
      const forward = walkForward(yaw, 0)
      return isFree(x + forward.x * 0.45, z + forward.z * 0.45, 0.08)
    }
    const look = this.wakeLookTarget(item)
    const rooms = this.scenePlan?.rooms ?? []
    const insideRoom = (x: number, z: number) =>
      rooms.some(
        (room) =>
          x >= room.x * CM + 0.05 &&
          x <= (room.x + room.width) * CM - 0.05 &&
          z >= room.z * CM + 0.05 &&
          z <= (room.z + room.depth) * CM - 0.05,
      )
    const spots: Array<{ x: number; z: number }> = []
    const directions: Array<[number, number]> = [
      [forwardX, forwardZ],
      [-forwardX, -forwardZ],
      [forwardZ, -forwardX],
      [-forwardZ, forwardX],
    ]
    for (const distance of [0.62, 0.9, 1.2, 1.5, 1.85]) {
      for (const [dirX, dirZ] of directions) {
        spots.push({ x: cx + dirX * distance, z: cz + dirZ * distance })
      }
    }
    for (let radius = 0.4; radius <= 2.6; radius += 0.15) {
      for (let step = 0; step < 24; step += 1) {
        const angle = (step / 24) * Math.PI * 2
        spots.push({ x: cx + Math.cos(angle) * radius, z: cz + Math.sin(angle) * radius })
      }
    }
    // Stay indoors when possible; the corridor chair otherwise popped the
    // player out onto the pavement in front of the block. Score each slot by
    // how far the player can actually see/walk from it, keeping the doorway
    // view as a tie-breaker rather than a hard requirement.
    let best: { x: number; z: number; yaw: number; score: number } | null = null
    for (const requireIndoor of [true, false]) {
      for (const spot of spots) {
        if (requireIndoor && !insideRoom(spot.x, spot.z)) continue
        if (!isFree(spot.x, spot.z)) continue
        const lookDist = look ? Math.hypot(look.x - spot.x, look.z - spot.z) : 0
        // A doorway 1 m away fills the whole screen; only use it as a view
        // target once there is room to actually see it.
        const useLook = look !== null && lookDist >= 2 && lookDist <= 6
        const lookYaw = useLook ? yawTowards(spot.x, spot.z, look!.x, look!.z) : this.walkPose.yaw
        let bestYaw = lookYaw
        let bestClear = useLook ? this.viewClarity(spot.x, spot.z, lookYaw) : 0
        if (!useLook || bestClear < 1.4) {
          for (let step = 0; step < 12; step += 1) {
            const yaw = (step / 12) * Math.PI * 2
            const clear = this.viewClarity(spot.x, spot.z, yaw)
            if (clear > bestClear) {
              bestClear = clear
              bestYaw = yaw
            }
          }
        }
        // Waking up 60 cm from a door leaf is not a nice shot: prefer a spot
        // with some breathing room around the doorway, not just a free capsule.
        const doorGap = this.doorGap(spot.x, spot.z)
        const score =
          bestClear - Math.max(0, 1.8 - doorGap) * 0.8 + (requireIndoor ? 0.35 : 0)
        if (!best || score > best.score) best = { ...spot, yaw: bestYaw, score }
      }
    }
    if (best && hasClearStep(best.x, best.z, best.yaw)) {
      return { x: best.x, z: best.z, yaw: best.yaw }
    }
    // No spot lets us face the doorway; keep a free spot and face any opening.
    const free = spots.find((spot) => isFree(spot.x, spot.z) && insideRoom(spot.x, spot.z)) ??
      spots.find((spot) => isFree(spot.x, spot.z))
    if (free) {
      for (let step = 0; step < 24; step += 1) {
        const yaw = (step / 24) * Math.PI * 2
        if (hasClearStep(free.x, free.z, yaw)) return { x: free.x, z: free.z, yaw }
      }
      return { x: free.x, z: free.z, yaw: this.walkPose.yaw }
    }
    return {
      x: cx + forwardX * 0.62,
      z: cz + forwardZ * 0.62,
      yaw: look ? yawTowards(cx + forwardX * 0.62, cz + forwardZ * 0.62, look.x, look.z) : this.walkPose.yaw,
    }
  }

  private standUp(): void {
    if (this.walkPosture === 'standing') return
    const item = this.postureFurnitureId
      ? this.scenePlan?.furniture.find((candidate) => candidate.id === this.postureFurnitureId)
      : null
    if (item) {
      const radians = (item.rotation * Math.PI) / 180
      const pose = this.findStandingPose(item, -Math.sin(radians), Math.cos(radians))
      this.walkPose.x = pose.x
      this.walkPose.z = pose.z
      this.walkPose.yaw = pose.yaw
    }
    const fromPitch = this.walkPose.pitch
    const toPitch = THREE.MathUtils.clamp(fromPitch, -0.14, 0.08)
    this.postureTween = {
      fromY: this.camera.position.y,
      fromPitch,
      toY: WALK_EYE_HEIGHT,
      toPitch,
      elapsed: 0,
    }
    this.walkPose.y = WALK_EYE_HEIGHT
    this.walkPose.pitch = toPitch
    this.walkPosture = 'standing'
    this.postureFurnitureId = null
    this.syncWalkCamera()
    this.emitPosture('standing', '')
  }

  /** Ease the camera between standing, seated and lying poses instead of a cut. */
  private startPostureTween(toY: number, toPitch: number): void {
    this.postureTween = {
      fromY: this.camera.position.y,
      fromPitch: this.walkPose.pitch,
      toY,
      toPitch,
      elapsed: 0,
    }
  }

  /** Throttled center-ray focus so the HUD can teach E without a frame-by-frame raycast. */
  private updateWalkFocus(now: number): void {
    if (!this.walkMode || !this.walkLocked) {
      if (this.walkFocusKey) {
        this.walkFocusKey = ''
        this.callbacks.onWalkFocusChange?.(null)
      }
      return
    }
    if (now - this.walkFocusAt < 140) return
    this.walkFocusAt = now
    const pick = this.pickWalkTarget(2.8)
    const key = pick ? `${pick.kind}:${pick.objectId}` : ''
    if (key === this.walkFocusKey) return
    this.walkFocusKey = key
    this.callbacks.onWalkFocusChange?.(pick)
  }

  private syncWalkCamera(): void {
    const bob = this.walkOnGround ? Math.sin(this.walkBobPhase) * this.walkBobAmount : 0
    let y = this.walkPose.y
    let pitch = this.walkPose.pitch
    if (this.postureTween) {
      const progress = Math.min(1, this.postureTween.elapsed / 0.34)
      const eased = progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2
      y = this.postureTween.fromY + (this.postureTween.toY - this.postureTween.fromY) * eased
      pitch = this.postureTween.fromPitch + (this.postureTween.toPitch - this.postureTween.fromPitch) * eased
    }
    this.camera.position.set(this.walkPose.x, y + bob, this.walkPose.z)
    this.camera.rotation.order = 'YXZ'
    this.camera.rotation.set(pitch, this.walkPose.yaw, 0)
    this.camera.updateMatrixWorld()
    if (this.handGroup) {
      this.handGroup.visible = this.walkMode && this.walkPosture !== 'sleeping'
      this.handGroup.position.x = 0.27 + Math.sin(this.walkBobPhase) * 0.004
      this.handGroup.position.y = (this.walkPosture === 'seated' ? -0.3 : -0.25) - bob * 1.6
      this.handGroup.rotation.z = 0.16 + Math.sin(this.walkBobPhase * 0.5) * 0.006
    }
  }

  private ensureAudio(): void {
    if (this.audioContext) {
      if (this.audioContext.state === 'suspended') void this.audioContext.resume()
      return
    }
    const AudioCtor = globalThis.AudioContext ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtor) return
    this.audioContext = new AudioCtor()
    const frames = Math.max(1, Math.floor(this.audioContext.sampleRate * 0.14))
    const buffer = this.audioContext.createBuffer(1, frames, this.audioContext.sampleRate)
    const channel = buffer.getChannelData(0)
    for (let index = 0; index < frames; index += 1) {
      const decay = Math.pow(1 - index / frames, 2.4)
      channel[index] = (Math.random() * 2 - 1) * decay
    }
    this.noiseBuffer = buffer
  }

  private playFootstep(weight = 1, landing = false): void {
    if (!this.walkMode || !this.audioContext || !this.noiseBuffer) return
    const now = performance.now()
    if (!landing && now - this.lastStepAt < 90) return
    this.lastStepAt = now
    const context = this.audioContext
    // Floor material changes the timbre: tile is bright and tight, wood is
    // warmer with a short tail, corridor concrete is dull and bass-heavy.
    const room = this.scenePlan?.rooms.find(
      (candidate) =>
        this.walkPose.x >= candidate.x - candidate.width / 2 &&
        this.walkPose.x <= candidate.x + candidate.width / 2 &&
        this.walkPose.z >= candidate.z - candidate.depth / 2 &&
        this.walkPose.z <= candidate.z + candidate.depth / 2,
    )
    const type = room?.functionType ?? 'other'
    const tile = type === 'bathroom' || type === 'kitchen'
    const wood = type === 'bedroom' || type === 'living' || type === 'study'
    const base = landing ? 240 : tile ? 760 : wood ? 470 : 320
    const source = context.createBufferSource()
    source.buffer = this.noiseBuffer
    const filter = context.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = base + Math.random() * (tile ? 220 : 120)
    filter.Q.value = tile ? 1.4 : wood ? 0.7 : 0.4
    const gain = context.createGain()
    const peak = (landing ? 0.11 : tile ? 0.062 : wood ? 0.052 : 0.045) * weight
    const tail = landing ? 0.2 : tile ? 0.08 : wood ? 0.12 : 0.15
    gain.gain.setValueAtTime(0.0001, context.currentTime)
    gain.gain.exponentialRampToValueAtTime(peak, context.currentTime + (tile ? 0.008 : 0.014))
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + tail)
    source.connect(filter)
    filter.connect(gain)
    gain.connect(context.destination)
    source.start()
    source.stop(context.currentTime + tail + 0.06)
  }

  private updateWalk(delta: number): void {
    if (!this.walkMode) return
    if (this.postureTween) {
      this.postureTween.elapsed += delta
      if (this.postureTween.elapsed >= 0.34) this.postureTween = null
    }
    if (this.walkPosture !== 'standing') {
      this.syncWalkCamera()
      return
    }
    let movedDistance = 0
    if (this.walkLocked) {
      const forwardInput = (this.walkKeys.has('w') || this.walkKeys.has('arrowup') ? 1 : 0) -
        (this.walkKeys.has('s') || this.walkKeys.has('arrowdown') ? 1 : 0)
      const sideInput = (this.walkKeys.has('d') || this.walkKeys.has('arrowright') ? 1 : 0) -
        (this.walkKeys.has('a') || this.walkKeys.has('arrowleft') ? 1 : 0)
      if (forwardInput || sideInput) {
        const forward = walkForward(this.walkPose.yaw, 0)
        const rightX = -forward.z
        const rightZ = forward.x
        let dx = forward.x * forwardInput + rightX * sideInput
        let dz = forward.z * forwardInput + rightZ * sideInput
        const length = Math.hypot(dx, dz) || 1
        const speed = this.walkKeys.has('shift') ? WALK_SPRINT_SPEED : WALK_SPEED
        dx = (dx / length) * speed * delta
        dz = (dz / length) * speed * delta
        // Escape valve: if the capsule already overlaps geometry (stood up in a
        // tight corner, layout changed under us), collisions would reject every
        // step and the player would be permanently frozen. Let them walk out.
        const overlapped = collidesAt(this.walkPose.x, this.walkPose.z, WALK_RADIUS, this.walkWorld)
        const moved = overlapped
          ? { x: this.walkPose.x + dx, z: this.walkPose.z + dz, blockedX: false, blockedZ: false }
          : moveWithCollision(
              this.walkPose.x,
              this.walkPose.z,
              dx,
              dz,
              WALK_RADIUS,
              this.walkWorld,
            )
        movedDistance = Math.hypot(moved.x - this.walkPose.x, moved.z - this.walkPose.z)
        this.walkPose.x = moved.x
        this.walkPose.z = moved.z
      }
      if (this.walkKeys.has(' ') && this.walkOnGround) {
        this.walkVelocityY = WALK_JUMP_SPEED
        this.walkOnGround = false
      }
    }

    if (movedDistance > 0.0001 && this.walkOnGround) {
      this.walkBobPhase += delta * (this.walkKeys.has('shift') ? 12.5 : 9.5)
      this.walkBobAmount = Math.min(0.022, this.walkBobAmount + delta * 0.12)
      this.footstepDistance += movedDistance
      const stride = this.walkKeys.has('shift') ? 0.78 : 0.62
      if (this.footstepDistance >= stride) {
        this.footstepDistance = 0
        this.playFootstep(this.walkKeys.has('shift') ? 1.18 : 1)
      }
    } else {
      this.walkBobAmount = Math.max(0, this.walkBobAmount - delta * 0.18)
    }

    this.walkVelocityY += WALK_GRAVITY * delta
    this.walkPose.y += this.walkVelocityY * delta
    if (this.walkPose.y <= WALK_EYE_HEIGHT) {
      if (this.wasAirborne) this.playFootstep(0.72, true)
      this.walkPose.y = WALK_EYE_HEIGHT
      this.walkVelocityY = 0
      this.walkOnGround = true
      this.wasAirborne = false
    } else {
      this.walkOnGround = false
      this.wasAirborne = true
    }
    this.syncWalkCamera()

    const now = performance.now()
    if (now - this.lastWalkPoseEmit > 240) {
      this.lastWalkPoseEmit = now
      this.callbacks.onWalkPoseChange?.({ ...this.walkPose })
    }
  }

  /** 报告定位时把 3D 浮标同步成报告卡人话房名，避免“主卧”点了还显示“房间 10”。 */
  setRoomLabel(roomId: string, label: string, functionLabel = ''): void {
    const room = this.scenePlan?.rooms.find((candidate) => candidate.id === roomId)
    const group = this.labelGroup
    if (!room || !group || !label.trim()) return
    const previous = this.roomLabelSprites.get(roomId)
    if (previous) group.remove(previous)
    const isCorridor = this.scenePlan?.corridorRoomIds.includes(roomId) ?? false
    const sprite = makeLabelSprite(label, room.areaM2, room.color, functionLabel || room.functionLabel)
    if (isCorridor) sprite.scale.set(1.4, 0.52, 1)
    sprite.position.set(
      (room.x + room.width / 2) * CM,
      isCorridor ? 0.5 : 1.85,
      (room.z + room.depth / 2) * CM,
    )
    group.add(sprite)
    this.roomLabelSprites.set(roomId, sprite)
  }

  /** 报告卡“在 3D 中定位”：不重载场景，只移动相机并高亮房间地面。 */
  focusRoom(roomId: string, keepWalk = false, label = '', functionLabel = ''): void {
    const room = this.scenePlan?.rooms.find((candidate) => candidate.id === roomId)
    if (!room) return
    if (label) this.setRoomLabel(roomId, label, functionLabel)
    this.setRoomHighlight(roomId)
    const centerX = (room.x + room.width / 2) * CM
    const centerZ = (room.z + room.depth / 2) * CM
    if (keepWalk && this.walkMode) {
      this.walkPose = {
        x: centerX,
        y: WALK_EYE_HEIGHT,
        z: centerZ,
        yaw: 0,
        pitch: -0.05,
      }
      this.walkPoseInitialized = true
      this.syncWalkCamera()
      this.lastWalkPoseEmit = performance.now()
      this.callbacks.onWalkPoseChange?.({ ...this.walkPose })
      return
    }
    this.exitWalkMode()
    const spread = Math.max(room.width, room.depth) * CM
    this.controls.target.set(centerX, 0.55, centerZ)
    this.camera.position.set(centerX + spread * 0.62, Math.max(2.2, spread * 1.15), centerZ + spread * 0.82)
    this.camera.lookAt(centerX, 0.55, centerZ)
    this.controls.update()
  }

  getHighlightedRoomId(): string | null {
    return this.highlightedRoomId
  }

  setRoomHighlight(roomId: string | null): void {
    this.highlightedRoomId = roomId
    const accent = new THREE.Color(0xe4623f)
    for (const [id, material] of this.roomFloors) {
      const active = id === roomId
      material.emissive.copy(active ? accent : new THREE.Color(0x000000))
      material.emissiveIntensity = active ? 0.48 : 0
    }
  }

  applyCameraPreset(preset: CameraPresetId): void {
    const previousPreset = this.currentPreset
    this.currentPreset = preset
    if (preset === 'walkthrough') {
      if (!this.scenePlan) return
      // If the user first picked an interior preset such as 入户/客厅/卧室,
      // start walking from that camera instead of teleporting to the corridor.
      if (
        previousPreset !== 'walkthrough' &&
        previousPreset !== 'birdseye' &&
        this.camera.position.y > 0.9 &&
        this.camera.position.y < 2.4
      ) {
        const direction = new THREE.Vector3()
        this.camera.getWorldDirection(direction)
        this.walkPose = {
          x: this.camera.position.x,
          y: WALK_EYE_HEIGHT,
          z: this.camera.position.z,
          yaw: Math.atan2(-direction.x, -direction.z),
          pitch: clampPitch(Math.asin(THREE.MathUtils.clamp(direction.y, -1, 1))),
        }
        this.walkPoseInitialized = true
      }
      this.enterWalkMode()
      this.updateLabelVisibility()
      return
    }
    this.exitWalkMode()
    if (!this.scenePlan) return
    const view = this.presetView(preset)
    this.controls.minDistance = view.minDistance
    this.controls.maxDistance = view.maxDistance
    this.controls.minPolarAngle = view.minPolarAngle
    this.controls.maxPolarAngle = view.maxPolarAngle
    this.camera.fov = view.fov
    this.camera.updateProjectionMatrix()
    this.camera.position.copy(view.position)
    this.controls.target.copy(view.target)
    this.camera.lookAt(view.target)
    this.controls.update()
    this.updateLabelVisibility()
  }

  private updateLabelVisibility(): void {
    if (!this.labelGroup) return
    const distance = this.camera.position.distanceTo(this.controls.target)
    // 室内机位离标签太近，Sprite 会占据大半画面；仅远距鸟瞰保留房名。
    this.labelGroup.visible = !this.walkMode && this.currentPreset === 'birdseye' && distance > 3.2
  }

  resetCamera(): void {
    this.applyCameraPreset(this.currentPreset)
  }

  /** Render the current camera frame and return a PNG data URL for evidence snapshots. */
  captureSnapshot(): string | null {
    if (this.disposed) return null
    try {
      this.controls.update()
      this.renderer.render(this.scene, this.camera)
      return this.renderer.domElement.toDataURL('image/png')
    } catch {
      return null
    }
  }

  /** Sims 4 Q/E: orbit the camera around the current target in 45° steps. */
  rotateCamera(direction: 'left' | 'right'): void {
    if (this.walkMode) {
      this.walkPose.yaw += direction === 'left' ? Math.PI / 4 : -Math.PI / 4
      this.syncWalkCamera()
      return
    }
    const offset = this.camera.position.clone().sub(this.controls.target)
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), direction === 'left' ? -Math.PI / 4 : Math.PI / 4)
    this.camera.position.copy(this.controls.target).add(offset)
    this.controls.update()
  }

  /** Sims 4 Z/X: dolly in or out without changing the orbit target. */
  zoomCamera(factor: number): void {
    if (this.walkMode) return
    const offset = this.camera.position.clone().sub(this.controls.target)
    const distance = THREE.MathUtils.clamp(offset.length() * factor, 0.8, 36)
    offset.setLength(distance)
    this.camera.position.copy(this.controls.target).add(offset)
    this.controls.update()
  }

  /** Sims 4 T: snap to a plan view, keeping the current floor target. */
  topView(): void {
    if (this.walkMode) return
    const target = this.controls.target.clone()
    const distance = Math.max(9, Math.min(30, this.camera.position.distanceTo(target) * 0.92))
    target.y = 0.4
    this.controls.target.copy(target)
    this.camera.position.set(target.x, target.y + distance, target.z + 0.02)
    this.controls.update()
  }

  nudgeCamera(direction: 'left' | 'right' | 'up' | 'down' | 'forward' | 'back'): void {
    if (this.walkMode) {
      if (direction === 'up' || direction === 'down') {
        this.walkPose.pitch = clampPitch(this.walkPose.pitch + (direction === 'up' ? 0.08 : -0.08))
        this.syncWalkCamera()
        return
      }
      const forward = walkForward(this.walkPose.yaw, 0)
      const right = { x: -forward.z, z: forward.x }
      const step = 0.35
      const dx =
        (direction === 'forward' ? forward.x * step : 0) +
        (direction === 'back' ? -forward.x * step : 0) +
        (direction === 'right' ? right.x * step : 0) +
        (direction === 'left' ? -right.x * step : 0)
      const dz =
        (direction === 'forward' ? forward.z * step : 0) +
        (direction === 'back' ? -forward.z * step : 0) +
        (direction === 'right' ? right.z * step : 0) +
        (direction === 'left' ? -right.z * step : 0)
      const moved = moveWithCollision(this.walkPose.x, this.walkPose.z, dx, dz, WALK_RADIUS, this.walkWorld)
      this.walkPose.x = moved.x
      this.walkPose.z = moved.z
      this.syncWalkCamera()
      return
    }
    const forward = new THREE.Vector3()
    this.camera.getWorldDirection(forward)
    forward.y = 0
    forward.normalize()
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize()
    const movement = new THREE.Vector3()
    if (direction === 'left') movement.addScaledVector(right, -0.35)
    if (direction === 'right') movement.addScaledVector(right, 0.35)
    if (direction === 'forward') movement.addScaledVector(forward, 0.35)
    if (direction === 'back') movement.addScaledVector(forward, -0.35)
    if (direction === 'up') movement.y = 0.25
    if (direction === 'down') movement.y = -0.25
    this.camera.position.add(movement)
    this.controls.target.add(movement)
    this.controls.update()
  }

  private presetView(preset: CameraPresetId): {
    position: THREE.Vector3
    target: THREE.Vector3
    fov: number
    minDistance: number
    maxDistance: number
    minPolarAngle: number
    maxPolarAngle: number
  } {
    const plan = this.scenePlan!
    const center = new THREE.Vector3(
      ((plan.bounds.minX + plan.bounds.maxX) / 2) * CM,
      0.75,
      ((plan.bounds.minZ + plan.bounds.maxZ) / 2) * CM,
    )
    const size = this.modelSize()
    const distance = Math.max(7, size * 1.45)
    const base = {
      fov: 40,
      minDistance: 0.8,
      maxDistance: 36,
      minPolarAngle: 0.1,
      maxPolarAngle: Math.PI / 2 - 0.035,
    }

    if (preset === 'birdseye') {
      return {
        ...base,
        target: center,
        position: new THREE.Vector3(center.x + distance * 0.62, center.y + distance * 0.72, center.z + distance * 0.82),
      }
    }

    const corridor = plan.rooms.find(
      (room) => plan.corridorRoomIds.includes(room.id) || room.functionType === 'corridor',
    )
    const nonCorridorRooms = plan.rooms.filter(
      (room) => !plan.corridorRoomIds.includes(room.id) && room.functionType !== 'corridor',
    )
    const largestRoom = [...nonCorridorRooms].sort((a, b) => b.width * b.depth - a.width * a.depth)[0]
    const living = plan.rooms.find((room) => room.functionType === 'living')
    const commonArea =
      living ??
      plan.rooms.find((room) => room.functionType === 'kitchen') ??
      largestRoom ??
      corridor ??
      plan.rooms[0]
    const bedroom = plan.rooms.find((room) => room.functionType === 'bedroom') ?? largestRoom ?? plan.rooms[0]

    if (preset === 'entry') {
      const room = corridor ?? plan.rooms[0]
      if (room) {
        const position = new THREE.Vector3(
          (room.x + room.width * 0.9) * CM,
          1.7,
          (room.z + room.depth * 0.5) * CM,
        )
        const target = new THREE.Vector3(
          (room.x + room.width * 0.22) * CM,
          1.2,
          (room.z + room.depth * 0.5) * CM,
        )
        return {
          ...base,
          fov: 52,
          minDistance: 0.15,
          maxDistance: 18,
          maxPolarAngle: Math.PI * 0.92,
          position,
          target,
        }
      }
    }

    const room = preset === 'living' || preset === 'walkthrough' ? commonArea : bedroom ?? plan.rooms[0]
    if (room && preset === 'walkthrough') {
      // Start where a person would actually come in: just inside the room door,
      // facing the middle of the room. This avoids spawning in a corner with a
      // blank wall filling half the frame.
      const door = plan.doors.find(
        (item) =>
          item.center.x >= room.x - 6 &&
          item.center.x <= room.x + room.width + 6 &&
          item.center.y >= room.z - 6 &&
          item.center.y <= room.z + room.depth + 6,
      )
      if (door) {
        const doorX = door.center.x
        const doorZ = door.center.y
        let nx = -Math.sin(door.angle)
        let nz = Math.cos(door.angle)
        const roomCenterX = room.x + room.width / 2
        const roomCenterZ = room.z + room.depth / 2
        if (nx * (roomCenterX - doorX) + nz * (roomCenterZ - doorZ) < 0) {
          nx = -nx
          nz = -nz
        }
        const inset = Math.min(150, Math.max(80, Math.min(room.width, room.depth) * 0.36))
        return {
          ...base,
          fov: 64,
          minDistance: 0.2,
          maxDistance: 10,
          maxPolarAngle: Math.PI * 0.9,
          position: new THREE.Vector3((doorX + nx * inset) * CM, WALK_EYE_HEIGHT, (doorZ + nz * inset) * CM),
          target: new THREE.Vector3(roomCenterX * CM, 1.45, roomCenterZ * CM),
        }
      }
    }
    if (room) {
      const position = new THREE.Vector3(
        (room.x + room.width * 0.2) * CM,
        1.62,
        (room.z + room.depth * 0.82) * CM,
      )
      const target = new THREE.Vector3(
        (room.x + room.width * 0.55) * CM,
        1.15,
        (room.z + room.depth * 0.32) * CM,
      )
      return {
        ...base,
        fov: preset === 'bedroom' ? 58 : 56,
        minDistance: 0.25,
        maxDistance: 12,
        maxPolarAngle: Math.PI * 0.86,
        position,
        target,
      }
    }

    return { ...base, target: center, position: new THREE.Vector3(center.x + distance, center.y + distance, center.z + distance) }
  }

  /** Ray from the center of the first-person view, for E-to-interact. */
  pickAtCenter(maxDistance: number): ViewerPickInfo | null {
    if (!this.root) return null
    this.pointerNdc.set(0, 0)
    this.raycaster.setFromCamera(this.pointerNdc, this.camera)
    const hits = this.raycaster.intersectObjects(this.root.children, true)
    const solid = firstSolidHit(hits)
    if (!solid) return null
    if (solid.distance > maxDistance) return null
    // Only the nearest solid surface counts: this blocks E-through-wall and
    // E-through-furniture interactions.
    return this.findInteractiveAncestor(solid.object)
  }

  /**
   * Aim assist for E. A book-chair sits behind a solid desk, so the center ray
   * lands on the desk and every "sit down" prompt disappears even though the
   * chair is 60 cm away. When nothing interactive is under the crosshair, look
   * for the closest interactive piece inside a narrow cone, ignoring furniture
   * occluders but still respecting walls.
   */
  private pickAimAssist(maxDistance: number): ViewerPickInfo | null {
    const plan = this.scenePlan
    if (!plan) return null
    const eye = this.camera.position
    const forward = new THREE.Vector3()
    this.camera.getWorldDirection(forward)
    forward.y = 0
    if (forward.lengthSq() < 1e-6) return null
    forward.normalize()
    const cosLimit = Math.cos((52 * Math.PI) / 180)
    let best: { pick: ViewerPickInfo; score: number } | null = null
    for (const item of plan.furniture) {
      const kind = WALK_INTERACTIVE_TYPES[item.type]
      if (!kind) continue
      const radians = (item.rotation * Math.PI) / 180
      const dx = eye.x - item.x * CM
      const dz = eye.z - item.z * CM
      // World -> furniture-local (group is rotated by -radians around Y).
      const localX = Math.cos(radians) * dx + Math.sin(radians) * dz
      const localZ = -Math.sin(radians) * dx + Math.cos(radians) * dz
      const halfW = (item.width * CM) / 2
      const halfD = (item.depth * CM) / 2
      const clampedX = THREE.MathUtils.clamp(localX, -halfW, halfW)
      const clampedZ = THREE.MathUtils.clamp(localZ, -halfD, halfD)
      // Closest point on the footprint, back in world space.
      const nearX = item.x * CM + Math.cos(radians) * clampedX - Math.sin(radians) * clampedZ
      const nearZ = item.z * CM + Math.sin(radians) * clampedX + Math.cos(radians) * clampedZ
      const toX = nearX - eye.x
      const toZ = nearZ - eye.z
      const distance = Math.hypot(toX, toZ)
      if (distance < 0.05 || distance > maxDistance) continue
      const cos = (toX * forward.x + toZ * forward.z) / distance
      if (cos < cosLimit) continue
      if (this.wallsBlock(eye.x, eye.z, nearX, nearZ)) continue
      const score = cos * 1.4 - distance * 0.18
      if (!best || score > best.score) {
        best = {
          pick: {
            kind,
            objectId: item.id,
            label: item.name,
            roomId: item.roomId,
            roomName: plan.rooms.find((room) => room.id === item.roomId)?.name ?? null,
          },
          score,
        }
      }
    }
    return best?.pick ?? null
  }

  /** 2D wall-segment occlusion check, so assist never reaches through a wall. */
  private wallsBlock(x1: number, z1: number, x2: number, z2: number): boolean {
    for (const segment of this.walkWorld.segments) {
      const denominator =
        (x1 - x2) * (segment.z1 - segment.z2) - (z1 - z2) * (segment.x1 - segment.x2)
      if (Math.abs(denominator) < 1e-6) continue
      const ua = ((segment.x1 - x2) * (segment.z1 - segment.z2) - (segment.z1 - z2) * (segment.x1 - segment.x2)) / denominator
      const ub = ((x1 - x2) * (segment.z1 - z2) - (z1 - z2) * (segment.x1 - x2)) / denominator
      if (ua > 0.02 && ua < 0.98 && ub > 0.02 && ub < 0.98) return true
    }
    return false
  }

  /** Single entry point for HUD focus and E: ray first, then proximity assist. */
  private pickWalkTarget(maxDistance: number): ViewerPickInfo | null {
    const direct = this.pickAtCenter(maxDistance)
    if (direct) return direct
    return this.pickAimAssist(Math.min(2.2, maxDistance))
  }

  pickAt(clientX: number, clientY: number): ViewerPickInfo | null {    if (!this.root || !this.scenePlan) return null
    const rect = this.renderer.domElement.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    this.pointerNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    )
    this.raycaster.setFromCamera(this.pointerNdc, this.camera)
    const hits = this.raycaster.intersectObjects(this.root.children, true)
    for (const hit of hits) {
      const interactive = this.findInteractiveAncestor(hit.object)
      if (interactive) return interactive
    }
    return null
  }

  private findInteractiveAncestor(object: THREE.Object3D): ViewerPickInfo | null {
    let current: THREE.Object3D | null = object
    while (current) {
      if (current.userData.interactive) {
        return {
          kind: current.userData.kind,
          objectId: current.userData.objectId,
          label: current.userData.label,
          roomId: current.userData.roomId ?? null,
          roomName: current.userData.roomName ?? null,
        }
      }
      current = current.parent
    }
    return null
  }

  private modelSize(): number {
    if (!this.scenePlan) return 10
    return Math.max(
      (this.scenePlan.bounds.maxX - this.scenePlan.bounds.minX) * CM,
      (this.scenePlan.bounds.maxZ - this.scenePlan.bounds.minZ) * CM,
      4,
    )
  }

  private pixelRatioFor(width: number, height: number): number {
    const dpr = window.devicePixelRatio || 1
    // A 1512×900 canvas at DPR 2 is 5.4 MP of shading per frame; dropping the
    // cap to 1.5 on large viewports keeps edges crisp enough while cutting GPU
    // work by ~44 %. Smaller cards keep the full 2×.
    const cap = width * height > 1_300_000 ? 1.5 : 2
    return Math.min(dpr, cap)
  }

  private resize(): void {
    if (this.disposed) return
    const width = Math.max(1, this.container.clientWidth)
    const height = Math.max(1, this.container.clientHeight)
    this.renderer.setPixelRatio(this.pixelRatioFor(width, height))
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  private startLoop(): void {
    cancelAnimationFrame(this.animationFrame)
    let last = performance.now()
    const tick = (now = performance.now()) => {
      if (this.disposed || this.contextLost) return
      // A hidden tab still gets rAF ticks in most browsers but there is no
      // reason to submit GPU work or advance door tweens for a frame nobody
      // sees. Keep the loop alive so resuming is instant.
      if (document.hidden) {
        last = now
        this.animationFrame = requestAnimationFrame(tick)
        return
      }
      // Movement sub-steps inside moveWithCollision already prevent tunnelling,
      // so a 10 fps machine can keep the same walking speed instead of crawling.
      const delta = Math.min(0.1, Math.max(0, (now - last) / 1000))
      last = now
      this.animateDoors()
      this.updateWalk(delta)
      this.updateWalkFocus(now)
      if (!this.walkMode) this.controls.update()
      this.updateLabelVisibility()
      this.flushUtilityRebuild()
      this.updateUtilityFlow(delta, now / 1000)
      this.renderer.render(this.scene, this.camera)
      this.animationFrame = requestAnimationFrame(tick)
    }
    this.animationFrame = requestAnimationFrame(tick)
  }

  private updateUtilityFlow(delta: number, time: number): void {
    for (const texture of this.utilityFlowTextures.values()) {
      texture.offset.x -= delta * 0.35
    }
    if (this.utilityLeakMaterial) {
      // 1.2 Hz square wave, 50% duty: visible flash without full-screen bloom.
      const on = (time * 1.2) % 1 < 0.5
      this.utilityLeakMaterial.emissiveIntensity = on ? 1.05 : 0.06
    }
  }

  private animateDoors(): void {
    let panelsMoved = false
    for (const record of this.doorPivots.values()) {
      const delta = record.target - record.current
      if (Math.abs(delta) < 0.0005) {
        record.current = record.target
      } else {
        record.current += delta * Math.min(0.22, 0.08 + Math.abs(delta) * 0.02)
        panelsMoved = true
      }
      record.pivot.rotation.y = record.current
    }
    for (const record of this.fridgeUnits.values()) {
      const delta = record.target - record.pivot.rotation.y
      record.pivot.rotation.y += delta * Math.min(0.2, 0.08 + Math.abs(delta) * 0.03)
      if (Math.abs(delta) > 0.001) panelsMoved = true
    }
    for (const record of this.washerUnits.values()) {
      if (record.speed > 0) record.drum.rotation.z += record.speed * 0.016
    }
    // A swinging leaf changes the distance to the lens even if the camera is
    // pinned; force one fade pass so it cannot stay opaque while sweeping by.
    if (panelsMoved) this.fadeCameraKey = ''
    this.updateNearFade()
  }

  private makeNearFade(mesh: THREE.Mesh, root: THREE.Object3D): NearFadeTarget {
    const materials: THREE.MeshStandardMaterial[] = []
    root.traverse((object) => {
      const candidate = object as THREE.Mesh
      const material = candidate.material
      if (!material) return
      const list = Array.isArray(material) ? material : [material]
      for (const item of list) {
        const standard = item as THREE.MeshStandardMaterial
        if (standard.isMeshStandardMaterial && !materials.includes(standard)) materials.push(standard)
      }
    })
    return { mesh, materials, faded: false }
  }

  /**
   * A door leaf or open fridge panel right in front of the lens would fill the
   * frame with one flat colour. Turn those surfaces translucent once the camera
   * is close enough to be inside their opening; revert as soon as it leaves.
   */
  private updateNearFade(): void {
    const origin = this.camera.position
    const cameraKey = `${origin.x.toFixed(2)}|${origin.y.toFixed(2)}|${origin.z.toFixed(2)}`
    if (cameraKey === this.fadeCameraKey) return
    this.fadeCameraKey = cameraKey
    const targets: NearFadeTarget[] = []
    for (const record of this.doorPivots.values()) targets.push(record.fade)
    for (const record of this.fridgeUnits.values()) targets.push(record.fade)
    for (const target of targets) {
      target.mesh.getWorldPosition(this.fadeSample)
      // 1.4 m in / 1.7 m out: at 1.3 m a 2.1 m door leaf already fills most of
      // the 56° vertical FOV, while the hysteresis stops flicker when strafing
      // along the frame.
      const threshold = target.faded ? 1.7 : 1.4
      const close = this.fadeSample.distanceTo(origin) < threshold
      if (close === target.faded) continue
      target.faded = close
      for (const material of target.materials) {
        material.transparent = close
        material.opacity = close ? 0.34 : 1
        material.depthWrite = !close
        material.needsUpdate = true
      }
    }
  }

  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.animationFrame)
    this.resizeObserver.disconnect()
    document.removeEventListener('keydown', this.onWalkKeyDown)
    document.removeEventListener('keyup', this.onWalkKeyUp)
    document.removeEventListener('mousemove', this.onWalkMouseMove)
    document.removeEventListener('pointerlockchange', this.onWalkPointerLockChange)
    document.removeEventListener('pointerlockerror', this.onWalkPointerLockChange)
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onLost)
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onRestored)
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenuEvent)
    this.renderer.domElement.removeEventListener('click', this.onWalkCanvasClick)
    if (document.pointerLockElement === this.renderer.domElement) {
      try {
        document.exitPointerLock()
      } catch {
        // Ignore.
      }
    }
    this.controls.dispose()
    if (this.handGroup) disposeObject(this.handGroup)
    if (this.utilityGroup) disposeObject(this.utilityGroup)
    if (this.root) disposeObject(this.root)
    this.skyTexture?.dispose()
    if (this.audioContext) void this.audioContext.close()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
  }
}
