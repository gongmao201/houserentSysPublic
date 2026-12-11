import { computed, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { useLabStore } from '@/stores/lab'
import starterJson from '@/data/floorplan.starter.json'
import type {
  Door,
  FloorComment,
  Floorplan,
  FloorplanObjectKind,
  FloorplanTool,
  Furniture,
  FurnitureType,
  LayoutResponse,
  ListingProfile,
  ListingProfileInput,
  ObjectRef,
  Point,
  Room,
  RoomBlueprint,
  RoomFunction,
  SmartEdge,
  SmartLogic,
  SmartNode,
  SmartNodeConfig,
  SmartNodeSubtype,
  SpatialRuleReport,
  UtilityPoint,
  UtilityPointKind,
  UtilityRoute,
  UtilityStatus,
  Wall,
  WallCandidate,
  WindowOpening,
  UnderlayImage,
} from '@/types'
import { ApiError, api } from '@/api/client'
import { SnapshotHistory } from '@/engine/floorplan/history'
import { mergeFloorplans, type MergeStats } from '@/engine/floorplan/merge'
import { findPresetSpot, stampPreset } from '@/engine/floorplan/presets'
import { findLayoutPreset } from '@/data/layoutPresets'
import {
  addComment,
  addFurniture,
  addRoom,
  addWall,
  attachFurnitureToNearestWall,
  attachOpening,
  attachOpeningAtPoint,
  clampFurnitureCenter,
  cloneFloorplan,
  closeWallLoops,
  deleteObject,
  describeHit,
  duplicateRoom,
  FloorplanOperationError,
  inferRoomFunctionForRect,
  nextFunctionRoomName,
  recolorRoom,
  renameRoom,
  rotateSelection,
  selectionBounds,
  selectionHasRoomCollision,
  setRoomFunction,
  stampBlueprint,
  translateSelection,
  updateComment,
  updateDoor,
  updateFurniture,
} from '@/engine/floorplan/operations'
import { validateFloorplan } from '@/engine/floorplan/validation'
import { validateSpatialRules } from '@/engine/floorplan/spatialRules'
import { furnitureSpec, nearestRoomId } from '@/engine/floorplan/furniture'
import { autoFurnishPlan } from '@/engine/floorplan/autofurnish'
import { candidatesToWorld, detectWallLines } from '@/engine/floorplan/wallDetection'
import { inferRoomSemantics, uniqueSemanticName, type RoomSemanticSuggestion } from '@/engine/floorplan/semantics'
import { projectPointToSegment, wallLength } from '@/engine/floorplan/geometry'
import { migrateFloorplan } from '@/engine/floorplan/migrate'
import {
  deleteUtilityPoint,
  deleteUtilityRoute,
  placeUtilityPoint,
  updateUtilityPoint,
  updateUtilityRouteStatus,
} from '@/engine/floorplan/utility'
import {
  createSmartEdge,
  emptySmartEvalState,
  evaluateSmartNetwork,
  nearestRoomIdAt,
  smartNodeId,
  smartNodeTypeOf,
  SMART_NODE_META,
  validateSmartConnection,
} from '@/engine/floorplan/smart'
import { buildSmartTemplate, type SmartTemplateId } from '@/engine/floorplan/smartTemplates'
import { useGameplayStore } from '@/stores/gameplay'
import { useViewerStore } from '@/stores/viewer'

const STARTER = structuredClone(starterJson) as unknown as Floorplan
const BLUEPRINT_STORAGE_KEY = 'landlord-sandbox:room-blueprints:v1'
const underlayKey = (layoutId: string): string => `landlord-sandbox:underlay:${layoutId}`

function readUnderlay(layoutId: string): UnderlayImage | null {
  try {
    const raw = globalThis.localStorage?.getItem(underlayKey(layoutId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as UnderlayImage
    if (!parsed?.dataUrl || !Number.isFinite(parsed.width)) return null
    return {
      dataUrl: parsed.dataUrl,
      x: Number(parsed.x) || 0,
      y: Number(parsed.y) || 0,
      width: Number(parsed.width) || 0,
      height: Number(parsed.height) || 0,
      opacity: Number.isFinite(parsed.opacity) ? parsed.opacity : 0.5,
      visible: parsed.visible !== false,
    }
  } catch {
    return null
  }
}

function readBlueprints(): RoomBlueprint[] {
  try {
    const raw = globalThis.localStorage?.getItem(BLUEPRINT_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as RoomBlueprint[]
    return Array.isArray(parsed) ? parsed.filter((item) => item?.id && item?.room && item?.walls) : []
  } catch {
    return []
  }
}

export interface ToastNotice {
  id: number
  type: 'info' | 'success' | 'warning' | 'error'
  message: string
}

export interface ConflictState {
  latest: LayoutResponse
  message: string
  mergeStats: MergeStats
}

export type SyncState = 'local' | 'synced' | 'unsaved' | 'saving' | 'conflict' | 'offline'
export type SelectedDetail =
  | { kind: 'room'; value: Room }
  | { kind: 'wall'; value: Wall }
  | { kind: 'door'; value: Door }
  | { kind: 'window'; value: WindowOpening }
  | { kind: 'furniture'; value: Furniture }
  | { kind: 'comment'; value: FloorComment }
  | { kind: 'utility_point'; value: UtilityPoint }
  | { kind: 'utility_route'; value: UtilityRoute }
  | { kind: 'smart_node'; value: SmartNode }
  | { kind: 'smart_edge'; value: SmartEdge }
  | null

function fingerprint(plan: Floorplan): string {
  return JSON.stringify({
    schemaVersion: plan.schemaVersion,
    name: plan.name,
    canvas: plan.canvas,
    rooms: plan.rooms,
    walls: plan.walls,
    doors: plan.doors,
    windows: plan.windows,
    comments: plan.comments,
    furniture: plan.furniture,
    utility: plan.utility,
    smart: plan.smart,
  })
}

function errorMessage(error: unknown): string {
  if (error instanceof FloorplanOperationError) return error.message
  if (error instanceof ApiError) return error.message
  if (error instanceof Error) return error.message
  return '操作失败，请稍后再试'
}

/** 加载/保存统一入口：旧 v1/v4 数据在这里补 utility 并升到 v5。 */
function ensurePlan(plan: Floorplan): Floorplan {
  const migrated = migrateFloorplan(plan as unknown as Record<string, unknown>)
  for (const room of migrated.rooms) {
    if (!room.functionType) room.functionType = 'other'
  }
  return migrated
}

function emptyListingProfile(layoutId: string): ListingProfile {
  return {
    id: `listing-${layoutId}`,
    layoutId,
    title: '',
    address: '',
    monthlyRentCents: 0,
    depositMonths: 0,
    utilityWaterRate: 0,
    utilityElectricRate: 0,
    utilityGasRate: 0,
    orientation: null,
    floor: '',
    note: '',
    coverSnapshotId: '',
    createdAt: '',
    updatedAt: '',
  }
}

export const useFloorplanStore = defineStore('floorplan', () => {
  const layout = ref<Floorplan>(ensurePlan(structuredClone(STARTER)))
  const tool = ref<FloorplanTool>('select')
  const wallMode = ref<'room' | 'segment'>('room')
  const activeFurnitureType = ref<FurnitureType>('bed')
  const activeUtilityKind = ref<UtilityPointKind>('water_in')
  const activeSmartSubtype = ref<SmartNodeSubtype>('door_magnet')
  const smartValues = ref<Record<string, boolean>>({})
  const smartCycleNodeIds = ref<string[]>([])
  let smartTimerState = emptySmartEvalState()
  const smartMotionUntil = ref<Record<string, number>>({})
  const selection = ref<ObjectRef[]>([{ kind: 'room', id: STARTER.rooms[0]?.id ?? '' }])
  const selected = computed<ObjectRef | null>(() => selection.value[0] ?? null)
  const selectionCount = computed(() => selection.value.length)
  const blueprints = ref<RoomBlueprint[]>(readBlueprints())
  const pendingBlueprintId = ref<string | null>(null)
  const underlay = ref<UnderlayImage | null>(readUnderlay(layout.value.id))
  const underlayTool = ref<'off' | 'move' | 'calibrate'>('off')
  const underlayCalibrationPoints = ref<Point[]>([])
  let underlayPersistTimer: ReturnType<typeof globalThis.setTimeout> | null = null
  let underlayPersistKey = underlayKey(layout.value.id)
  watch(
    underlay,
    (value) => {
      underlayPersistKey = underlayKey(layout.value.id)
      if (underlayPersistTimer !== null) globalThis.clearTimeout(underlayPersistTimer)
      underlayPersistTimer = globalThis.setTimeout(() => {
        try {
          if (value) globalThis.localStorage?.setItem(underlayPersistKey, JSON.stringify(value))
          else globalThis.localStorage?.removeItem(underlayPersistKey)
        } catch {
          // 底图只存在浏览器里，图太大存不下时不影响图纸本身。
        }
      }, 220)
    },
    { deep: true },
  )
  watch(
    () => layout.value.id,
    (id) => {
      if (underlayPersistTimer !== null) globalThis.clearTimeout(underlayPersistTimer)
      underlayPersistTimer = null
      underlay.value = readUnderlay(id)
      underlayTool.value = 'off'
      underlayCalibrationPoints.value = []
    },
  )
  const pendingBlueprint = computed(
    () => blueprints.value.find((item) => item.id === pendingBlueprintId.value) ?? null,
  )
  watch(
    blueprints,
    (value) => {
      try {
        globalThis.localStorage?.setItem(BLUEPRINT_STORAGE_KEY, JSON.stringify(value))
      } catch {
        // Blueprint library is a local convenience; the floorplan itself is unaffected.
      }
    },
    { deep: true },
  )
  function isSelected(ref: ObjectRef): boolean {
    return selection.value.some((item) => item.kind === ref.kind && item.id === ref.id)
  }
  const selectedItemsDetail = computed<SelectedDetail[]>(() =>
    selection.value
      .map((ref) => {
        const { kind, id } = ref
        if (kind === 'room') {
          const value = layout.value.rooms.find((room) => room.id === id)
          return value ? { kind, value } : null
        }
        if (kind === 'wall') {
          const value = layout.value.walls.find((wall) => wall.id === id)
          return value ? { kind, value } : null
        }
        if (kind === 'door') {
          const value = layout.value.doors.find((door) => door.id === id)
          return value ? { kind, value } : null
        }
        if (kind === 'window') {
          const value = layout.value.windows.find((window) => window.id === id)
          return value ? { kind, value } : null
        }
        if (kind === 'furniture') {
          const value = layout.value.furniture.find((item) => item.id === id)
          return value ? { kind, value } : null
        }
        if (kind === 'utility_point') {
          const value = layout.value.utility.points.find((item) => item.id === id)
          return value ? { kind, value } : null
        }
        if (kind === 'utility_route') {
          const value = layout.value.utility.routes.find((item) => item.id === id)
          return value ? { kind, value } : null
        }
        if (kind === 'smart_node') {
          const value = layout.value.smart.nodes.find((item) => item.id === id)
          return value ? { kind, value } : null
        }
        if (kind === 'smart_edge') {
          const value = layout.value.smart.edges.find((item) => item.id === id)
          return value ? { kind, value } : null
        }
        const value = layout.value.comments.find((comment) => comment.id === id)
        return value ? { kind, value } : null
      })
      .filter((item): item is SelectedDetail => Boolean(item)),
  )
  const hover = ref<ObjectRef | null>(null)
  const hasLoaded = ref(false)
  let furnitureGestureBaseline: Floorplan | null = null

  const history = new SnapshotHistory<Floorplan>(60, cloneFloorplan)
  const historyRevision = ref(0)
  /** Bumped when the sheet grows (presets), so the canvas re-fits the view. */
  const fitRevision = ref(0)
  const canUndo = computed(() => {
    void historyRevision.value
    return history.canUndo
  })
  const canRedo = computed(() => {
    void historyRevision.value
    return history.canRedo
  })
  const undoLabel = computed(() => {
    void historyRevision.value
    return history.undoLabel
  })
  const redoLabel = computed(() => {
    void historyRevision.value
    return history.redoLabel
  })

  const savedFingerprint = ref('')
  const lastSavedAt = ref<string | null>(null)
  const loadState = ref<'idle' | 'loading' | 'ready' | 'missing' | 'error'>('idle')
  const baseline = ref<Floorplan | null>(null)
  const loading = ref(false)
  const saving = ref(false)
  const backendOnline = ref(true)
  const lastError = ref('')
  const conflict = ref<ConflictState | null>(null)
  const notices = ref<ToastNotice[]>([])
  const listingProfile = ref<ListingProfile | null>(null)
  const listingLoading = ref(false)
  const listingSaving = ref(false)
  const wallCandidates = ref<WallCandidate[]>([])
  const wallDetectionBusy = ref(false)
  const semanticSuggestions = ref<RoomSemanticSuggestion[]>([])
  let noticeSequence = 0

  const canSave = computed(
    () => !saving.value && (loadState.value === 'ready' || loadState.value === 'missing'),
  )
  const isDirty = computed(() => hasLoaded.value && fingerprint(layout.value) !== savedFingerprint.value)
  const syncState = computed<SyncState>(() => {
    if (saving.value) return 'saving'
    if (conflict.value) return 'conflict'
    if (!backendOnline.value) return 'offline'
    if (!hasLoaded.value) return 'local'
    return isDirty.value ? 'unsaved' : 'synced'
  })
  const syncLabel = computed(() => {
    const labels: Record<SyncState, string> = {
      local: '本地载入中',
      synced: '已同步',
      unsaved: '有未保存修改',
      saving: '正在保存',
      conflict: '版本冲突',
      offline: '离线 · 禁止覆盖',
    }
    return labels[syncState.value]
  })

  const selectedDetail = computed<SelectedDetail>(() => selectedItemsDetail.value[0] ?? null)

  const spatialReport = computed<SpatialRuleReport>(() => validateSpatialRules(layout.value))

  const stats = computed(() => ({
    rooms: layout.value.rooms.length,
    walls: layout.value.walls.length,
    openings: layout.value.doors.length + layout.value.windows.length,
    comments: layout.value.comments.length,
    furniture: layout.value.furniture.length,
    area: layout.value.rooms.reduce((total, room) => total + room.width * room.height, 0) / 10_000,
    ruleErrors: spatialReport.value.errorCount,
    ruleWarnings: spatialReport.value.warningCount,
  }))

  function notify(message: string, type: ToastNotice['type'] = 'info'): void {
    const id = ++noticeSequence
    notices.value.push({ id, type, message })
    globalThis.setTimeout(() => dismissNotice(id), type === 'error' ? 5200 : 3300)
  }

  function dismissNotice(id: number): void {
    notices.value = notices.value.filter((notice) => notice.id !== id)
  }

  function refreshHistoryState(): void {
    historyRevision.value += 1
  }

  function fitUnderlay(widthRatio = 0.68): void {
    if (!underlay.value) return
    const canvas = layout.value.canvas
    const current = underlay.value
    const scale = Math.min(
      (canvas.width * widthRatio) / Math.max(1, current.width),
      (canvas.height * 0.82) / Math.max(1, current.height),
    )
    const targetW = Math.max(120, current.width * scale)
    const targetH = current.height * scale
    underlay.value = {
      ...current,
      x: Math.round((canvas.width - targetW) / 2),
      y: Math.round((canvas.height - targetH) / 2),
      width: Math.round(targetW),
      height: Math.round(targetH),
    }
  }

  function setUnderlayImage(dataUrl: string, pixelWidth: number, pixelHeight: number): void {
    wallCandidates.value = []
    const canvas = layout.value.canvas
    const ratio = pixelHeight / Math.max(1, pixelWidth)
    let targetW = Math.max(120, canvas.width * 0.68)
    let targetH = targetW * ratio
    if (targetH > canvas.height * 0.82) {
      targetH = canvas.height * 0.82
      targetW = targetH / Math.max(0.0001, ratio)
    }
    underlay.value = {
      dataUrl,
      x: Math.round((canvas.width - targetW) / 2),
      y: Math.round((canvas.height - targetH) / 2),
      width: Math.round(targetW),
      height: Math.round(targetH),
      opacity: 0.48,
      visible: true,
    }
    notify('底图已铺上，调低透明度后照着墙线描；描完可隐藏底图检查', 'success')
  }

  function scaleUnderlay(factor: number): void {
    const current = underlay.value
    if (!current) return
    const canvas = layout.value.canvas
    const nextW = Math.min(canvas.width * 3, Math.max(120, current.width * factor))
    const nextH = (current.height / Math.max(1, current.width)) * nextW
    const centerX = current.x + current.width / 2
    const centerY = current.y + current.height / 2
    underlay.value = {
      ...current,
      width: Math.round(nextW),
      height: Math.round(nextH),
      x: Math.round(centerX - nextW / 2),
      y: Math.round(centerY - nextH / 2),
    }
  }

  function nudgeUnderlay(dx: number, dy: number): void {
    const current = underlay.value
    if (!current) return
    underlay.value = { ...current, x: current.x + dx, y: current.y + dy }
  }

  function setUnderlayOpacity(opacity: number): void {
    const current = underlay.value
    if (!current) return
    underlay.value = { ...current, opacity: Math.min(0.9, Math.max(0.05, opacity)) }
  }

  function toggleUnderlayVisible(): void {
    const current = underlay.value
    if (!current) return
    underlay.value = { ...current, visible: !current.visible }
  }

  function setUnderlayPosition(x: number, y: number): void {
    const current = underlay.value
    if (!current) return
    wallCandidates.value = []
    underlay.value = { ...current, x, y }
  }

  function zoomUnderlayAt(factor: number, anchor: Point): void {
    const current = underlay.value
    if (!current) return
    const canvas = layout.value.canvas
    const nextW = Math.min(canvas.width * 4, Math.max(80, current.width * factor))
    const applied = nextW / Math.max(1, current.width)
    underlay.value = {
      ...current,
      width: Math.round(nextW),
      height: Math.round(current.height * applied),
      x: Math.round(anchor.x - (anchor.x - current.x) * applied),
      y: Math.round(anchor.y - (anchor.y - current.y) * applied),
    }
  }

  function setUnderlayTool(next: 'off' | 'move' | 'calibrate'): void {
    underlayTool.value = next
    underlayCalibrationPoints.value = []
    if (next !== 'off' && underlay.value && !underlay.value.visible) {
      underlay.value = { ...underlay.value, visible: true }
    }
  }

  function addUnderlayCalibrationPoint(point: Point): void {
    if (!underlay.value) return
    if (underlayCalibrationPoints.value.length >= 2) underlayCalibrationPoints.value = []
    underlayCalibrationPoints.value = [...underlayCalibrationPoints.value, { x: point.x, y: point.y }]
  }

  function cancelUnderlayCalibration(): void {
    underlayCalibrationPoints.value = []
  }

  /** 两点的图纸坐标（cm）对应真实米数，按第一点锚定整体缩放。 */
  function applyUnderlayCalibration(meters: number): boolean {
    const current = underlay.value
    const points = underlayCalibrationPoints.value
    if (!current || points.length !== 2 || !Number.isFinite(meters) || meters <= 0) {
      notify('先点选两点，再填真实距离（米）', 'warning')
      return false
    }
    const distance = Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)
    if (distance < 5) {
      notify('两点太近，至少拉开 5 cm 再校准', 'warning')
      return false
    }
    const factor = (meters * 100) / distance
    wallCandidates.value = []
    const nextW = current.width * factor
    const canvas = layout.value.canvas
    if (nextW < 80 || nextW > canvas.width * 5) {
      notify('这个比例会把底图缩得过大或过小，检查两点和真实距离', 'error')
      return false
    }
    const anchor = points[0]
    underlay.value = {
      ...current,
      x: anchor.x - (anchor.x - current.x) * factor,
      y: anchor.y - (anchor.y - current.y) * factor,
      width: Math.round(nextW),
      height: Math.round(current.height * factor),
    }
    underlayCalibrationPoints.value = []
    underlayTool.value = 'off'
    notify(`比例已校准：${distance.toFixed(0)} cm 图纸 = ${meters.toFixed(2)} m 实际，可继续描墙`, 'success')
    return true
  }

  function removeUnderlay(): void {
    underlay.value = null
    underlayTool.value = 'off'
    underlayCalibrationPoints.value = []
    wallCandidates.value = []
    notify('底图已移除，图纸内容不受影响', 'info')
  }

  function commit(next: Floorplan, label: string): boolean {
    const issues = validateFloorplan(next)
    if (issues.length) {
      notify(issues[0].message, 'error')
      return false
    }
    if (fingerprint(next) === fingerprint(layout.value)) return false
    history.push(layout.value, label)
    layout.value = { ...next, version: layout.value.version }
    refreshHistoryState()
    lastError.value = ''
    refreshSmart()
    return true
  }

  function perform(label: string, operation: (plan: Floorplan) => Floorplan): Floorplan | null {
    try {
      const next = operation(layout.value)
      return commit(next, label) ? next : null
    } catch (error) {
      notify(errorMessage(error), 'error')
      return null
    }
  }

  /**
   * 智能图求值：状态写入独立 ref，渲染层只读。门磁取 3D 门扇角度，
   * 漏水取管网 status，人体感应由 2D/3D 手动触发一个短窗口。
   */
  function refreshSmart(now = Date.now()): void {
    const network: SmartLogic = layout.value.smart ?? { nodes: [], edges: [] }
    const viewer = useViewerStore()
    const sensors: Record<string, boolean> = {}
    for (const node of network.nodes) {
      if (node.type !== 'sensor') continue
      if (node.subtype === 'door_magnet') {
        const doorId = node.config?.doorId
        const angle = doorId ? Number(viewer.interactionState.doors[doorId] ?? 0) : 0
        sensors[node.id] = angle >= 60
      } else if (node.subtype === 'water_leak') {
        const routeId = node.config?.routeId
        const route = routeId
          ? layout.value.utility.routes.find((item) => item.id === routeId)
          : layout.value.utility.routes.find((item) => item.status === 'LEAK')
        sensors[node.id] = route?.status === 'LEAK'
      } else if (node.subtype === 'motion') {
        sensors[node.id] = (smartMotionUntil.value[node.id] ?? 0) > now
      }
    }
    const result = evaluateSmartNetwork(network, sensors, smartTimerState, now)
    smartTimerState = { timers: result.timers }
    smartValues.value = result.values
    smartCycleNodeIds.value = result.cycleNodeIds
  }

  function setActiveSmartSubtype(subtype: SmartNodeSubtype): void {
    activeSmartSubtype.value = subtype
  }

  function placeSmartNodeAt(point: Point): void {
    const stamp = Date.now().toString(36)
    const subtype = activeSmartSubtype.value
    const roomId = nearestRoomIdAt(layout.value, point)
    const node: SmartNode = {
      id: smartNodeId(stamp, subtype),
      type: smartNodeTypeOf(subtype),
      subtype,
      roomId,
      x: Math.round(point.x),
      y: Math.round(point.y),
      config: { label: SMART_NODE_META[subtype].label },
    }
    const next: Floorplan = {
      ...cloneFloorplan(layout.value),
      smart: {
        nodes: [...layout.value.smart.nodes, node],
        edges: [...layout.value.smart.edges],
      },
    }
    if (!commit(next, `放置智能节点「${node.config.label}」`)) return
    selection.value = [{ kind: 'smart_node', id: node.id }]
    notify('智能节点已放置；从右侧输出圆点拖到另一个节点的左侧输入圆点即可连线', 'success')
    refreshSmart()
  }

  function connectSmartNodes(fromNodeId: string, toNodeId: string): boolean {
    const issue = validateSmartConnection(layout.value.smart, fromNodeId, toNodeId)
    if (issue) {
      smartCycleNodeIds.value = issue.cycleNodeIds ?? []
      notify(issue.message, issue.code === 'CYCLE' ? 'warning' : 'error')
      return false
    }
    const stamp = Date.now().toString(36)
    const next: Floorplan = {
      ...cloneFloorplan(layout.value),
      smart: {
        nodes: [...layout.value.smart.nodes],
        edges: [...layout.value.smart.edges, createSmartEdge(fromNodeId, toNodeId, stamp, 0)],
      },
    }
    if (!commit(next, '新增智能连线')) return false
    smartCycleNodeIds.value = []
    notify('智能连线已建立；2D 正交折线，3D 执行器会按求值结果动作', 'success')
    refreshSmart()
    return true
  }

  function updateSelectedSmartNodeConfig(patch: Partial<SmartNodeConfig>): void {
    if (selected.value?.kind !== 'smart_node') return
    const nodeId = selected.value.id
    const next: Floorplan = {
      ...cloneFloorplan(layout.value),
      smart: {
        nodes: layout.value.smart.nodes.map((node) =>
          node.id === nodeId ? { ...node, config: { ...node.config, ...patch } } : node,
        ),
        edges: [...layout.value.smart.edges],
      },
    }
    if (commit(next, '修改智能节点')) refreshSmart()
  }

  function applySmartTemplate(templateId: SmartTemplateId): void {
    const stamp = Date.now().toString(36)
    const built = buildSmartTemplate(layout.value, templateId, stamp)
    const next: Floorplan = {
      ...cloneFloorplan(layout.value),
      smart: {
        nodes: [...layout.value.smart.nodes, ...built.nodes],
        edges: [...layout.value.smart.edges, ...built.edges],
      },
    }
    if (!commit(next, `套用智能模板 ${templateId}`)) return
    // 给“门磁→灯”一个可观察的对比：模板落位后目标灯先熄灭，传感器触发再点亮。
    const viewer = useViewerStore()
    for (const node of built.nodes) {
      if (node.type === 'actuator' && node.subtype === 'light') {
        viewer.setLightPower(`light-${node.roomId}`, false)
      }
    }
    selection.value = built.nodes[0] ? [{ kind: 'smart_node', id: built.nodes[0].id }] : []
    notify('模板已套用：可在属性面板改标签、删除或继续拖线', 'success')
    refreshSmart()
  }

  function triggerSmartMotion(nodeId?: string): boolean {
    const targets = layout.value.smart.nodes.filter(
      (node) => node.subtype === 'motion' && (!nodeId || node.id === nodeId),
    )
    if (!targets.length) {
      notify('图纸里没有人体感应节点', 'info')
      return false
    }
    const now = Date.now()
    const until = { ...smartMotionUntil.value }
    for (const node of targets) until[node.id] = now + 8000
    smartMotionUntil.value = until
    refreshSmart(now)
    notify('人体感应已触发 8 秒；可观察 2D 状态点与 3D 灯光', 'info')
    return true
  }

  /** 管网标记 LEAK 时，漏水传感器的求值结果立即刷新并推送一条 system 提示。 */
  function announceLeak(routeId: string): void {
    refreshSmart()
    const gameplay = useGameplayStore()
    void gameplay.notifyUtilityLeak(routeId)
  }

  function setTool(nextTool: FloorplanTool): void {
    tool.value = nextTool
    if (nextTool !== 'select') selection.value = []
  }

  function setWallMode(mode: 'room' | 'segment'): void {
    wallMode.value = mode
  }

  function select(next: ObjectRef | null): void {
    selection.value = next ? [next] : []
  }

  function setSelection(next: ObjectRef[], primary?: ObjectRef | null): void {
    const unique: ObjectRef[] = []
    for (const ref of primary ? [primary, ...next] : next) {
      if (!unique.some((item) => item.kind === ref.kind && item.id === ref.id)) unique.push(ref)
    }
    selection.value = unique
  }

  function toggleSelection(ref: ObjectRef): void {
    if (isSelected(ref)) {
      selection.value = selection.value.filter((item) => !(item.kind === ref.kind && item.id === ref.id))
    } else {
      selection.value = [...selection.value, ref]
    }
  }

  let selectionGestureBaseline: Floorplan | null = null
  const selectionGestureCollision = ref(false)
  const selectionGestureOrigin = ref<{ x: number; y: number; width: number; height: number } | null>(null)

  function beginSelectionGesture(): void {
    if (!selection.value.length) return
    selectionGestureBaseline = cloneFloorplan(layout.value)
    const bounds = selectionBounds(selectionGestureBaseline, selection.value)
    selectionGestureOrigin.value = bounds
      ? { x: bounds.minX, y: bounds.minY, width: bounds.width, height: bounds.height }
      : null
    selectionGestureCollision.value = false
  }

  function previewSelectionMove(dx: number, dy: number): { dx: number; dy: number; collision: boolean } {
    if (!selectionGestureBaseline) return { dx, dy, collision: false }
    const result = translateSelection(selectionGestureBaseline, selection.value, dx, dy)
    layout.value = result.plan
    selectionGestureCollision.value = selectionHasRoomCollision(layout.value, selection.value)
    return { dx: result.dx, dy: result.dy, collision: selectionGestureCollision.value }
  }

  function previewSelectionRotate(): boolean {
    if (!selectionGestureBaseline) return false
    layout.value = rotateSelection(selectionGestureBaseline, selection.value, 1)
    selectionGestureCollision.value = selectionHasRoomCollision(layout.value, selection.value)
    return !selectionGestureCollision.value
  }

  function endSelectionGesture(apply = true, label = '移动选中对象'): boolean {
    const baseline = selectionGestureBaseline
    if (!baseline) return false
    selectionGestureBaseline = null
    selectionGestureOrigin.value = null
    if (!apply || selectionGestureCollision.value) {
      layout.value = baseline
      selectionGestureCollision.value = false
      if (apply) notify('目标位置与已有房间重叠，已回到原位', 'warning')
      return false
    }
    const finalPlan = cloneFloorplan(layout.value)
    layout.value = baseline
    return commit(finalPlan, label)
  }

  function cancelSelectionGesture(): void {
    if (!selectionGestureBaseline) return
    layout.value = selectionGestureBaseline
    selectionGestureBaseline = null
    selectionGestureOrigin.value = null
    selectionGestureCollision.value = false
  }

  function rotateSelected(): void {
    if (!selection.value.length) return
    beginSelectionGesture()
    const valid = previewSelectionRotate()
    const ok = endSelectionGesture(valid, '旋转选中对象')
    if (!ok) notify('旋转后与现有房间重叠，已撤回', 'warning')
  }

  function deleteSelection(): void {
    if (!selection.value.length) return
    const refs = [...selection.value].reverse()
    if (refs.length === 1) {
      deleteSelected()
      return
    }
    let next = cloneFloorplan(layout.value)
    for (const ref of refs) {
      next = deleteObject(next, ref.kind, ref.id)
    }
    if (commit(next, `删除 ${refs.length} 个对象`)) {
      selection.value = []
      notify(`已删除 ${refs.length} 个对象`, 'success')
    }
  }

  function createRoom(start: { x: number; y: number }, end: { x: number; y: number }): void {
    try {
      const result = addRoom(layout.value, start, end, { attach: true })
      if (commit(result.plan, result.attachment.sharedWalls ? '贴墙扩建房间' : '创建房间')) {
        selection.value = [{ kind: 'room', id: result.room.id }]
        const attachment = result.attachment
        if (attachment.snappedEdges || attachment.sharedWalls || attachment.doorAdded) {
          const parts: string[] = []
          if (attachment.sharedWalls) parts.push(`与相邻房间共用 ${attachment.sharedWalls} 面墙`)
          else if (attachment.snappedEdges) parts.push('已与相邻房间对齐贴合')
          if (attachment.doorAdded) parts.push('自动补门')
          notify(`已贴墙扩建「${result.room.name}」：${parts.join(' · ')}，可继续拖出下一间`, 'success')
        } else {
          notify(`已生成「${result.room.name}」与 4 面联动墙体`, 'success')
        }
      }
    } catch (error) {
      notify(errorMessage(error), 'error')
    }
  }

  function findRoomSpot(
    width: number,
    height: number,
    anchor: { x: number; y: number; width: number; height: number },
    margin = 30,
  ): { x: number; y: number } | null {
    const fits = (x: number, y: number): boolean =>
      x >= 40 &&
      y >= 40 &&
      x + width <= layout.value.canvas.width - 40 &&
      y + height <= layout.value.canvas.height - 40 &&
      !layout.value.rooms.some(
        (room) =>
          x < room.x + room.width + margin &&
          x + width + margin > room.x &&
          y < room.y + room.height + margin &&
          y + height + margin > room.y,
      )
    // Corridor-first: a duplicated room should join the circulation instead of
    // landing in a disconnected corner. Scan the corridor edges on a 20 cm grid
    // and keep the slot closest to the source room.
    const corridor = layout.value.rooms.find(
      (room) => room.functionType === 'corridor' || room.name.includes('走廊'),
    )
    if (corridor) {
      const centerX = anchor.x + anchor.width / 2
      const centerY = anchor.y + anchor.height / 2
      const slots: Array<{ x: number; y: number; score: number }> = []
      const push = (x: number, y: number) => {
        if (fits(x, y)) slots.push({ x, y, score: Math.hypot(x + width / 2 - centerX, y + height / 2 - centerY) })
      }
      for (let x = corridor.x; x <= corridor.x + corridor.width - width; x += 20) {
        push(x, corridor.y + corridor.height + margin)
        push(x, corridor.y - height - margin)
      }
      for (let y = corridor.y; y <= corridor.y + corridor.height - height; y += 20) {
        push(corridor.x + corridor.width + margin, y)
        push(corridor.x - width - margin, y)
      }
      slots.sort((a, b) => a.score - b.score)
      if (slots[0]) return slots[0]
    }

    const candidates = [
      { x: anchor.x + anchor.width + margin, y: anchor.y },
      { x: anchor.x - width - margin, y: anchor.y },
      { x: anchor.x, y: anchor.y + anchor.height + margin },
      { x: anchor.x, y: anchor.y - height - margin },
    ]
    const nearby = candidates.find((candidate) => fits(candidate.x, candidate.y))
    if (nearby) return nearby

    const centerX = anchor.x + anchor.width / 2
    const centerY = anchor.y + anchor.height / 2
    const grid: Array<{ x: number; y: number; score: number }> = []
    for (let y = 40; y <= layout.value.canvas.height - height - 40; y += 20) {
      for (let x = 40; x <= layout.value.canvas.width - width - 40; x += 20) {
        if (fits(x, y)) grid.push({ x, y, score: Math.hypot(x + width / 2 - centerX, y + height / 2 - centerY) })
      }
    }
    grid.sort((a, b) => a.score - b.score)
    return grid[0] ?? null
  }

  /**
   * Drop a whole common-layout shell onto a free patch of the sheet. The
   * preset arrives as rooms + shared walls + doorways + exterior windows, and
   * the inserted rooms stay selected so the landlord can drag or rotate the
   * block as one piece.
   */
  function insertPreset(presetId: string, mode: 'append' | 'replace' = 'append'): void {
    const preset = findLayoutPreset(presetId)
    if (!preset) return
    let base = layout.value
    let origin: { x: number; y: number } | null
    if (mode === 'replace') {
      const blank = cloneFloorplan(layout.value)
      blank.rooms = []
      blank.walls = []
      blank.doors = []
      blank.windows = []
      blank.furniture = []
      blank.comments = []
      base = blank
      origin = {
        x: Math.max(40, Math.round((blank.canvas.width - preset.width) / 2)),
        y: Math.max(40, Math.round((blank.canvas.height - preset.height) / 2)),
      }
    } else {
      origin = findPresetSpot(base, preset.width, preset.height)
    }
    if (!origin) {
      notify('图纸空白不够放这套户型，先清出空位或换一个预设', 'error')
      return
    }
    try {
      const result = stampPreset(base, preset, origin.x, origin.y)
      const label = mode === 'replace' ? `替换为预设「${preset.name}」` : `放入预设「${preset.name}」`
      if (!commit(result.plan, label)) return
      selection.value = result.roomIds.map((id) => ({ kind: 'room', id }))
      fitRevision.value += 1
      const suffix =
        mode === 'replace'
          ? '（已清空原户型，Ctrl+Z 可撤销）'
          : '，可整体拖动/旋转'
      notify(
        mode === 'replace'
          ? `已替换为「${preset.name}」：${result.roomIds.length} 间房 + ${result.furnitureIds.length} 件家具${suffix}`
          : `已放入「${preset.name}」：${result.roomIds.length} 间房 + ${result.furnitureIds.length} 件家具${suffix}`,
        'success',
      )
    } catch (error) {
      notify(errorMessage(error), 'error')
    }
  }

  function saveSelectedBlueprint(): void {
    const target = selected.value
    if (!target || target.kind !== 'room') {
      notify('先选中一个房间，再存入蓝图库', 'info')
      return
    }
    const snapshot = cloneFloorplan(layout.value)
    const room = snapshot.rooms.find((candidate) => candidate.id === target.id)
    if (!room) return
    const wallIds = new Set(room.wallIds)
    const blueprint: RoomBlueprint = {
      id: `bp-${Date.now().toString(36)}`,
      name: room.name.slice(0, 20),
      width: room.width,
      height: room.height,
      room,
      walls: snapshot.walls.filter((wall) => wallIds.has(wall.id)),
      doors: snapshot.doors.filter((door) => wallIds.has(door.wallId)),
      windows: snapshot.windows.filter((window) => wallIds.has(window.wallId)),
      furniture: snapshot.furniture.filter((item) => item.roomId === room.id),
      createdAt: Date.now(),
    }
    blueprints.value = [blueprint, ...blueprints.value].slice(0, 12)
    notify(`「${room.name}」已存入蓝图库，可连续放置`, 'success')
  }

  function deleteBlueprint(id: string): void {
    blueprints.value = blueprints.value.filter((item) => item.id !== id)
    if (pendingBlueprintId.value === id) pendingBlueprintId.value = null
  }

  function beginBlueprintPlacement(id: string): void {
    pendingBlueprintId.value = id
    tool.value = 'select'
    notify('移动鼠标定位，点击图纸放置整间蓝图；Esc 取消', 'info')
  }

  function cancelBlueprintPlacement(): void {
    pendingBlueprintId.value = null
  }

  function placePendingBlueprint(target: { x: number; y: number }): void {
    const blueprint = pendingBlueprint.value
    if (!blueprint) return
    const x = Math.round(Math.min(layout.value.canvas.width - blueprint.width - 20, Math.max(20, target.x)))
    const y = Math.round(Math.min(layout.value.canvas.height - blueprint.height - 20, Math.max(20, target.y)))
    try {
      const result = stampBlueprint(layout.value, blueprint, { x, y })
      if (selectionHasRoomCollision(result.plan, [{ kind: 'room', id: result.room.id }])) {
        notify('蓝图落点与现有房间重叠，换个位置再点一次', 'warning')
        return
      }
      if (commit(result.plan, '放置房间蓝图')) {
        selection.value = [{ kind: 'room', id: result.room.id }]
        notify(
          `已放置「${blueprint.name}」：${result.openingCount} 个门窗 + ${result.furnitureCount} 件家具`,
          'success',
        )
      }
    } catch (error) {
      notify(errorMessage(error), 'error')
    }
  }

  function duplicateSelection(): void {
    const refs = selection.value
    if (!refs.length) return
    const roomIds = new Set(refs.filter((ref) => ref.kind === 'room').map((ref) => ref.id))
    const furnitureIds = new Set(refs.filter((ref) => ref.kind === 'furniture').map((ref) => ref.id))
    const rooms = layout.value.rooms.filter((room) => roomIds.has(room.id))
    const bounds = selectionBounds(layout.value, refs)
    if (!bounds) return
    // A single selected room uses the corridor-first spot finder instead of
    // blindly hugging the original room, so the copy lands where people walk.
    if (rooms.length === 1 && refs.length === 1) {
      duplicateSelectedRoom()
      return
    }

    const insideSelectedRoom = (roomId: string | null | undefined): boolean => Boolean(roomId && roomIds.has(roomId))
    const looseFurniture = layout.value.furniture.filter(
      (item) => furnitureIds.has(item.id) && !insideSelectedRoom(item.roomId),
    )
    const offsets = rooms.length
      ? [
          { dx: bounds.width + 60, dy: 0 },
          { dx: -bounds.width - 60, dy: 0 },
          { dx: 0, dy: bounds.height + 60 },
          { dx: 0, dy: -bounds.height - 60 },
        ]
      : [{ dx: 50, dy: 50 }, { dx: -50, dy: 50 }, { dx: 50, dy: -50 }]

    const fitsAt = (dx: number, dy: number): boolean =>
      rooms.every((room) => {
        const x = room.x + dx
        const y = room.y + dy
        if (
          x < 20 ||
          y < 20 ||
          x + room.width > layout.value.canvas.width - 20 ||
          y + room.height > layout.value.canvas.height - 20
        ) {
          return false
        }
        return !layout.value.rooms.some(
          (other) =>
            !roomIds.has(other.id) &&
            x < other.x + other.width + 10 &&
            x + room.width + 10 > other.x &&
            y < other.y + other.height + 10 &&
            y + room.height + 10 > other.y,
        )
      })

    const offset = offsets.find(({ dx, dy }) => fitsAt(dx, dy))
    if (!offset) {
      notify('图纸里没有足够空位放下这一整组副本', 'error')
      return
    }

    try {
      let next = cloneFloorplan(layout.value)
      const copiedRooms: ObjectRef[] = []
      for (const room of rooms) {
        const result = duplicateRoom(next, room.id, { x: room.x + offset.dx, y: room.y + offset.dy })
        next = result.plan
        copiedRooms.push({ kind: 'room', id: result.room.id })
      }
      const copiedFurniture: ObjectRef[] = []
      for (const item of looseFurniture) {
        const result = addFurniture(next, item.type, { x: item.x + offset.dx, y: item.y + offset.dy }, {
          name: item.name,
          width: item.width,
          height: item.height,
          rotation: item.rotation,
          roomId: null,
          wallId: null,
        })
        next = result.plan
        copiedFurniture.push({ kind: 'furniture', id: result.furniture.id })
      }
      if (commit(next, '复制选中对象')) {
        selection.value = [...copiedRooms, ...copiedFurniture]
        notify(
          `已复制 ${copiedRooms.length} 间房${copiedFurniture.length ? ` + ${copiedFurniture.length} 件家具` : ''}`,
          'success',
        )
      }
    } catch (error) {
      notify(errorMessage(error), 'error')
    }
  }

  /** Endfield-style blueprint stamp: duplicate a whole room, contents included. */
  function duplicateSelectedRoom(): void {
    if (selection.value.length > 1) {
      duplicateSelection()
      return
    }
    const target = selected.value
    if (!target || target.kind !== 'room') {
      notify('先选中一个房间，再复制整间蓝图', 'info')
      return
    }
    const room = layout.value.rooms.find((candidate) => candidate.id === target.id)
    if (!room) return
    const spot = findRoomSpot(room.width, room.height, room)
    if (!spot) {
      notify('图纸里没有足够空位放下这间房的副本', 'error')
      return
    }
    try {
      const result = duplicateRoom(layout.value, room.id, spot)
      if (commit(result.plan, '复制房间蓝图')) {
        selection.value = [{ kind: 'room', id: result.room.id }]
        notify(
          `已复制「${room.name}」：4 面墙 + ${result.openingCount} 个门窗 + ${result.furnitureCount} 件家具`,
          'success',
        )
      }
    } catch (error) {
      notify(errorMessage(error), 'error')
    }
  }

  function quickRoom(): void {
    const width = 320
    const height = 300
    const margin = 24
    const roomFits = (x: number, y: number): boolean =>
      x >= 40 &&
      y >= 40 &&
      x + width <= layout.value.canvas.width - 40 &&
      y + height <= layout.value.canvas.height - 40 &&
      !layout.value.rooms.some(
        (room) =>
          x < room.x + room.width + margin &&
          x + width + margin > room.x &&
          y < room.y + room.height + margin &&
          y + height + margin > room.y,
      )
    const largest = [...layout.value.rooms]
      .filter((room) => room.functionType !== 'corridor')
      .sort((a, b) => b.width * b.height - a.width * a.height)[0]
    // Prefer a slot hugging the largest room so the new room appears next to
    // what the user is already looking at, instead of in a far corner.
    const candidates = largest
      ? [
          { x: largest.x + largest.width + 30, y: largest.y },
          { x: largest.x - width - 30, y: largest.y },
          { x: largest.x, y: largest.y + largest.height + 30 },
          { x: largest.x, y: largest.y - height - 30 },
        ]
      : []
    let spot = candidates.find((candidate) => roomFits(candidate.x, candidate.y)) ?? null
    if (!spot) {
      const centerX = layout.value.rooms.reduce((sum, room) => sum + room.x + room.width / 2, 0) / (layout.value.rooms.length || 1)
      const centerY = layout.value.rooms.reduce((sum, room) => sum + room.y + room.height / 2, 0) / (layout.value.rooms.length || 1)
      const grid: { x: number; y: number; score: number }[] = []
      for (let y = 40; y <= layout.value.canvas.height - height - 40; y += 20) {
        for (let x = 40; x <= layout.value.canvas.width - width - 40; x += 20) {
          if (roomFits(x, y)) grid.push({ x, y, score: Math.hypot(x + width / 2 - centerX, y + height / 2 - centerY) })
        }
      }
      grid.sort((a, b) => a.score - b.score)
      spot = grid[0] ?? null
    }
    if (!spot) {
      notify('图纸里没有找到能放下 3.2 × 3.0 m 房间的空位', 'error')
      return
    }
    try {
      const inferred = inferRoomFunctionForRect(layout.value, {
        x: spot.x,
        y: spot.y,
        width,
        height,
      })
      const created = addRoom(layout.value, spot, { x: spot.x + width, y: spot.y + height }, {
        name: nextFunctionRoomName(layout.value, inferred),
        functionType: inferred,
      })
      // 门朝相邻空间开：取距其他房间最近的墙，避免新房间的门对着空地。
      const wallDistance = (wallId: string): number => {
        const wall = created.plan.walls.find((candidate) => candidate.id === wallId)
        if (!wall) return Number.POSITIVE_INFINITY
        const point = { x: (wall.start.x + wall.end.x) / 2, y: (wall.start.y + wall.end.y) / 2 }
        return created.plan.rooms
          .filter((room) => room.id !== created.room.id)
          .reduce((best, room) => {
            const dx = Math.max(room.x - point.x, 0, point.x - (room.x + room.width))
            const dy = Math.max(room.y - point.y, 0, point.y - (room.y + room.height))
            return Math.min(best, Math.hypot(dx, dy))
          }, Number.POSITIVE_INFINITY)
      }
      const doorWallId = [...created.room.wallIds].sort((a, b) => wallDistance(a) - wallDistance(b))[0]
      const doorWall = created.plan.walls.find((wall) => wall.id === doorWallId)
      const doorWallLength = doorWall ? wallLength(doorWall) : width
      const withDoor = attachOpening(created.plan, doorWallId, (doorWallLength - 90) / 2, 'door')
      if (commit(withDoor.plan, '一键添加房间')) {
        selection.value = [{ kind: 'room', id: created.room.id }]
        tool.value = 'select'
        notify(`已一键生成「${created.room.name}」：功能按邻接推断，4 面墙 + 1 扇门（朝相邻空间）`, 'success')
      }
    } catch (error) {
      notify(errorMessage(error), 'error')
    }
  }

  function closeWallRooms(): number {
    try {
      const result = closeWallLoops(layout.value)
      if (!result.rooms.length) {
        const unassigned = layout.value.walls.filter((wall) => !wall.roomId).length
        notify(
          unassigned >= 4
            ? `有 ${unassigned} 段未归属墙，但没形成横平竖直的闭合矩形；检查四角是否接上`
            : '先画出 4 面闭合的外墙（横平竖直），再点「闭合墙线」',
          'warning',
        )
        return 0
      }
      let plan = result.plan
      const suggestions: RoomSemanticSuggestion[] = []
      for (const created of result.rooms) {
        const room = plan.rooms.find((candidate) => candidate.id === created.id)
        if (!room) continue
        const neighbors = plan.rooms.filter((candidate) => candidate.id !== room.id)
        const inferred = inferRoomSemantics(room, neighbors, plan.furniture)
        const name = uniqueSemanticName(inferred.name, plan.rooms, room.id)
        plan = renameRoom(plan, room.id, name)
        plan = setRoomFunction(plan, room.id, inferred.functionType)
        suggestions.push({ ...inferred, name })
      }
      if (!commit(plan, `闭合 ${result.rooms.length} 间房间并推断功能`)) return 0
      semanticSuggestions.value = suggestions
      selection.value = result.rooms.map((room) => ({ kind: 'room', id: room.id }))
      tool.value = 'select'
      notify(
        `已把墙线闭合为 ${result.rooms.length} 间房，自动推断为「${suggestions.map((item) => item.name).join('、')}」；可在属性面板改`,
        'success',
      )
      return result.rooms.length
    } catch (error) {
      notify(errorMessage(error), 'error')
      return 0
    }
  }

  function applySemanticSuggestion(roomId: string, name: string, functionType: RoomFunction): boolean {
    const suggestion = semanticSuggestions.value.find((item) => item.roomId === roomId)
    if (!suggestion) return false
    const trimmed = name.trim()
    if (!trimmed) {
      notify('房间名不能为空', 'warning')
      return false
    }
    const next = perform('确认房间语义', (plan) => {
      const renamed = renameRoom(plan, roomId, trimmed)
      return setRoomFunction(renamed, roomId, functionType)
    })
    if (!next) {
      // 已经是建议值时 commit 不产生 diff，也算确认完成。
      if (trimmed === suggestion.name && functionType === suggestion.functionType) {
        semanticSuggestions.value = semanticSuggestions.value.filter((item) => item.roomId !== roomId)
        return true
      }
      return false
    }
    semanticSuggestions.value = semanticSuggestions.value.filter((item) => item.roomId !== roomId)
    return true
  }

  function dismissSemanticSuggestions(): void {
    semanticSuggestions.value = []
  }

  function updateSemanticSuggestionDraft(
    roomId: string,
    patch: Partial<Pick<RoomSemanticSuggestion, 'name' | 'functionType'>>,
  ): void {
    semanticSuggestions.value = semanticSuggestions.value.map((item) =>
      item.roomId === roomId ? { ...item, ...patch } : item,
    )
  }

  function revealRoom(roomId: string): void {
    const room = layout.value.rooms.find((candidate) => candidate.id === roomId)
    if (!room) return
    selection.value = [{ kind: 'room', id: roomId }]
    tool.value = 'select'
  }

  function createWall(start: { x: number; y: number }, end: { x: number; y: number }): void {
    try {
      const result = addWall(layout.value, start, end)
      if (commit(result.plan, '绘制单段墙')) {
        selection.value = [{ kind: 'wall', id: result.wall.id }]
        notify('墙体已绘制，门窗可吸附到墙体', 'success')
      }
    } catch (error) {
      notify(errorMessage(error), 'error')
    }
  }

  async function detectWallCandidates(): Promise<number> {
    const image = underlay.value
    if (!image) {
      notify('先上传一张户型底图，再识别墙线', 'warning')
      return 0
    }
    wallDetectionBusy.value = true
    try {
      const loaded = await loadUnderlayImage(image.dataUrl)
      const scale = Math.min(1, 1600 / Math.max(loaded.naturalWidth, loaded.naturalHeight))
      const width = Math.max(1, Math.round(loaded.naturalWidth * scale))
      const height = Math.max(1, Math.round(loaded.naturalHeight * scale))
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) throw new Error('浏览器无法读取底图像素')
      context.drawImage(loaded, 0, 0, width, height)
      const pixels = context.getImageData(0, 0, width, height)
      const runs = detectWallLines(width, height, pixels.data)
      const candidates = candidatesToWorld(
        runs,
        {
          x: image.x,
          y: image.y,
          width: image.width,
          height: image.height,
          imageWidth: width,
          imageHeight: height,
        },
        layout.value.canvas.snap,
        100,
      )
      wallCandidates.value = candidates
      notify(
        candidates.length
          ? `识别到 ${candidates.length} 段长直墙候选；逐段点选后再生成墙体`
          : '没有识别到足够长的横竖墙线，换一张对比更清楚的图，或手动补墙',
        candidates.length ? 'success' : 'warning',
      )
      return candidates.length
    } catch (error) {
      notify(errorMessage(error), 'error')
      return 0
    } finally {
      wallDetectionBusy.value = false
    }
  }

  function loadUnderlayImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => reject(new Error('底图格式无法识别'))
      image.src = src
    })
  }

  function toggleWallCandidate(id: string): void {
    wallCandidates.value = wallCandidates.value.map((candidate) =>
      candidate.id === id ? { ...candidate, selected: !candidate.selected } : candidate,
    )
  }

  function toggleWallCandidateNearPoint(point: Point, tolerance = 28): boolean {
    let nearest: WallCandidate | null = null
    let nearestDistance = tolerance
    for (const candidate of wallCandidates.value) {
      const distance = projectPointToSegment(point, candidate.start, candidate.end).distance
      if (distance <= nearestDistance) {
        nearest = candidate
        nearestDistance = distance
      }
    }
    if (!nearest) return false
    toggleWallCandidate(nearest.id)
    return true
  }

  function setAllWallCandidates(selected: boolean): void {
    wallCandidates.value = wallCandidates.value.map((candidate) => ({ ...candidate, selected }))
  }

  function clearWallCandidates(): void {
    wallCandidates.value = []
  }

  function confirmWallCandidates(): number {
    const selected = wallCandidates.value.filter((candidate) => candidate.selected)
    if (!selected.length) {
      notify('先在橙色候选里点选至少一段墙', 'warning')
      return 0
    }
    let plan = cloneFloorplan(layout.value)
    let added = 0
    for (const candidate of selected) {
      const exists = plan.walls.some((wall) => {
        const same = (a: Point, b: Point): boolean => Math.hypot(a.x - b.x, a.y - b.y) <= 2
        return (same(wall.start, candidate.start) && same(wall.end, candidate.end)) ||
          (same(wall.start, candidate.end) && same(wall.end, candidate.start))
      })
      if (exists) continue
      plan = addWall(plan, candidate.start, candidate.end).plan
      added += 1
    }
    if (!added) {
      notify('选中的墙段都已经存在，没有重复生成', 'info')
      wallCandidates.value = []
      return 0
    }
    if (!commit(plan, `确认 ${added} 段识别墙线`)) return 0
    wallCandidates.value = []
    notify(`已生成 ${added} 段墙；接着点「闭合墙线」自动成房并推断功能`, 'success')
    return added
  }

  function createOpening(point: { x: number; y: number }, type: 'door' | 'window', maxWallDistance = 45): void {
    try {
      const result = attachOpeningAtPoint(layout.value, point, type, maxWallDistance)
      if (commit(result.plan, type === 'door' ? '添加门' : '添加窗')) {
        selection.value = [{ kind: type, id: result.opening.id }]
        notify(`${type === 'door' ? '门' : '窗'}已吸附到墙体并 clamp 到有效区间`, 'success')
      }
    } catch (error) {
      notify(errorMessage(error), 'error')
    }
  }

  function createComment(point: { x: number; y: number }): void {
    try {
      const result = addComment(layout.value, point)
      if (commit(result.plan, '添加留言')) {
        selection.value = [{ kind: 'comment', id: result.comment.id }]
        notify('留言已添加，可在右侧属性面板编辑', 'success')
      }
    } catch (error) {
      notify(errorMessage(error), 'error')
    }
  }

  function setActiveFurnitureType(type: FurnitureType): void {
    activeFurnitureType.value = type
  }

  function setActiveUtilityKind(kind: UtilityPointKind): void {
    activeUtilityKind.value = kind
  }

  /** 点位落位 + 同类最近点自动接一根正交管；整次操作只进一条 undo。 */
  function createUtilityAt(point: Point): void {
    const stamp = Date.now().toString(36)
    const suffix = Math.random().toString(36).slice(2, 6)
    const result = placeUtilityPoint(layout.value, {
      kind: activeUtilityKind.value,
      point,
      id: `utility-${activeUtilityKind.value}-${stamp}-${suffix}`,
      routeId: `route-${activeUtilityKind.value}-${stamp}-${suffix}`,
    })
    if (!result.createdRouteId && result.plan === layout.value) {
      notify(result.reason ?? '点位没有放下', 'warning')
      return
    }
    const pointId = result.plan.utility.points[result.plan.utility.points.length - 1]?.id
    const label = result.createdRouteId ? '放置管线点位并接通管线' : '放置管线点位'
    if (!commit(result.plan, label)) return
    selection.value = result.createdRouteId
      ? [{ kind: 'utility_route', id: result.createdRouteId }]
      : pointId
        ? [{ kind: 'utility_point', id: pointId }]
        : []
    notify(result.reason ?? '点位已放下；移动鼠标到同类点位 6m 内会自动接线', 'success')
  }

  function updateSelectedUtilityPoint(patch: Partial<Pick<UtilityPoint, 'label' | 'rotation'>>): void {
    if (selected.value?.kind !== 'utility_point') return
    const next = updateUtilityPoint(layout.value, selected.value.id, patch)
    commit(next, '修改管线点位')
  }

  function setSelectedUtilityRouteStatus(status: UtilityStatus): void {
    if (selected.value?.kind !== 'utility_route') return
    const routeId = selected.value.id
    const next = updateUtilityRouteStatus(layout.value, routeId, status)
    if (!commit(next, `管线状态改为 ${status}`)) return
    if (status === 'LEAK') {
      notify('已标记泄漏：该管段停止流动并在 3D 闪红，建议登记水电报修', 'warning')
      announceLeak(routeId)
    }
    if (status === 'BROKEN') notify('已标记断管：3D 显示红色断点，覆盖不计入该房间', 'warning')
    if (status === 'OK') {
      notify('管线已恢复正常', 'success')
      useGameplayStore().clearLeakNotice(routeId)
      refreshSmart()
    }
  }

  function createFurnitureAt(point: { x: number; y: number }, rotation = 0): void {
    try {
      const result = addFurniture(layout.value, activeFurnitureType.value, point, { rotation })
      if (commit(result.plan, `放置${furnitureSpec(result.furniture.type).label}`)) {
        selection.value = [{ kind: 'furniture', id: result.furniture.id }]
        notify(`${result.furniture.name}已放置，可拖动或旋转`, 'success')
      }
    } catch (error) {
      notify(errorMessage(error), 'error')
    }
  }

  /**
   * 批量标注未标注房间：按邻接厨房/卫浴推断，其余默认卧室。
   * 空间规则面板的「N 间房未标注」点一下即可清掉，不必逐间打开属性。
   */
  function assignUnlabeledRooms(): number {
    const targets = layout.value.rooms.filter(
      (room) =>
        (room.functionType ?? 'other') === 'other' && !/走廊|过道/.test(room.name ?? ''),
    )
    if (!targets.length) {
      notify('没有需要标注功能的房间', 'info')
      return 0
    }
    let plan = cloneFloorplan(layout.value)
    for (const room of targets) {
      const inferred = inferRoomFunctionForRect(plan, room)
      plan = setRoomFunction(plan, room.id, inferred)
    }
    if (!commit(plan, `批量标注 ${targets.length} 间房`)) return 0
    notify(
      `已按邻接批量标注 ${targets.length} 间房（默认卧室，靠厨房/卫浴会跟随）；可逐间在属性面板修改`,
      'success',
    )
    return targets.length
  }

  /**
   * 重排单间：清掉该间现有家具/留言后重新套系摆放。
   * 解决「一键布置只填空房，已满房间改不了」的问题。
   */
  function refurnishRoom(roomId: string): void {
    const room = layout.value.rooms.find((item) => item.id === roomId)
    if (!room) {
      notify('房间不存在，可能已被删除', 'warning')
      return
    }
    const plan = cloneFloorplan(layout.value)
    plan.furniture = plan.furniture.filter((item) => item.roomId !== roomId)
    const placements = autoFurnishPlan(plan, { onlyEmpty: false }).filter(
      (placement) => placement.roomId === roomId,
    )
    if (!placements.length) {
      notify(`「${room.name}」空间太窄，套系家具放不下；先拉大房间或改功能`, 'warning')
      return
    }
    let next = plan
    let placed = 0
    for (const placement of placements) {
      try {
        const result = addFurniture(next, placement.type, { x: placement.x, y: placement.y }, {
          rotation: placement.rotation,
          roomId: placement.roomId,
        })
        next = result.plan
        placed += 1
      } catch {
        // 单件失败不影响其余摆放
      }
    }
    if (!placed) {
      notify(`「${room.name}」套系家具全部被碰撞挡下，先调整门窗/拉大空间`, 'warning')
      return
    }
    if (!commit(next, `重排「${room.name}」家具`)) return
    selection.value = []
    notify(`已重排「${room.name}」：清空旧家具后放入 ${placed} 件（可撤销）`, 'success')
  }

  /**
   * 一键布置：给每间还没有家具的房间配基础家具。
   * 「3 分钟复刻图纸」的关键一步——拖完房间后不必逐件摆放。
   */
  function autoFurnish(): void {
    const placements = autoFurnishPlan(layout.value, { onlyEmpty: true })
    if (!placements.length) {
      notify('没有可自动布置的空房间：先拖出房间，或清掉旧家具再试', 'info')
      return
    }
    let plan = cloneFloorplan(layout.value)
    const ids: string[] = []
    let failed = 0
    for (const placement of placements) {
      try {
        const result = addFurniture(plan, placement.type, { x: placement.x, y: placement.y }, {
          rotation: placement.rotation,
          roomId: placement.roomId,
        })
        plan = result.plan
        ids.push(result.furniture.id)
      } catch {
        failed += 1
      }
    }
    if (!ids.length) {
      notify('房间空间不够，家具放不下；先把房间拉大一点', 'warning')
      return
    }
    if (!commit(plan, '一键布置家具')) {
      notify('布置结果与当前图纸一致，未产生变更', 'info')
      return
    }
    selection.value = ids.map((id) => ({ kind: 'furniture', id }))
    const skipped = failed ? `；${failed} 件因空间不足跳过` : ''
    notify(`已一键布置 ${ids.length} 件家具，背面贴墙、正面朝屋内${skipped}`, 'success')
  }

  function beginFurnitureGesture(id: string): void {
    if (selected.value?.kind !== 'furniture' || selected.value.id !== id) {
      selection.value = [{ kind: 'furniture', id }]
    }
    if (!furnitureGestureBaseline) furnitureGestureBaseline = cloneFloorplan(layout.value)
  }

  /** 拖动期间直接更新响应式模型，不写入历史；松手时只压入一条历史。 */
  function previewFurniturePosition(id: string, x: number, y: number): void {
    const item = layout.value.furniture.find((candidate) => candidate.id === id)
    if (!item) return
    const center = clampFurnitureCenter(
      { x, y },
      item.width,
      item.height,
      item.rotation,
      layout.value.canvas,
    )
    item.x = Math.round(center.x)
    item.y = Math.round(center.y)
    item.roomId = nearestRoomId(layout.value.rooms, { x: item.x, y: item.y }) ?? item.roomId ?? null
    layout.value.updatedAt = new Date().toISOString()
  }

  function endFurnitureGesture(): void {
    if (!furnitureGestureBaseline) return
    const baseline = furnitureGestureBaseline
    furnitureGestureBaseline = null
    if (fingerprint(layout.value) === fingerprint(baseline)) return
    history.push(baseline, '拖动家具')
    refreshHistoryState()
    lastError.value = ''
  }

  function updateSelectedRoomFunction(functionType: RoomFunction): void {
    if (selected.value?.kind !== 'room') return
    perform('设置空间功能', (plan) => setRoomFunction(plan, selected.value!.id, functionType))
  }

  function updateSelectedFurniture(
    patch: Partial<Pick<Furniture, 'name' | 'x' | 'y' | 'width' | 'height' | 'rotation' | 'roomId' | 'wallId'>>,
  ): void {
    if (selected.value?.kind !== 'furniture') return
    perform('编辑家具属性', (plan) => updateFurniture(plan, selected.value!.id, patch))
  }

  function rotateSelectedFurniture(rotation: number): void {
    if (selected.value?.kind !== 'furniture') return
    perform('旋转家具', (plan) => updateFurniture(plan, selected.value!.id, { rotation }))
  }

  function rotateSelectedFurnitureBy(delta: number): void {
    const detail = selectedDetail.value
    if (detail?.kind !== 'furniture') return
    rotateSelectedFurniture(detail.value.rotation + delta)
  }

  function attachSelectedFurnitureToWall(): void {
    if (selected.value?.kind !== 'furniture') return
    const next = perform('吸附家具到墙体', (plan) =>
      attachFurnitureToNearestWall(plan, selected.value!.id),
    )
    if (next) notify('已吸附到 180 cm 范围内最近的墙体', 'success')
  }

  function updateSelectedFurniturePosition(axis: 'x' | 'y', value: number): void {
    if (selected.value?.kind !== 'furniture') return
    updateSelectedFurniture({ [axis]: value })
  }

  function removeObject(kind: FloorplanObjectKind, id: string): void {
    const label = describeHit(layout.value, kind, id)
    const next = perform(`${kind === 'room' ? '删除房间' : '删除对象'}${label ? ` · ${label}` : ''}`, (plan) => {
      if (kind === 'utility_point') return deleteUtilityPoint(plan, id)
      if (kind === 'utility_route') return deleteUtilityRoute(plan, id)
      return deleteObject(plan, kind, id)
    })
    if (next) {
      selection.value = []
      notify('对象已删除；墙体删除时已级联清理门窗', 'success')
    }
  }

  function deleteSelected(): void {
    if (!selected.value) return
    removeObject(selected.value.kind, selected.value.id)
  }

  function undo(): void {
    const transition = history.undo(layout.value)
    if (!transition) return
    layout.value = ensurePlan({ ...transition.state, version: layout.value.version, updatedAt: new Date().toISOString() })
    selection.value = []
    semanticSuggestions.value = []
    refreshHistoryState()
    refreshSmart()
    notify(`已撤销：${transition.label}`, 'info')
  }

  function redo(): void {
    const transition = history.redo(layout.value)
    if (!transition) return
    layout.value = ensurePlan({ ...transition.state, version: layout.value.version, updatedAt: new Date().toISOString() })
    selection.value = []
    semanticSuggestions.value = []
    refreshHistoryState()
    refreshSmart()
    notify(`已重做：${transition.label}`, 'info')
  }

  function renameSelectedRoom(name: string): void {
    if (selected.value?.kind !== 'room') return
    perform('重命名房间', (plan) => renameRoom(plan, selected.value!.id, name))
  }

  function recolorSelectedRoom(color: string): void {
    if (selected.value?.kind !== 'room') return
    perform('更换房间色', (plan) => recolorRoom(plan, selected.value!.id, color))
  }

  function updateSelectedComment(text: string): void {
    if (selected.value?.kind !== 'comment') return
    perform('编辑留言', (plan) => updateComment(plan, selected.value!.id, text))
  }

  function setSelectedDoorSwing(swing: 'left' | 'right'): void {
    if (selected.value?.kind !== 'door') return
    perform('调整门扇方向', (plan) => updateDoor(plan, selected.value!.id, { swing }))
  }

  function applyLoadedLayout(response: LayoutResponse, existedOnServer = true): void {
    layout.value = ensurePlan(structuredClone(response.data))
    layout.value.version = response.version
    baseline.value = cloneFloorplan(layout.value)
    savedFingerprint.value = fingerprint(layout.value)
    lastSavedAt.value = response.updatedAt
    hasLoaded.value = true
    loadState.value = 'ready'
    backendOnline.value = true
    lastError.value = ''
    history.clear()
    refreshHistoryState()
    selection.value = layout.value.rooms[0] ? [{ kind: 'room', id: layout.value.rooms[0].id }] : []
    if (!existedOnServer) {
      savedFingerprint.value = ''
      notify('服务端尚无此户型，首次保存会创建 v1', 'info')
    }
  }

  async function load(layoutId = layout.value.id): Promise<void> {
    loading.value = true
    loadState.value = 'loading'
    lastError.value = ''
    try {
      const response = await api.getLayout(layoutId)
      applyLoadedLayout(response)
      await loadListingProfile(layoutId)
    } catch (error) {
      hasLoaded.value = true
      if (error instanceof ApiError && error.code === 'LAYOUT_NOT_FOUND') {
        layout.value = ensurePlan(structuredClone(STARTER))
        layout.value.id = layoutId
        layout.value.version = 0
        baseline.value = cloneFloorplan(layout.value)
        savedFingerprint.value = ''
        backendOnline.value = true
        loadState.value = 'missing'
        listingProfile.value = emptyListingProfile(layoutId)
        selection.value = layout.value.rooms[0] ? [{ kind: 'room', id: layout.value.rooms[0].id }] : []
        notify('服务端尚无此户型，当前为本地草稿；保存后建立云端版本', 'warning')
      } else {
        // 关键门禁：非 404 失败不能把 starter/本地缓存当成服务端基线。
        // 保留当前画面供用户查看，但 canSave=false，必须先重新加载或导出本地副本。
        backendOnline.value = false
        loadState.value = 'error'
        lastError.value = errorMessage(error)
        savedFingerprint.value = ''
        notify(`${lastError.value}；当前已禁止保存，请重新加载或导出本地副本`, 'error')
      }
    } finally {
      loading.value = false
    }
  }

  async function save(): Promise<boolean> {
    if (saving.value) return false
    if (!canSave.value) {
      notify('当前未成功同步到服务端，已禁止保存覆盖；请重新加载或导出本地副本', 'error')
      return false
    }
    saving.value = true
    lastError.value = ''
    try {
      const response = await api.saveLayout(layout.value.id, {
        version: layout.value.version,
        data: { ...layout.value, version: layout.value.version },
      })
      layout.value = structuredClone(response.data)
      layout.value.version = response.version
      baseline.value = cloneFloorplan(layout.value)
      savedFingerprint.value = fingerprint(layout.value)
      lastSavedAt.value = response.updatedAt
      backendOnline.value = true
      loadState.value = 'ready'
      conflict.value = null
      notify(`图纸已保存为 v${response.version}`, 'success')
      useLabStore().action('layout.saved', {
        version: response.version,
        rooms: layout.value.rooms.length,
        walls: layout.value.walls.length,
        furniture: layout.value.furniture.length,
      })
      return true
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        const detail = error.detail as { latest?: LayoutResponse } | null
        if (detail?.latest) {
          const merged = mergeFloorplans(detail.latest.data, layout.value, 'local', {
            base: baseline.value,
          })
          conflict.value = {
            latest: detail.latest,
            message: error.message,
            mergeStats: merged.stats,
          }
          backendOnline.value = true
          notify('云端版本已更新，请选择刷新或合并', 'warning')
          return false
        }
      }
      backendOnline.value = false
      lastError.value = errorMessage(error)
      notify(lastError.value, 'error')
      return false
    } finally {
      saving.value = false
    }
  }

  async function loadListingProfile(layoutId = layout.value.id): Promise<void> {
    listingLoading.value = true
    try {
      const profile = await api.getListingProfile(layoutId)
      listingProfile.value = profile
      backendOnline.value = true
    } catch (error) {
      listingProfile.value = emptyListingProfile(layoutId)
      if (error instanceof ApiError && error.code === 'LAYOUT_NOT_FOUND') {
        notify('房源档案要绑定已保存的户型；保存图纸后再填档案', 'warning')
      } else {
        notify(`房源档案读取失败：${errorMessage(error)}`, 'error')
      }
    } finally {
      listingLoading.value = false
    }
  }

  async function saveListingProfile(input: ListingProfileInput): Promise<boolean> {
    if (listingSaving.value) return false
    listingSaving.value = true
    try {
      const saved = await api.saveListingProfile(layout.value.id, input)
      listingProfile.value = saved
      notify('房源档案已保存到服务端', 'success')
      return true
    } catch (error) {
      notify(errorMessage(error), 'error')
      return false
    } finally {
      listingSaving.value = false
    }
  }

  function loadServerVersion(): void {
    if (!conflict.value) return
    const latest = conflict.value.latest
    conflict.value = null
    applyLoadedLayout(latest)
    history.clear()
    refreshHistoryState()
    notify(`已载入服务端 v${latest.version}`, 'success')
  }

  async function mergeAndSave(): Promise<void> {
    if (!conflict.value) return
    const latest = conflict.value.latest
    const result = mergeFloorplans(latest.data, layout.value, 'local', {
      base: baseline.value,
    })
    const issues = validateFloorplan(result.plan)
    if (issues.length) {
      notify(`合并结果未通过校验：${issues[0].message}`, 'error')
      return
    }
    layout.value = { ...result.plan, version: latest.version }
    baseline.value = cloneFloorplan(latest.data)
    savedFingerprint.value = fingerprint(latest.data)
    conflict.value = null
    history.clear()
    refreshHistoryState()
    selection.value = []
    const deleted = result.stats.deletedFromLocal
      ? `，保留本地删除 ${result.stats.deletedFromLocal} 项`
      : ''
    notify(
      `已合并服务端新增 ${result.stats.addedFromServer} 项${deleted}；同 ID 采用本地修改，准备保存`,
      'info',
    )
    await save()
  }

  function dismissConflict(): void {
    conflict.value = null
  }

  function resetToStarter(): void {
    layout.value = ensurePlan(structuredClone(STARTER))
    layout.value.version = 0
    layout.value.updatedAt = new Date().toISOString()
    baseline.value = cloneFloorplan(layout.value)
    savedFingerprint.value = ''
    conflict.value = null
    if (loadState.value !== 'error') loadState.value = 'missing'
    history.clear()
    refreshHistoryState()
    selection.value = layout.value.rooms[0] ? [{ kind: 'room', id: layout.value.rooms[0].id }] : []
    notify('已重置为示例户型（本地草稿）', 'info')
  }

  /** 加载失败时至少让用户把当前画面带走，而不是用 starter 覆盖服务端。 */
  function exportLocalCopy(): void {
    const blob = new Blob([JSON.stringify(layout.value, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    anchor.href = url
    anchor.download = `${layout.value.id}-local-${stamp}.json`
    anchor.click()
    globalThis.setTimeout(() => URL.revokeObjectURL(url), 0)
    notify('已导出当前本地副本（未写入服务端）', 'info')
  }

  return {
    layout,
    tool,
    wallMode,
    activeFurnitureType,
    activeUtilityKind,
    selected,
    selection,
    selectionCount,
    selectedItemsDetail,
    blueprints,
    pendingBlueprintId,
    pendingBlueprint,
    underlay,
    underlayTool,
    underlayCalibrationPoints,
    setUnderlayTool,
    setUnderlayPosition,
    zoomUnderlayAt,
    addUnderlayCalibrationPoint,
    cancelUnderlayCalibration,
    applyUnderlayCalibration,
    setUnderlayImage,
    fitUnderlay,
    scaleUnderlay,
    nudgeUnderlay,
    setUnderlayOpacity,
    toggleUnderlayVisible,
    removeUnderlay,
    hover,
    loading,
    saving,
    hasLoaded,
    loadState,
    canSave,
    backendOnline,
    lastError,
    conflict,
    notices,
    listingProfile,
    listingLoading,
    listingSaving,
    loadListingProfile,
    saveListingProfile,
    wallCandidates,
    wallDetectionBusy,
    semanticSuggestions,
    detectWallCandidates,
    toggleWallCandidate,
    toggleWallCandidateNearPoint,
    setAllWallCandidates,
    clearWallCandidates,
    confirmWallCandidates,
    applySemanticSuggestion,
    dismissSemanticSuggestions,
    updateSemanticSuggestionDraft,
    revealRoom,
    isDirty,
    syncState,
    syncLabel,
    lastSavedAt,
    canUndo,
    canRedo,
    fitRevision,
    undoLabel,
    redoLabel,
    stats,
    spatialReport,
    selectedDetail,
    notify,
    dismissNotice,
    setTool,
    setWallMode,
    setActiveFurnitureType,
    setActiveUtilityKind,
    activeSmartSubtype,
    smartValues,
    smartCycleNodeIds,
    setActiveSmartSubtype,
    placeSmartNodeAt,
    connectSmartNodes,
    updateSelectedSmartNodeConfig,
    applySmartTemplate,
    triggerSmartMotion,
    refreshSmart,
    createUtilityAt,
    updateSelectedUtilityPoint,
    setSelectedUtilityRouteStatus,
    select,
    setSelection,
    toggleSelection,
    isSelected,
    selectionGestureCollision,
    selectionGestureOrigin,
    beginSelectionGesture,
    previewSelectionMove,
    previewSelectionRotate,
    endSelectionGesture,
    cancelSelectionGesture,
    rotateSelected,
    deleteSelection,
    duplicateSelection,
    insertPreset,
    saveSelectedBlueprint,
    deleteBlueprint,
    beginBlueprintPlacement,
    cancelBlueprintPlacement,
    placePendingBlueprint,
    createRoom,
    quickRoom,
    closeWallRooms,
    duplicateSelectedRoom,
    createWall,
    createOpening,
    createComment,
    createFurnitureAt,
    autoFurnish,
    assignUnlabeledRooms,
    refurnishRoom,
    beginFurnitureGesture,
    previewFurniturePosition,
    endFurnitureGesture,
    updateSelectedRoomFunction,
    updateSelectedFurniture,
    updateSelectedFurniturePosition,
    rotateSelectedFurniture,
    rotateSelectedFurnitureBy,
    attachSelectedFurnitureToWall,
    removeObject,
    deleteSelected,
    undo,
    redo,
    renameSelectedRoom,
    recolorSelectedRoom,
    updateSelectedComment,
    setSelectedDoorSwing,
    load,
    save,
    loadServerVersion,
    mergeAndSave,
    dismissConflict,
    resetToStarter,
    exportLocalCopy,
  }
})
