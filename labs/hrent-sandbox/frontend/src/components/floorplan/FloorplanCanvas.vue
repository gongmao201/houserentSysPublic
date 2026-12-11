<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import type { EditorDraft, ViewTransform } from '@/engine/floorplan/renderer'
import {
  drawFloorplan,
  fitView,
  screenToWorld,
} from '@/engine/floorplan/renderer'
import {
  clampPointToCanvas,
  clampOpeningOffset,
  findNearestWall,
  snapPoint,
  wallLength,
} from '@/engine/floorplan/geometry'
import { hitTestFloorplan } from '@/engine/floorplan/hitTest'
import { rectHasRoomCollision, snapRoomRect } from '@/engine/floorplan/operations'
import { FURNITURE_CATALOG } from '@/engine/floorplan/furniture'
import { UTILITY_POINT_META } from '@/engine/floorplan/utility'
import {
  hitSmartAt,
  smartNodeLabel,
  SMART_NODE_META,
  SMART_SUBTYPE_ORDER,
  validateSmartConnection,
} from '@/engine/floorplan/smart'
import { SMART_TEMPLATES } from '@/engine/floorplan/smartTemplates'
import {
  evaluateFurniturePlacement,
  orientationLabel,
  snapFurnitureAgainstWall,
} from '@/engine/floorplan/placement'
import { LAYOUT_PRESETS, presetNetArea, type LayoutPreset, type PresetRoom } from '@/data/layoutPresets'
import { useFloorplanStore } from '@/stores/floorplan'
import { useGameplayStore } from '@/stores/gameplay'
import type { FloorplanTool, ObjectRef, Point, SmartNodeSubtype, UtilityPointKind } from '@/types'
import AppIcon from '../ui/AppIcon.vue'

interface DrawState {
  kind: 'room' | 'wall'
  start: Point
  current: Point
}

interface FurnitureDragState {
  id: string
  offset: Point
}

interface PanState {
  startClient: Point
  startOffset: { x: number; y: number }
}

interface UnderlayDragState {
  start: Point
  origin: { x: number; y: number }
}

interface SmartDragState {
  fromNodeId: string
  start: Point
  current: Point
  moved: boolean
}

const store = useFloorplanStore()
const { layout, tool, wallMode, selected, selection, selectionCount, selectionGestureCollision, selectionGestureOrigin, hover, loading, activeFurnitureType, activeUtilityKind, activeSmartSubtype, smartValues, smartCycleNodeIds, blueprints, pendingBlueprintId,     pendingBlueprint, fitRevision, underlay, underlayTool, underlayCalibrationPoints, wallCandidates, wallDetectionBusy } = storeToRefs(store)
const gameplay = useGameplayStore()
const { roomOperations } = storeToRefs(gameplay)

const wrapperRef = ref<HTMLDivElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const view = ref<ViewTransform>({ scale: 0.5, offsetX: 0, offsetY: 0 })
const size = ref({ width: 1, height: 1 })
const drawState = ref<DrawState | null>(null)
const furnitureDrag = ref<FurnitureDragState | null>(null)
const marquee = ref<{ start: Point; end: Point; additive: boolean } | null>(null)
const selectionDrag = ref<{ start: Point; moved: boolean } | null>(null)
const blueprintOpen = ref(false)
const presetMode = ref<'append' | 'replace'>('append')
// The plan card is only ~250 px tall on a phone, so a popover anchored to its
// bottom edge gets clipped by the canvas. On narrow screens the panel is
// teleported to the body and shown as a bottom sheet instead.
const compact = ref(false)
let compactQuery: MediaQueryList | null = null
const syncCompact = (event: MediaQueryList | MediaQueryListEvent) => {
  compact.value = event.matches
}
const presets = LAYOUT_PRESETS
const PRESET_THUMB_TONE: Record<string, string> = {
  living: '#f6e3cf',
  bedroom: '#dce9f2',
  kitchen: '#e9f0dc',
  toilet: '#dceef0',
  bathroom: '#dceef0',
  corridor: '#e7e0d2',
  balcony: '#e3ede1',
  study: '#ede4f2',
  other: '#efe9df',
}
/** Miniature plan for the preset cards, scaled from the preset's own cm grid. */
function presetRoomStyle(preset: LayoutPreset, room: PresetRoom): Record<string, string> {
  return {
    left: `${(room.x / preset.width) * 100}%`,
    top: `${(room.y / preset.height) * 100}%`,
    width: `${(room.width / preset.width) * 100}%`,
    height: `${(room.height / preset.height) * 100}%`,
    background: PRESET_THUMB_TONE[room.functionType] ?? '#efe9df',
  }
}
function placePreset(id: string): void {
  store.insertPreset(id, presetMode.value)
  // Collapse the dock: the freshly stamped block sits low on the sheet and the
  // open panel would cover exactly the part the landlord wants to inspect.
  blueprintOpen.value = false
}

function oneTapFurnish(): void {
  store.autoFurnish()
  scheduleRender()
}

const blueprintGhost = computed(() => {
  if (!pendingBlueprint.value || !cursorWorld.value) return null
  const rect = {
    x: Math.round(cursorWorld.value.x - pendingBlueprint.value.width / 2),
    y: Math.round(cursorWorld.value.y - pendingBlueprint.value.height / 2),
    width: pendingBlueprint.value.width,
    height: pendingBlueprint.value.height,
  }
  return {
    ...rect,
    label: pendingBlueprint.value.name,
    collision: rectHasRoomCollision(layout.value, rect),
  }
})
const panState = ref<PanState | null>(null)
const underlayDrag = ref<UnderlayDragState | null>(null)
const smartDrag = ref<SmartDragState | null>(null)
const hoverOpening = ref<Extract<EditorDraft, { kind: 'opening' }> | null>(null)
const cursorWorld = ref<Point | null>(null)
const pointerInside = ref(false)
const spaceDown = ref(false)
const shiftDown = ref(false)
const placementRotation = ref(0)
const coachDismissed = ref(false)
const hasFit = ref(false)
let observer: ResizeObserver | null = null
let frame = 0
let dpr = 1
const lastSize = { width: 0, height: 0 }

const MIN_SCALE = 0.1
const MAX_SCALE = 3
const TOOL_KEYS: Record<string, FloorplanTool> = {
  v: 'select',
  w: 'wall',
  d: 'door',
  n: 'window',
  f: 'furniture',
  c: 'comment',
  u: 'utility',
  s: 'smart',
  x: 'delete',
}

const TOOL_META: Record<
  FloorplanTool,
  { kicker: string; title: string; description: string; shortcut: string }
> = {
  select: {
    kicker: 'INSPECT',
    title: '选择与检查',
    description: '点击房间、墙体、门窗或家具，在右侧查看属性。滚轮缩放，空格拖动画布。',
    shortcut: 'V',
  },
  wall: {
    kicker: 'DRAW',
    title: '墙体与房间',
    description: '默认拖出矩形自动生成 4 面墙；按住 Shift 绘制单段墙。',
    shortcut: 'W',
  },
  door: {
    kicker: 'OPENING',
    title: '门 · 90 cm',
    description: '点击墙体附近，门会吸附至墙体中心线，并自动限制在端点有效区间。',
    shortcut: 'D',
  },
  window: {
    kicker: 'OPENING',
    title: '窗 · 120 cm',
    description: '点击外墙或内墙放置窗；窗台默认 90 cm，可在 3D 中查看开口。',
    shortcut: 'N',
  },
  furniture: {
    kicker: 'FURNISH',
    title: '家具与设施',
    description: '先选家具，点击房间放置；50 cm 吸附。按 R 旋转 90°，拖动可移动。',
    shortcut: 'F',
  },
  comment: {
    kicker: 'ANNOTATE',
    title: '现场留言',
    description: '在图纸任意位置留下备注；留言始终拥有最高命中优先级。',
    shortcut: 'C',
  },
  utility: {
    kicker: 'UTILITY',
    title: '水电燃气点位',
    description: '选给水/排水/电/燃气后点击房间落点；50 cm 吸附、墙内禁落，同类 6 m 内自动接正交管线。',
    shortcut: 'U',
  },
  smart: {
    kicker: 'SMART LOGIC',
    title: '智能逻辑',
    description: '选节点后点房间落位；从右端口拖到另一节点左端口连线，成环会当场拒绝。',
    shortcut: 'S',
  },
  delete: {
    kicker: 'REMOVE',
    title: '删除对象',
    description: '点击要删除的对象；墙体被删除时会级联清理挂在墙上的门窗。',
    shortcut: 'X',
  },
}

const currentMeta = computed(() => TOOL_META[tool.value])
const UTILITY_KINDS = Object.keys(UTILITY_POINT_META) as UtilityPointKind[]
const SMART_SUBTYPES = SMART_SUBTYPE_ORDER
const smartTemplates = SMART_TEMPLATES
const hasMotionNode = computed(() =>
  layout.value.smart.nodes.some((node) => node.subtype === 'motion'),
)
function selectSmartSubtype(subtype: SmartNodeSubtype): void {
  store.setActiveSmartSubtype(subtype)
}
function applySmartTemplate(id: (typeof SMART_TEMPLATES)[number]['id']): void {
  store.applySmartTemplate(id)
  scheduleRender()
}
function triggerMotion(): void {
  store.triggerSmartMotion()
  scheduleRender()
}
const smartPreview = computed(() => {
  const drag = smartDrag.value
  if (!drag || !drag.moved) return null
  const target = hitSmartAt(layout.value.smart, drag.current, view.value)
  if (target?.kind !== 'smart_node' || target.id === drag.fromNodeId) {
    return { fromNodeId: drag.fromNodeId, point: drag.current, kind: 'invalid' as const }
  }
  const issue = validateSmartConnection(layout.value.smart, drag.fromNodeId, target.id)
  return {
    fromNodeId: drag.fromNodeId,
    point: drag.current,
    kind: issue?.code === 'CYCLE' ? ('cycle' as const) : issue ? ('invalid' as const) : ('valid' as const),
  }
})
const smartDropTarget = computed(() => {
  if (!smartPreview.value || !smartDrag.value) return ''
  const target = hitSmartAt(layout.value.smart, smartDrag.value.current, view.value)
  if (target?.kind !== 'smart_node') return ''
  const node = layout.value.smart.nodes.find((item) => item.id === target.id)
  return node ? smartNodeLabel(node) : ''
})
watch(tool, () => {
  coachDismissed.value = false
})
const effectiveDrawKind = computed<'room' | 'wall'>(() =>
  wallMode.value === 'segment' || shiftDown.value ? 'wall' : 'room',
)

const draftSnap = computed(() => {
  if (!drawState.value || effectiveDrawKind.value !== 'room') return null
  return snapRoomRect(layout.value, drawState.value.start, drawState.value.current)
})

/** 放置家具时的实时朝向判断：靠墙、正面遮挡、电视/沙发成组等。 */
const placementAdvice = computed(() => {
  if (tool.value !== 'furniture' || !pointerInside.value || !cursorWorld.value) return null
  return evaluateFurniturePlacement(layout.value, {
    type: activeFurnitureType.value,
    point: cursorWorld.value,
    rotation: placementRotation.value,
  })
})
const placementBearing = computed(() => orientationLabel(placementRotation.value))

function adoptSuggestedRotation(): void {
  const suggestion = placementAdvice.value?.suggestedRotation
  if (suggestion === undefined) return
  placementRotation.value = suggestion
  scheduleRender()
}

const draft = computed<EditorDraft | null>(() => {
  if (drawState.value) {
    if (effectiveDrawKind.value === 'wall') {
      return {
        kind: 'wall',
        start: drawState.value.start,
        end: drawState.value.current,
      }
    }
    return {
      kind: 'room',
      start: draftSnap.value?.start ?? drawState.value.start,
      end: draftSnap.value?.end ?? drawState.value.current,
      snapped: Boolean(draftSnap.value?.snapped),
    }
  }
  if (hoverOpening.value) return hoverOpening.value
  if (tool.value === 'furniture' && pointerInside.value && cursorWorld.value) {
    return {
      kind: 'furniture',
      type: activeFurnitureType.value,
      point: cursorWorld.value,
      rotation: placementRotation.value,
      advice: placementAdvice.value
        ? { tone: placementAdvice.value.tone, pill: placementAdvice.value.pill }
        : undefined,
    }
  }
  if (tool.value === 'comment' && pointerInside.value && cursorWorld.value) {
    return { kind: 'comment', point: cursorWorld.value }
  }
  return null
})

const zoomLabel = computed(() => `${Math.round(view.value.scale * 100)}%`)
const coordinateLabel = computed(() => {
  if (!cursorWorld.value) return 'X —  /  Y —'
  return `X ${Math.round(cursorWorld.value.x)}  /  Y ${Math.round(cursorWorld.value.y)} cm`
})
const wallCandidateSelected = computed(
  () => wallCandidates.value.filter((candidate) => candidate.selected).length,
)
const cursorStyle = computed(() => {  if (underlayTool.value === 'move') return underlayDrag.value ? 'grabbing' : 'grab'
  if (underlayTool.value === 'calibrate') return 'crosshair'
  if (panState.value) return 'grabbing'
  if (spaceDown.value) return 'grab'
  if (pendingBlueprint.value) return 'copy'
  if (tool.value === 'select') return 'default'
  if (tool.value === 'delete') return 'crosshair'
  return 'crosshair'
})

function scheduleRender(): void {
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    render()
  })
}

function render(): void {
  const canvas = canvasRef.value
  if (!canvas) return
  const context = canvas.getContext('2d')
  if (!context) return
  drawFloorplan(context, {
    width: size.value.width,
    height: size.value.height,
    dpr,
    layout: layout.value,
    view: view.value,
    hover: hover.value,
    selected: selected.value,
    selection: selection.value,
    selectionCollision: selectionGestureCollision.value,
    selectionOrigin: selectionGestureOrigin.value,
    marquee: marquee.value ? { start: marquee.value.start, end: marquee.value.end } : null,
    blueprintGhost: blueprintGhost.value,
    draft: draft.value,
    roomBadges: roomOperations.value,
    underlay: underlay.value,
    onUnderlayReady: scheduleRender,
    underlayCalibration: underlayCalibrationPoints.value,
    wallCandidates: wallCandidates.value,
    smartValues: smartValues.value,
    smartCycleNodeIds: smartCycleNodeIds.value,
    smartPreview: smartPreview.value,
  })
}

function resize(): void {
  const wrapper = wrapperRef.value
  const canvas = canvasRef.value
  if (!wrapper || !canvas) return
  const width = Math.max(1, wrapper.clientWidth)
  const height = Math.max(1, wrapper.clientHeight)
  dpr = Math.min(window.devicePixelRatio || 1, 2)
  size.value = { width, height }
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  canvas.style.width = `${width}px`
  canvas.style.height = `${height}px`

  // 视口裁切/窄屏切换后旧 offset 会把户型推到画布外；尺寸剧变时重新适配。
  const previous = lastSize
  const crossedCompact =
    (previous.width > 760 && width <= 760) || (previous.width > 0 && previous.width <= 760 && width > 760)
  const dramaticResize =
    previous.width > 0 &&
    (Math.abs(width - previous.width) / previous.width > 0.3 ||
      Math.abs(height - previous.height) / previous.height > 0.3)
  if (!hasFit.value || crossedCompact || dramaticResize) {
    view.value = fitView(layout.value, width, height, 66)
    hasFit.value = true
  }
  lastSize.width = width
  lastSize.height = height
  scheduleRender()
}

function resetView(): void {
  view.value = fitView(layout.value, size.value.width, size.value.height, 66)
  hasFit.value = true
  scheduleRender()
}

function zoomTo(nextScale: number, anchor?: Point): void {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, nextScale))
  const focus = anchor ?? { x: size.value.width / 2, y: size.value.height / 2 }
  const world = screenToWorld(focus, view.value)
  view.value = {
    scale,
    offsetX: focus.x - world.x * scale,
    offsetY: focus.y - world.y * scale,
  }
  scheduleRender()
}

function zoomBy(factor: number): void {
  zoomTo(view.value.scale * factor)
}

function eventLocal(event: PointerEvent | WheelEvent): Point {
  const rect = canvasRef.value?.getBoundingClientRect()
  return { x: event.clientX - (rect?.left ?? 0), y: event.clientY - (rect?.top ?? 0) }
}

function worldFromPointer(event: PointerEvent | WheelEvent, snap = true): Point {
  const raw = screenToWorld(eventLocal(event), view.value)
  const bounded = clampPointToCanvas(raw, layout.value)
  return snap ? snapPoint(bounded, layout.value.canvas.snap) : bounded
}

function hitTolerance(): number {
  return Math.max(7, Math.min(48, 9 / view.value.scale))
}

function clearTransient(): void {
  const dirty = hover.value !== null || hoverOpening.value !== null
  hoverOpening.value = null
  store.hover = null
  if (dirty && !panState.value) scheduleRender()
}

function hoverKey(ref: ObjectRef | null, opening: Extract<EditorDraft, { kind: 'opening' }> | null): string {
  return `${ref?.kind ?? ''}:${ref?.id ?? ''}|${opening?.wallId ?? ''}:${opening?.offset ?? ''}`
}

/**
 * Hovering is the hottest path in the editor: a pointermove can fire dozens of
 * times per second. Only touch the store and repaint when the resolved target
 * actually changes, otherwise plain mouse movement burns a full plan redraw.
 */
function updateHover(point: Point, insideCanvas: boolean, local?: Point): void {
  pointerInside.value = insideCanvas
  if (!insideCanvas) {
    clearTransient()
    return
  }
  if (drawState.value || panState.value || smartDrag.value) return

  const before = hoverKey(hover.value, hoverOpening.value)
  let nextHover: ObjectRef | null = null
  let nextOpening: Extract<EditorDraft, { kind: 'opening' }> | null = null

  if (pendingBlueprint.value) {
    // Placement mode owns the cursor; hovering a room would otherwise paint
    // a confusing selection outline under the ghost.
  } else if (tool.value === 'smart' && local) {
    const smartHit = hitSmartAt(layout.value.smart, local, view.value)
    nextHover = smartHit ? { kind: smartHit.kind, id: smartHit.id } : null
  } else if (tool.value === 'select' || tool.value === 'delete') {
    const hit = hitTestFloorplan(layout.value, point, { tolerance: hitTolerance() })
    nextHover = hit ? { kind: hit.kind, id: hit.id } : null
  } else if (tool.value === 'door' || tool.value === 'window') {
    const threshold = Math.max(34, Math.min(110, 22 / view.value.scale))
    const nearest = findNearestWall(layout.value, point, threshold)
    if (nearest) {
      const width = tool.value === 'door' ? 90 : 120
      const offset = clampOpeningOffset(nearest.offset, wallLength(nearest.wall), width)
      nextHover = { kind: 'wall', id: nearest.wall.id }
      nextOpening = {
        kind: 'opening',
        type: tool.value,
        wallId: nearest.wall.id,
        offset,
        width,
      }
    }
  }

  hover.value = nextHover
  hoverOpening.value = nextOpening
  // The blueprint ghost follows the cursor, so placement mode always repaints.
  if (pendingBlueprint.value || hoverKey(nextHover, nextOpening) !== before) scheduleRender()
}

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0 && event.button !== 1) return
  coachDismissed.value = true
  wrapperRef.value?.focus({ preventScroll: true })
  const point = worldFromPointer(event)
  cursorWorld.value = point
  pointerInside.value = true

  if (event.button === 1 || (spaceDown.value && event.button === 0)) {
    event.preventDefault()
    panState.value = {
      startClient: { x: event.clientX, y: event.clientY },
      startOffset: { x: view.value.offsetX, y: view.value.offsetY },
    }
    canvasRef.value?.setPointerCapture(event.pointerId)
    return
  }

  if (underlay.value && underlayTool.value !== 'off') {
    event.preventDefault()
    clearTransient()
    if (underlayTool.value === 'calibrate') {
      store.addUnderlayCalibrationPoint(point)
      scheduleRender()
      return
    }
    underlayDrag.value = {
      start: point,
      origin: { x: underlay.value.x, y: underlay.value.y },
    }
    canvasRef.value?.setPointerCapture(event.pointerId)
    scheduleRender()
    return
  }

  if (wallCandidates.value.length && store.toggleWallCandidateNearPoint(point, hitTolerance() * 1.6)) {
    event.preventDefault()
    clearTransient()
    scheduleRender()
    return
  }

  clearTransient()

  if (tool.value === 'smart') {
    const local = eventLocal(event)
    const hit = hitSmartAt(layout.value.smart, local, view.value)
    if (hit?.kind === 'smart_node') {
      store.select({ kind: 'smart_node', id: hit.id })
      smartDrag.value = { fromNodeId: hit.id, start: local, current: local, moved: false }
      canvasRef.value?.setPointerCapture(event.pointerId)
      scheduleRender()
      return
    }
    if (hit?.kind === 'smart_edge') {
      store.select({ kind: 'smart_edge', id: hit.id })
      scheduleRender()
      return
    }
    store.placeSmartNodeAt(point)
    scheduleRender()
    return
  }

  if (tool.value === 'select') {
    if (pendingBlueprint.value) {
      store.placePendingBlueprint({
        x: point.x - pendingBlueprint.value.width / 2,
        y: point.y - pendingBlueprint.value.height / 2,
      })
      return
    }
    const hit = hitTestFloorplan(layout.value, point, { tolerance: hitTolerance() })
    if (event.shiftKey) {
      if (hit) {
        store.toggleSelection({ kind: hit.kind, id: hit.id })
        scheduleRender()
        return
      }
      marquee.value = { start: point, end: point, additive: true }
      canvasRef.value?.setPointerCapture(event.pointerId)
      return
    }
    if (!hit) {
      marquee.value = { start: point, end: point, additive: false }
      canvasRef.value?.setPointerCapture(event.pointerId)
      scheduleRender()
      return
    }

    const ref = { kind: hit.kind, id: hit.id }
    if (!store.isSelected(ref)) store.select(ref)
    // Single furniture keeps the precise wall-snapping drag; rooms and
    // multi-selections move as one group of walls, openings and furniture.
    if (hit.kind === 'furniture' && store.selectionCount === 1) {
      const furniture = layout.value.furniture.find((item) => item.id === hit.id)
      if (furniture) {
        store.beginFurnitureGesture(furniture.id)
        furnitureDrag.value = {
          id: furniture.id,
          offset: { x: furniture.x - point.x, y: furniture.y - point.y },
        }
        canvasRef.value?.setPointerCapture(event.pointerId)
      }
      return
    }
    if (hit.kind === 'room' || hit.kind === 'furniture') {
      store.beginSelectionGesture()
      selectionDrag.value = { start: point, moved: false }
      canvasRef.value?.setPointerCapture(event.pointerId)
    }
    return
  }

  if (tool.value === 'delete') {
    const smartHit = hitSmartAt(layout.value.smart, eventLocal(event), view.value)
    if (smartHit) {
      store.removeObject(smartHit.kind, smartHit.id)
      store.hover = null
      return
    }
    const hit = hitTestFloorplan(layout.value, point, { tolerance: hitTolerance() })
    if (!hit) {
      store.notify('当前点位没有可删除的对象', 'info')
      return
    }
    store.removeObject(hit.kind, hit.id)
    store.hover = null
    return
  }

  if (tool.value === 'comment') {
    store.createComment(point)
    return
  }

  if (tool.value === 'furniture') {
    const snapped = snapFurnitureAgainstWall(
      layout.value,
      activeFurnitureType.value,
      point,
      placementRotation.value,
    )
    store.createFurnitureAt(snapped, placementRotation.value)
    return
  }

  if (tool.value === 'utility') {
    store.createUtilityAt(point)
    return
  }

  if (tool.value === 'door' || tool.value === 'window') {
    const threshold = Math.max(34, Math.min(110, 22 / view.value.scale))
    store.createOpening(point, tool.value, threshold)
    return
  }

  drawState.value = { kind: effectiveDrawKind.value, start: point, current: point }
  shiftDown.value = event.shiftKey
  canvasRef.value?.setPointerCapture(event.pointerId)
  scheduleRender()
}

function onPointerMove(event: PointerEvent): void {
  const point = worldFromPointer(event)
  cursorWorld.value = point
  pointerInside.value = true
  shiftDown.value = event.shiftKey

  if (panState.value) {
    view.value = {
      ...view.value,
      offsetX: panState.value.startOffset.x + (event.clientX - panState.value.startClient.x),
      offsetY: panState.value.startOffset.y + (event.clientY - panState.value.startClient.y),
    }
    scheduleRender()
    return
  }

  if (smartDrag.value) {
    const local = eventLocal(event)
    const moved =
      smartDrag.value.moved ||
      Math.hypot(local.x - smartDrag.value.start.x, local.y - smartDrag.value.start.y) > 5
    smartDrag.value = { ...smartDrag.value, current: local, moved }
    const target = hitSmartAt(layout.value.smart, local, view.value)
    store.hover = target ? { kind: target.kind, id: target.id } : null
    scheduleRender()
    return
  }

  if (underlayDrag.value) {
    store.setUnderlayPosition(
      underlayDrag.value.origin.x + point.x - underlayDrag.value.start.x,
      underlayDrag.value.origin.y + point.y - underlayDrag.value.start.y,
    )
    scheduleRender()
    return
  }

  if (marquee.value) {
    marquee.value = { ...marquee.value, end: point }
    scheduleRender()
    return
  }

  if (selectionDrag.value) {
    const dx = snapPoint({ x: point.x - selectionDrag.value.start.x, y: 0 }, layout.value.canvas.snap).x
    const dy = snapPoint({ x: 0, y: point.y - selectionDrag.value.start.y }, layout.value.canvas.snap).y
    if (Math.abs(dx) >= 2 || Math.abs(dy) >= 2) {
      store.previewSelectionMove(dx, dy)
      selectionDrag.value.moved = true
    }
    scheduleRender()
    return
  }

  if (furnitureDrag.value) {
    const target = snapPoint(
      {
        x: point.x + furnitureDrag.value.offset.x,
        y: point.y + furnitureDrag.value.offset.y,
      },
      layout.value.canvas.snap,
    )
    store.previewFurniturePosition(furnitureDrag.value.id, target.x, target.y)
    scheduleRender()
    return
  }

  if (drawState.value) {
    drawState.value = { ...drawState.value, current: point }
    scheduleRender()
    return
  }

  updateHover(point, true, eventLocal(event))
}

function onPointerUp(event: PointerEvent): void {
  if (smartDrag.value) {
    const drag = smartDrag.value
    smartDrag.value = null
    const target = hitSmartAt(layout.value.smart, eventLocal(event), view.value)
    if (drag.moved && target?.kind === 'smart_node' && target.id !== drag.fromNodeId) {
      store.connectSmartNodes(drag.fromNodeId, target.id)
    } else {
      store.select({ kind: 'smart_node', id: drag.fromNodeId })
    }
    canvasRef.value?.releasePointerCapture(event.pointerId)
    scheduleRender()
    return
  }

  if (underlayDrag.value) {
    underlayDrag.value = null
    canvasRef.value?.releasePointerCapture(event.pointerId)
    scheduleRender()
    return
  }

  if (marquee.value) {
    const state = marquee.value
    marquee.value = null
    const distance = Math.hypot(state.end.x - state.start.x, state.end.y - state.start.y)
    if (distance < 8) {
      if (!state.additive) store.select(null)
    } else {
      const minX = Math.min(state.start.x, state.end.x)
      const maxX = Math.max(state.start.x, state.end.x)
      const minY = Math.min(state.start.y, state.end.y)
      const maxY = Math.max(state.start.y, state.end.y)
      const refs: ObjectRef[] = []
      for (const room of layout.value.rooms) {
        const cx = room.x + room.width / 2
        const cy = room.y + room.height / 2
        if (cx >= minX && cx <= maxX && cy >= minY && cy <= maxY) refs.push({ kind: 'room', id: room.id })
      }
      for (const item of layout.value.furniture) {
        if (item.x >= minX && item.x <= maxX && item.y >= minY && item.y <= maxY) {
          refs.push({ kind: 'furniture', id: item.id })
        }
      }
      store.setSelection(state.additive ? [...selection.value, ...refs] : refs, refs[0] ?? null)
    }
    canvasRef.value?.releasePointerCapture(event.pointerId)
    scheduleRender()
    return
  }

  if (selectionDrag.value) {
    const moved = selectionDrag.value.moved
    selectionDrag.value = null
    if (moved) store.endSelectionGesture(true, `移动 ${store.selectionCount} 个对象`)
    else store.cancelSelectionGesture()
    canvasRef.value?.releasePointerCapture(event.pointerId)
    scheduleRender()
    return
  }

  if (furnitureDrag.value) {
    furnitureDrag.value = null
    store.endFurnitureGesture()
    canvasRef.value?.releasePointerCapture(event.pointerId)
    scheduleRender()
    return
  }

  if (panState.value) {
    panState.value = null
    canvasRef.value?.releasePointerCapture(event.pointerId)
    scheduleRender()
    return
  }

  if (!drawState.value) return
  const state = drawState.value
  const end = worldFromPointer(event)
  const distance = Math.hypot(end.x - state.start.x, end.y - state.start.y)
  drawState.value = null
  hoverOpening.value = null
  canvasRef.value?.releasePointerCapture(event.pointerId)
  const forceWall = wallMode.value === 'segment' || event.shiftKey
  if (distance < 10) {
    scheduleRender()
    return
  }
  if (forceWall) {
    store.createWall(state.start, end)
  } else {
    store.createRoom(state.start, end)
  }
  scheduleRender()
}

function onPointerLeave(): void {
  pointerInside.value = false
  cursorWorld.value = null
  if (!panState.value && !drawState.value) clearTransient()
}

function onPointerCancel(event: PointerEvent): void {
  underlayDrag.value = null
  smartDrag.value = null
  drawState.value = null
  furnitureDrag.value = null
  marquee.value = null
  selectionDrag.value = null
  store.cancelSelectionGesture()
  store.endFurnitureGesture()
  panState.value = null
  hoverOpening.value = null
  try {
    canvasRef.value?.releasePointerCapture(event.pointerId)
  } catch {
    // Pointer capture may already have been released by the browser.
  }
  scheduleRender()
}

function onWheel(event: WheelEvent): void {
  event.preventDefault()
  const delta = event.deltaMode === 1 ? event.deltaY * 18 : event.deltaY
  const factor = Math.exp(-delta * 0.0014)
  if (underlay.value && underlayTool.value !== 'off') {
    store.zoomUnderlayAt(factor, worldFromPointer(event))
    scheduleRender()
    return
  }
  zoomTo(view.value.scale * factor, eventLocal(event))
}

function onKeyDown(event: KeyboardEvent): void {
  const target = event.target as HTMLElement | null
  const tag = target?.tagName ?? ''
  // 只让文本输入吞掉快捷键。按钮点完焦点会留在 BUTTON 上，
  // 若把 BUTTON 也算 interactive，Ctrl+Z 会莫名失效（评测 P1）。
  const interactive =
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) ||
    target?.isContentEditable ||
    target?.closest('[contenteditable="true"]')
  if (interactive) return

  const modifier = event.ctrlKey || event.metaKey
  const key = event.key.toLowerCase()
  if (modifier && key === 'z') {
    event.preventDefault()
    if (event.shiftKey) store.redo()
    else store.undo()
    return
  }
  if (modifier && key === 'y') {
    event.preventDefault()
    store.redo()
    return
  }
  if (modifier && key === 'd') {
    event.preventDefault()
    store.duplicateSelectedRoom()
    return
  }
  if (key === 'shift') {
    shiftDown.value = true
    scheduleRender()
    return
  }
  if (key === ' ' || event.code === 'Space') {
    if (document.activeElement === wrapperRef.value || document.activeElement === document.body) {
      event.preventDefault()
      spaceDown.value = true
    }
    return
  }
  if (key === 'escape') {
    drawState.value = null
    smartDrag.value = null
    hoverOpening.value = null
    marquee.value = null
    selectionDrag.value = null
    store.cancelBlueprintPlacement()
    blueprintOpen.value = false
    store.cancelSelectionGesture()
    store.setTool('select')
    return
  }
  if (key === 'delete' || key === 'backspace') {
    if (store.selectionCount) {
      event.preventDefault()
      store.deleteSelection()
    }
    return
  }
  if (key === 'r') {
    event.preventDefault()
    if (tool.value === 'furniture') {
      placementRotation.value = (placementRotation.value + 90) % 360
      scheduleRender()
    } else if (store.selectionCount > 1 || store.selected?.kind === 'room') {
      store.rotateSelected()
    } else if (store.selected?.kind === 'furniture') {
      store.rotateSelectedFurnitureBy(90)
    }
    return
  }
  const nextTool = TOOL_KEYS[key]
  if (nextTool && !modifier) {
    event.preventDefault()
    store.setTool(nextTool)
  }
}

function onKeyUp(event: KeyboardEvent): void {
  if (event.key === 'Shift') {
    shiftDown.value = false
    scheduleRender()
  }
  if (event.code === 'Space') spaceDown.value = false
}

function onWindowBlur(): void {
  spaceDown.value = false
  shiftDown.value = false
  drawState.value = null
  smartDrag.value = null
  panState.value = null
  marquee.value = null
  selectionDrag.value = null
  store.cancelSelectionGesture()
}

watch(
  [layout, selected, selection, selectionGestureOrigin, hover, tool, wallMode, activeFurnitureType],
  () => {
    if (tool.value !== 'select' && tool.value !== 'delete') {
      store.hover = null
    }
    scheduleRender()
  },
  { deep: true },
)

watch(tool, () => {
  hoverOpening.value = null
  drawState.value = null
  furnitureDrag.value = null
  scheduleRender()
})

// A preset pushes the sheet far below the current flat; re-fit so the block is
// on screen instead of hanging off the bottom edge.
watch(fitRevision, () => {
  if (size.value.width > 1) resetView()
})

watch(roomOperations, () => scheduleRender(), { deep: true })
watch(smartValues, () => scheduleRender(), { deep: true })
watch(smartCycleNodeIds, () => scheduleRender(), { deep: true })
watch(underlay, () => scheduleRender(), { deep: true })
watch(wallCandidates, () => scheduleRender(), { deep: true })

onMounted(async () => {
  await nextTick()
  resize()
  observer = new ResizeObserver(resize)
  if (wrapperRef.value) observer.observe(wrapperRef.value)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onWindowBlur)
  compactQuery = window.matchMedia('(max-width: 760px)')
  syncCompact(compactQuery)
  compactQuery.addEventListener('change', syncCompact)
  if (import.meta.env.DEV) {
    // Dev-only probe: lets playtests convert plan centimetres to canvas pixels
    // instead of guessing the fit scale.
    ;(window as unknown as Record<string, unknown>).__floorplanView = () => ({
      ...view.value,
      size: { ...size.value },
      snap: layout.value.canvas.snap,
    })
    ;(window as unknown as Record<string, unknown>).__floorplanRooms = () =>
      layout.value.rooms.map((room) => ({
        id: room.id,
        name: room.name,
        x: room.x,
        y: room.y,
        width: room.width,
        height: room.height,
        area: (room.width * room.height) / 10000,
        functionType: room.functionType ?? 'other',
        wallIds: [...room.wallIds],
      }))
    ;(window as unknown as Record<string, unknown>).__floorplanUtility = () => ({
      points: layout.value.utility.points.map((point) => ({ ...point })),
      routes: layout.value.utility.routes.map((route) => ({
        ...route,
        path: route.path.map((pathPoint) => ({ ...pathPoint })),
      })),
    })
    ;(window as unknown as Record<string, unknown>).__floorplanSmart = () => ({
      nodes: layout.value.smart.nodes.map((node) => ({ ...node, config: { ...node.config } })),
      edges: layout.value.smart.edges.map((edge) => ({ ...edge })),
      values: { ...smartValues.value },
    })
    ;(window as unknown as Record<string, unknown>).__floorplanWalls = () =>
      layout.value.walls.map((wall) => ({
        id: wall.id,
        start: { ...wall.start },
        end: { ...wall.end },
        roomId: wall.roomId,
      }))
    ;(window as unknown as Record<string, unknown>).__floorplanDoors = () =>
      layout.value.doors.map((door) => ({ id: door.id, wallId: door.wallId, offset: door.offset }))
    ;(window as unknown as Record<string, unknown>).__floorplanFurniture = () =>
      layout.value.furniture.map((item) => ({
        id: item.id,
        type: item.type,
        roomId: item.roomId,
        x: item.x,
        y: item.y,
      }))
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  if (frame) cancelAnimationFrame(frame)
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('blur', onWindowBlur)
  compactQuery?.removeEventListener('change', syncCompact)
})
</script>

<template>
  <div
    ref="wrapperRef"
    class="floorplan-canvas"
    tabindex="0"
    :style="{ cursor: cursorStyle }"
    @contextmenu.prevent
  >
    <canvas
      ref="canvasRef"
      class="floorplan-canvas__surface"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointerleave="onPointerLeave"
      @pointercancel="onPointerCancel"
      @wheel.prevent="onWheel"
    ></canvas>

    <div class="canvas-hud canvas-hud--top">
      <div v-if="!coachDismissed && selectionCount === 0" class="coach">
        <div class="coach__kicker">
          <span>{{ currentMeta.kicker }}</span>
          <kbd>{{ currentMeta.shortcut }}</kbd>
        </div>
        <strong>{{ currentMeta.title }}</strong>
        <p>{{ currentMeta.description }}</p>
      </div>

      <div v-if="tool === 'wall'" class="wall-mode-switch" @pointerdown.stop>
        <button
          type="button"
          :class="{ 'is-active': wallMode === 'room' }"
          @click="store.setWallMode('room')"
        >
          房间
        </button>
        <button
          type="button"
          :class="{ 'is-active': wallMode === 'segment' }"
          @click="store.setWallMode('segment')"
        >
          单段墙
        </button>
        <span>SHIFT</span>
      </div>
    </div>

    <div v-if="wallCandidates.length" class="wall-candidate-bar" @pointerdown.stop>
      <span class="wall-candidate-bar__meta">
        <b class="mono">{{ wallCandidateSelected }}/{{ wallCandidates.length }}</b>
        段已选
      </span>
      <button type="button" @click="store.setAllWallCandidates(true)">全选</button>
      <button type="button" @click="store.setAllWallCandidates(false)">清空</button>
      <button
        type="button"
        class="is-primary"
        :disabled="wallCandidateSelected === 0 || wallDetectionBusy"
        @click="store.confirmWallCandidates()"
      >
        生成墙体
      </button>
      <button type="button" class="is-ghost" @click="store.clearWallCandidates()">取消</button>
      <div class="wall-candidate-bar__list">
        <button
          v-for="(candidate, index) in wallCandidates"
          :key="candidate.id"
          type="button"
          class="wall-candidate-chip"
          :class="{ 'is-selected': candidate.selected }"
          :aria-pressed="candidate.selected"
          :title="`候选 ${index + 1}：${(candidate.length / 100).toFixed(1)} m`"
          @click="store.toggleWallCandidate(candidate.id)"
        >
          {{ index + 1 }} · {{ (candidate.length / 100).toFixed(1) }}m
        </button>
      </div>
    </div>

    <div class="blueprint-dock" @pointerdown.stop>      <button type="button" class="blueprint-dock__toggle" :class="{ 'is-active': blueprintOpen }" @click="blueprintOpen = !blueprintOpen">
        <AppIcon name="copy" :size="13" />
        <span>蓝图库</span>
        <b class="mono">{{ blueprints.length }}</b>
      </button>
      <button
        v-if="pendingBlueprint"
        type="button"
        class="blueprint-dock__cancel"
        @click="store.cancelBlueprintPlacement()"
      >
        取消放置「{{ pendingBlueprint.name }}」
      </button>
      <Teleport to="body" :disabled="!compact">
        <div v-if="blueprintOpen" class="blueprint-dock__panel" :class="{ 'is-sheet': compact }">
          <div class="preset-block">
            <div class="preset-block__head">
              <span>常见户型模板</span>
              <small class="mono">{{ presets.length }} 套</small>
            </div>
            <div class="preset-modes" role="group" aria-label="放入方式">
              <button
                type="button"
                :class="{ 'is-active': presetMode === 'append' }"
                @click="presetMode = 'append'"
              >
                追加放置
              </button>
              <button
                type="button"
                class="preset-modes__replace"
                :class="{ 'is-active': presetMode === 'replace' }"
                @click="presetMode = 'replace'"
              >
                替换整图
              </button>
            </div>
            <p v-if="presetMode === 'replace'" class="preset-mode-hint">
              会清空现有房间后放入这套模板，Ctrl+Z 可撤销。
            </p>
            <button
              v-for="presetItem in presets"
              :key="presetItem.id"
              type="button"
              class="preset-card"
              :title="`${presetItem.subtitle} · 点一下放入图纸`"
              @click="placePreset(presetItem.id)"
            >
              <span class="preset-card__thumb" aria-hidden="true">
                <i
                  v-for="roomSpec in presetItem.rooms"
                  :key="roomSpec.key"
                  :style="presetRoomStyle(presetItem, roomSpec)"
                />
              </span>
              <span class="preset-card__text">
                <strong>{{ presetItem.name }}</strong>
                <small>{{ presetNetArea(presetItem) }}㎡ · {{ presetItem.rooms.length }} 间 · {{ presetItem.tags.join(' / ') }}</small>
              </span>
            </button>
          </div>
          <p class="preset-divider">我的蓝图（单间）</p>
          <p v-if="!blueprints.length">选中一间房，点“存蓝图”即可反复放置。</p>
          <div v-for="item in blueprints" :key="item.id" class="blueprint-card">
            <button type="button" class="blueprint-card__place" @click="store.beginBlueprintPlacement(item.id)">
              <strong>{{ item.name }}</strong>
              <span class="mono">{{ item.width }}×{{ item.height }} · {{ item.furniture.length }} 家具</span>
            </button>
            <button type="button" class="blueprint-card__delete" title="移出蓝图库" @click="store.deleteBlueprint(item.id)">
              <AppIcon name="trash" :size="11" />
            </button>
          </div>
        </div>
      </Teleport>
    </div>

    <div v-if="tool === 'select' && selectionCount > 0" class="selection-bar" @pointerdown.stop>
      <span class="selection-bar__count mono">{{ selectionCount }} SELECTED</span>
      <button type="button" title="复制选中对象 (Ctrl+D)" @click="store.duplicateSelection()">
        <AppIcon name="copy" :size="13" />
        <span>复制</span>
      </button>
      <button
        v-if="selectionCount === 1 && selected?.kind === 'room'"
        type="button"
        title="把整间房存入本地蓝图库"
        @click="store.saveSelectedBlueprint()"
      >
        <AppIcon name="save" :size="13" />
        <span>存蓝图</span>
      </button>
      <button type="button" title="整体旋转 90° (R)" @click="store.rotateSelected()">
        <AppIcon name="refresh" :size="13" />
        <span>旋转</span>
      </button>
      <button type="button" class="is-danger" title="删除选中对象 (Delete)" @click="store.deleteSelection()">
        <AppIcon name="trash" :size="13" />
        <span>删除</span>
      </button>
      <span v-if="selectionGestureCollision" class="selection-bar__collision">位置碰撞 · 松开撤回</span>
    </div>

    <div class="zoom-panel" @pointerdown.stop>
      <button type="button" title="放大" aria-label="放大" @click="zoomBy(1.22)">
        <AppIcon name="plus" :size="14" />
      </button>
      <span class="mono">{{ zoomLabel }}</span>
      <button type="button" title="缩小" aria-label="缩小" @click="zoomBy(1 / 1.22)">
        <AppIcon name="minus" :size="14" />
      </button>
      <i></i>
      <button type="button" title="适应图纸" aria-label="适应图纸" @click="resetView">
        <AppIcon name="fit" :size="14" />
      </button>
    </div>

    <div v-if="tool === 'furniture'" class="furniture-palette" @pointerdown.stop>
      <div class="furniture-palette__head">
        <span>FURNITURE / 家具库</span>
        <div class="furniture-palette__actions">
          <button
            type="button"
            class="furniture-palette__auto"
            title="给每间空房自动配一套基础家具（背面贴墙、正面朝屋内）"
            @click="oneTapFurnish()"
          >
            一键布置
          </button>
          <button
            type="button"
            class="furniture-palette__rotate"
            title="旋转待放置家具 90°（快捷键 R）"
            @click="placementRotation = (placementRotation + 90) % 360"
          >
            <AppIcon name="refresh" :size="12" />
            <span class="mono">{{ placementRotation }}°</span>
          </button>
        </div>
      </div>
      <div v-if="placementAdvice" class="placement-hint" :class="`is-${placementAdvice.tone}`">
        <span class="placement-hint__bearing mono">{{ placementBearing }}</span>
        <span class="placement-hint__text">{{ placementAdvice.pill }}</span>
        <button
          v-if="placementAdvice.suggestedRotation !== undefined"
          type="button"
          class="placement-hint__fix"
          @click="adoptSuggestedRotation()"
        >
          转 {{ placementAdvice.suggestedRotation }}°
        </button>
      </div>
      <p v-if="placementAdvice" class="placement-hint__detail">{{ placementAdvice.detail }}</p>
      <div class="furniture-palette__scroll">
        <button
          v-for="spec in FURNITURE_CATALOG"
          :key="spec.type"
          type="button"
          class="furniture-chip"
          :class="{ 'is-active': activeFurnitureType === spec.type }"
          :title="`${spec.label} · ${spec.width}×${spec.depth} cm`"
          @click="store.setActiveFurnitureType(spec.type)"
        >
          <AppIcon :name="spec.icon" :size="16" />
          <span>{{ spec.shortLabel }}</span>
        </button>
      </div>
    </div>

    <div v-if="tool === 'utility'" class="furniture-palette utility-palette" @pointerdown.stop>
      <div class="furniture-palette__head">
        <span>UTILITY / 管线点位</span>
        <span class="utility-palette__hint mono">SNAP 50 CM</span>
      </div>
      <div class="utility-palette__kinds">
        <button
          v-for="kind in UTILITY_KINDS"
          :key="kind"
          type="button"
          class="furniture-chip utility-chip"
          :class="{ 'is-active': activeUtilityKind === kind }"
          :title="`${UTILITY_POINT_META[kind].label}点位 · 同类点位 6m 内自动接线`"
          @click="store.setActiveUtilityKind(kind)"
        >
          <AppIcon :name="UTILITY_POINT_META[kind].icon" :size="16" />
          <span>{{ UTILITY_POINT_META[kind].label }}</span>
        </button>
      </div>
      <p class="utility-palette__note">点到房间内落位；墙内会被拒绝。选中管线后可改 OK / 泄漏 / 断管。</p>
    </div>

    <div v-if="tool === 'smart'" class="furniture-palette smart-palette" @pointerdown.stop>
      <div class="furniture-palette__head">
        <span>SMART / 智能逻辑</span>
        <div class="furniture-palette__actions">
          <button
            v-if="hasMotionNode"
            type="button"
            class="furniture-palette__auto"
            title="模拟一次人体感应，持续 8 秒"
            @click="triggerMotion()"
          >
            触发人体
          </button>
          <span class="utility-palette__hint mono">ORTHO 2PX</span>
        </div>
      </div>
      <div class="smart-palette__templates">
        <button
          v-for="template in smartTemplates"
          :key="template.id"
          type="button"
          class="smart-template"
          :title="`${template.summary} · ${template.flow}`"
          @click="applySmartTemplate(template.id)"
        >
          <strong>{{ template.name }}</strong>
          <small>{{ template.flow }}</small>
        </button>
      </div>
      <div class="smart-palette__nodes">
        <button
          v-for="subtype in SMART_SUBTYPES"
          :key="subtype"
          type="button"
          class="furniture-chip smart-chip"
          :class="[`is-${SMART_NODE_META[subtype].type}`, { 'is-active': activeSmartSubtype === subtype }]"
          :title="`${SMART_NODE_META[subtype].label} · ${SMART_NODE_META[subtype].description}`"
          @click="selectSmartSubtype(subtype)"
        >
          <AppIcon :name="SMART_NODE_META[subtype].icon" :size="14" />
          <span>{{ SMART_NODE_META[subtype].short }}</span>
        </button>
      </div>
      <p class="utility-palette__note">
        选节点后点房间落位；从节点右侧输出圆点拖到另一个节点左侧输入圆点即可连线。成环会在松手前用红色虚线提示并拒绝。
      </p>
      <p v-if="smartDrag?.moved" class="smart-palette__drop" :class="{ 'is-valid': Boolean(smartDropTarget) }">
        {{ smartDropTarget ? `松手接到「${smartDropTarget}」` : '拖到另一个节点的输入端口' }}
      </p>
    </div>

    <div class="coordinate-hud">
      <span class="coordinate-hud__cross" aria-hidden="true"></span>
      <span class="mono">{{ coordinateLabel }}</span>
      <span class="coordinate-hud__divider"></span>
      <span class="mono">SNAP {{ layout.canvas.snap }} CM</span>
    </div>

    <div class="north-mark" aria-hidden="true">
      <span>N</span>
      <i></i>
    </div>

    <div v-if="loading" class="canvas-loading">
      <span class="canvas-loading__spinner"></span>
      <span>正在读取云端户型…</span>
    </div>
  </div>
</template>

<style scoped>
.floorplan-canvas {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: #f6f3ea;
  outline: none;
}

.floorplan-canvas__surface {
  position: absolute;
  inset: 0;
  display: block;
  touch-action: none;
}

.canvas-hud {
  position: absolute;
  z-index: 3;
  pointer-events: none;
}

.canvas-hud--top {
  top: 18px;
  left: 18px;
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.coach {
  width: 244px;
  padding: 12px 13px 13px;
  border: 1px solid rgba(45, 58, 50, 0.1);
  border-radius: 11px;
  background: rgba(255, 253, 246, 0.91);
  box-shadow: 0 10px 26px rgba(37, 46, 39, 0.07);
  backdrop-filter: blur(10px);
}

.coach__kicker {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 7.5px;
  font-weight: 600;
  letter-spacing: 0.12em;
}

.coach__kicker kbd {
  display: flex;
  width: 18px;
  height: 18px;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--line);
  border-radius: 4px;
  background: var(--panel-muted);
  color: var(--ink-40);
  font-family: var(--font-mono);
  font-size: 7.5px;
  letter-spacing: 0;
}

.coach strong {
  display: block;
  margin-top: 7px;
  color: var(--ink);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.coach p {
  margin: 5px 0 0;
  color: var(--ink-50);
  font-size: 9.5px;
  line-height: 1.6;
}

.wall-mode-switch {
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 4px;
  border: 1px solid rgba(45, 58, 50, 0.1);
  border-radius: 10px;
  background: rgba(255, 253, 246, 0.91);
  box-shadow: 0 10px 26px rgba(37, 46, 39, 0.07);
  pointer-events: auto;
  backdrop-filter: blur(10px);
}

.wall-mode-switch button {
  min-height: 26px;
  padding: 0 9px;
  border-radius: 7px;
  color: var(--ink-55);
  font-size: 9px;
  font-weight: 500;
}

.wall-mode-switch button:hover {
  color: var(--ink);
}

.wall-mode-switch button.is-active {
  background: var(--ink);
  color: #fff9ef;
}

.wall-mode-switch span {
  padding: 0 5px;
  color: var(--ink-35);
  font-family: var(--font-mono);
  font-size: 6.5px;
  letter-spacing: 0.08em;
}

.wall-candidate-bar {
  position: absolute;
  z-index: 8;
  top: 18px;
  left: 50%;
  display: flex;
  max-width: calc(100% - 24px);
  max-height: 112px;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 6px;
  overflow-y: auto;
  transform: translateX(-50%);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface-raised);
  box-shadow: var(--shadow-soft);
}

.wall-candidate-bar__meta {
  padding: 0 6px;
  color: var(--ink-55);
  font-size: 10px;
  white-space: nowrap;
}

.wall-candidate-bar__meta b {
  color: var(--accent-deep);
  font-size: 11px;
}

.wall-candidate-bar__list {
  display: flex;
  max-width: 100%;
  flex-wrap: wrap;
  gap: 4px;
}

.wall-candidate-bar button.wall-candidate-chip {
  min-height: 24px;
  padding: 0 7px;
  border-color: var(--line);
  background: var(--surface-raised);
  color: var(--text-muted);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 500;
}

.wall-candidate-bar button.wall-candidate-chip.is-selected {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent-deep);
}

.wall-candidate-bar button {
  min-height: 28px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--panel);
  color: var(--ink-65);
  font-size: 10px;
  font-weight: 600;
  transition: background-color 140ms cubic-bezier(.2,.8,.2,1), color 140ms cubic-bezier(.2,.8,.2,1);
}

.wall-candidate-bar button:hover {
  background: var(--surface-sunken);
  color: var(--ink);
}

.wall-candidate-bar button.is-primary {
  border-color: var(--accent);
  background: var(--accent);
  color: var(--panel);
}

.wall-candidate-bar button.is-primary:disabled {
  border-color: var(--line);
  background: var(--surface-sunken);
  color: var(--text-faint);
}

.wall-candidate-bar button.is-ghost {
  border-color: transparent;
  background: transparent;
  color: var(--text-muted);
}

.blueprint-dock {
  position: absolute;
  z-index: 5;
  bottom: 22px;
  left: 18px;
  display: flex;
  align-items: flex-start;
  gap: 6px;
}

.blueprint-dock__toggle {
  display: inline-flex;
  height: 30px;
  align-items: center;
  gap: 5px;
  padding: 0 10px;
  border: 1px solid rgba(45, 58, 50, 0.12);
  border-radius: 999px;
  background: rgba(255, 253, 246, 0.93);
  box-shadow: 0 10px 24px rgba(37, 46, 39, 0.08);
  color: var(--ink-55);
  font-size: 9px;
  backdrop-filter: blur(10px);
}

.blueprint-dock__toggle.is-active,
.blueprint-dock__toggle:hover {
  border-color: rgba(231, 97, 63, 0.32);
  color: var(--accent);
}

.blueprint-dock__toggle b {
  padding: 1px 5px;
  border-radius: 999px;
  background: rgba(231, 97, 63, 0.11);
  color: var(--accent);
  font-size: 7px;
}

.blueprint-dock__cancel {
  height: 30px;
  padding: 0 10px;
  border-radius: 999px;
  background: rgba(231, 97, 63, 0.12);
  color: var(--accent);
  font-size: 8px;
}

.blueprint-dock__panel {
  position: absolute;
  bottom: 38px;
  left: 0;
  width: 300px;
  max-height: 430px;
  overflow: auto;
  padding: 8px;
  border: 1px solid rgba(45, 58, 50, 0.12);
  border-radius: 12px;
  background: rgba(255, 253, 246, 0.97);
  box-shadow: 0 18px 42px rgba(37, 46, 39, 0.16);
  backdrop-filter: blur(12px);
}

.preset-block {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.preset-block__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 6px 4px;
  color: var(--ink-45);
  font-size: 8px;
  letter-spacing: 0.08em;
}

.preset-modes {
  display: flex;
  gap: 4px;
  margin: 0 6px 4px;
}

.preset-modes button {
  flex: 1;
  height: 22px;
  border: 1px solid rgba(45, 58, 50, 0.1);
  border-radius: 7px;
  background: rgba(255, 253, 246, 0.9);
  color: var(--ink-55);
  font-size: 8px;
}

.preset-modes button.is-active {
  border-color: rgba(231, 97, 63, 0.38);
  background: rgba(231, 97, 63, 0.1);
  color: var(--accent);
}

.preset-modes__replace.is-active {
  border-color: rgba(198, 90, 52, 0.45) !important;
  background: rgba(198, 90, 52, 0.14) !important;
}

.preset-mode-hint {
  margin: 0 6px 4px !important;
  color: var(--accent);
  font-size: 7.5px;
  line-height: 1.5;
}

.preset-card {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 5px 6px;
  border-radius: 10px;
  text-align: left;
  transition: background 0.15s ease;
}

.preset-card:hover {
  background: var(--panel-muted);
}

.preset-card__thumb {
  position: relative;
  display: block;
  flex: 0 0 64px;
  height: 44px;
  overflow: hidden;
  border: 1px solid rgba(45, 58, 50, 0.12);
  border-radius: 6px;
  background: #fffdf6;
}

.preset-card__thumb i {
  position: absolute;
  display: block;
  box-sizing: border-box;
  border: 1px solid rgba(255, 255, 255, 0.9);
}

.preset-card__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.preset-card__text strong {
  color: var(--ink);
  font-size: 9.5px;
  font-weight: 600;
}

.preset-card__text small {
  color: var(--ink-45);
  font-size: 7.5px;
  line-height: 1.5;
}

.preset-divider {
  margin: 8px 6px 4px !important;
  padding-top: 6px;
  border-top: 1px solid rgba(45, 58, 50, 0.08);
  font-size: 8px !important;
}

.blueprint-dock__panel > p {
  margin: 4px 6px 8px;
  color: var(--ink-45);
  font-size: 8px;
  line-height: 1.6;
}

.blueprint-card {
  display: flex;
  align-items: center;
  gap: 4px;
  border-radius: 9px;
}

.blueprint-card:hover {
  background: var(--panel-muted);
}

.blueprint-card__place {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 7px 8px;
  text-align: left;
}

.blueprint-card__place strong {
  color: var(--ink);
  font-size: 9px;
  font-weight: 600;
}

.blueprint-card__place span {
  color: var(--ink-45);
  font-size: 7px;
}

.blueprint-card__delete {
  display: flex;
  width: 24px;
  height: 24px;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  color: var(--ink-35);
}

.blueprint-card__delete:hover {
  background: rgba(164, 58, 38, 0.1);
  color: #a43a26;
}

.selection-bar {
  position: absolute;
  z-index: 5;
  right: 66px;
  bottom: 22px;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 5px 6px 5px 10px;
  border: 1px solid rgba(231, 97, 63, 0.26);
  border-radius: 999px;
  background: rgba(255, 250, 241, 0.94);
  box-shadow: 0 12px 30px rgba(37, 46, 39, 0.14);
  backdrop-filter: blur(12px);
}

.selection-bar__count {
  margin-right: 3px;
  color: var(--accent);
  font-size: 7px;
  letter-spacing: 0.08em;
  white-space: nowrap;
}

.selection-bar button {
  display: inline-flex;
  height: 27px;
  align-items: center;
  gap: 4px;
  padding: 0 8px;
  border-radius: 999px;
  color: var(--ink-70);
  font-size: 9px;
}

.selection-bar button:hover {
  background: rgba(231, 97, 63, 0.1);
  color: var(--accent);
}

.selection-bar button.is-danger:hover {
  background: rgba(164, 58, 38, 0.12);
  color: #a43a26;
}

.selection-bar__collision {
  padding: 0 8px;
  color: #a43a26;
  font-size: 8px;
  white-space: nowrap;
}

.zoom-panel {
  position: absolute;
  z-index: 4;
  top: 18px;
  right: 18px;
  display: flex;
  width: 37px;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 4px;
  border: 1px solid rgba(45, 58, 50, 0.11);
  border-radius: 11px;
  background: rgba(255, 253, 246, 0.92);
  box-shadow: 0 10px 24px rgba(37, 46, 39, 0.07);
  backdrop-filter: blur(10px);
}

.zoom-panel button {
  display: flex;
  width: 28px;
  height: 28px;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  color: var(--ink-55);
}

.zoom-panel button:hover {
  background: var(--panel-muted);
  color: var(--ink);
}

.zoom-panel span {
  color: var(--ink-55);
  font-size: 7px;
  line-height: 1;
}

.zoom-panel i {
  width: 17px;
  height: 1px;
  margin: 3px 0;
  background: var(--line-soft);
}

.coordinate-hud {
  position: absolute;
  z-index: 3;
  bottom: 18px;
  left: 18px;
  display: flex;
  height: 29px;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  border: 1px solid rgba(45, 58, 50, 0.1);
  border-radius: 8px;
  background: rgba(255, 253, 246, 0.91);
  box-shadow: 0 8px 22px rgba(37, 46, 39, 0.06);
  color: var(--ink-55);
  font-size: 7.5px;
  pointer-events: none;
  backdrop-filter: blur(10px);
}

.furniture-palette {
  position: absolute;
  z-index: 4;
  bottom: 58px;
  left: 50%;
  display: flex;
  width: min(760px, calc(100% - 36px));
  flex-direction: column;
  gap: 7px;
  padding: 9px 10px 10px;
  border: 1px solid rgba(45, 58, 50, 0.12);
  border-radius: 12px;
  background: rgba(255, 253, 246, 0.94);
  box-shadow: 0 16px 38px rgba(37, 46, 39, 0.12);
  transform: translateX(-50%);
  backdrop-filter: blur(12px);
}

.furniture-palette__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 7px;
  font-weight: 600;
  letter-spacing: 0.1em;
}

.furniture-palette__actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.furniture-palette__auto {
  height: 24px;
  padding: 0 9px;
  border: 1px solid rgba(231, 97, 63, 0.32);
  border-radius: 6px;
  background: var(--accent-pale);
  color: var(--accent);
  font-size: 8px;
  font-weight: 600;
}

.furniture-palette__auto:hover {
  background: rgba(231, 97, 63, 0.18);
}

.placement-hint {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 7px;
  border: 1px solid var(--line-soft);
  border-radius: 8px;
  background: var(--panel-muted);
  font-size: 8px;
}

.placement-hint.is-good {
  border-color: rgba(63, 122, 85, 0.28);
  background: rgba(63, 122, 85, 0.1);
  color: #2c5b3d;
}

.placement-hint.is-warn {
  border-color: rgba(201, 130, 42, 0.32);
  background: rgba(201, 130, 42, 0.1);
  color: #8a5311;
}

.placement-hint.is-bad {
  border-color: rgba(194, 75, 63, 0.3);
  background: rgba(194, 75, 63, 0.1);
  color: #9c3327;
}

.placement-hint__bearing {
  flex: none;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(255, 253, 246, 0.7);
  color: var(--ink-55);
  font-size: 7px;
}

.placement-hint__text {
  flex: 1;
  font-weight: 600;
}

.placement-hint__fix {
  flex: none;
  height: 20px;
  padding: 0 7px;
  border: 1px solid currentColor;
  border-radius: 5px;
  color: inherit;
  font-size: 7.5px;
  font-weight: 600;
}

.placement-hint__fix:hover {
  background: rgba(255, 253, 246, 0.6);
}

.placement-hint__detail {
  color: var(--ink-55);
  font-size: 7.5px;
  line-height: 1.45;
}

.furniture-palette__rotate {
  display: flex;
  height: 24px;
  align-items: center;
  gap: 4px;
  padding: 0 8px;
  border: 1px solid var(--line-soft);
  border-radius: 6px;
  color: var(--ink-55);
  font-size: 7px;
}

.furniture-palette__rotate:hover {
  border-color: var(--line);
  background: var(--panel-muted);
  color: var(--ink);
}

.furniture-palette__scroll {
  display: flex;
  gap: 5px;
  overflow-x: auto;
  padding-bottom: 2px;
  scrollbar-width: thin;
}

.utility-palette {
  width: min(430px, calc(100% - 24px));
}

.utility-palette__hint {
  color: var(--ink-40);
  font-size: 8px;
  letter-spacing: 0.04em;
}

.utility-palette__kinds {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 5px;
}

.utility-chip {
  min-width: 0;
  height: 38px;
}

.utility-palette__note {
  margin: 2px 0 0;
  color: var(--ink-55);
  font-size: 7.5px;
  line-height: 1.45;
}

.smart-palette {
  width: min(600px, calc(100% - 24px));
}

.smart-palette__templates {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
}

.smart-template {
  display: flex;
  min-height: 34px;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  padding: 5px 8px;
  border: 1px solid var(--line-soft);
  border-radius: 8px;
  background: var(--panel-strong);
  text-align: left;
}

.smart-template:hover {
  border-color: var(--line);
  background: var(--panel-muted);
}

.smart-template strong {
  color: var(--ink);
  font-size: 9px;
  font-weight: 600;
}

.smart-template small {
  color: var(--ink-45);
  font-family: var(--font-mono);
  font-size: 7px;
}

.smart-palette__nodes {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 4px;
  max-height: 92px;
  overflow-y: auto;
  scrollbar-width: thin;
}

.smart-chip {
  min-width: 0;
  height: 34px;
}

.smart-chip.is-sensor {
  color: #3a6ea5;
}

.smart-chip.is-logic {
  color: #8a5311;
}

.smart-chip.is-actuator {
  color: #2c5b3d;
}

.smart-chip.is-active {
  border-color: currentColor;
  background: var(--panel-strong);
}

.smart-palette__drop {
  margin: 1px 0 0;
  color: var(--danger);
  font-size: 7.5px;
  font-weight: 600;
}

.smart-palette__drop.is-valid {
  color: var(--sage-deep);
}

.furniture-chip {
  display: flex;
  min-width: 70px;
  height: 43px;
  flex: none;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  border: 1px solid transparent;
  border-radius: 8px;
  color: var(--ink-55);
  font-size: 7.5px;
}

.furniture-chip:hover {
  border-color: var(--line-soft);
  background: var(--panel-muted);
  color: var(--ink);
}

.furniture-chip.is-active {
  border-color: rgba(231, 97, 63, 0.32);
  background: var(--accent-pale);
  color: var(--accent);
}

.coordinate-hud__cross {
  position: relative;
  width: 8px;
  height: 8px;
}

.coordinate-hud__cross::before,
.coordinate-hud__cross::after {
  position: absolute;
  background: var(--accent);
  content: "";
}

.coordinate-hud__cross::before {
  top: 3.5px;
  left: 0;
  width: 8px;
  height: 1px;
}

.coordinate-hud__cross::after {
  top: 0;
  left: 3.5px;
  width: 1px;
  height: 8px;
}

.coordinate-hud__divider {
  width: 1px;
  height: 10px;
  background: var(--line);
}

.north-mark {
  position: absolute;
  right: 22px;
  bottom: 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  color: var(--ink-40);
  font-family: var(--font-mono);
  font-size: 7px;
  pointer-events: none;
}

.north-mark i {
  width: 1px;
  height: 27px;
  background: linear-gradient(to bottom, var(--ink-55), transparent);
  position: relative;
}

.north-mark i::before {
  position: absolute;
  top: -2px;
  left: -2.5px;
  border-right: 3px solid transparent;
  border-bottom: 5px solid var(--ink-55);
  border-left: 3px solid transparent;
  content: "";
}

.canvas-loading {
  position: absolute;
  z-index: 5;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  background: rgba(246, 243, 234, 0.7);
  color: var(--ink-55);
  font-size: 10px;
  letter-spacing: 0.04em;
  backdrop-filter: blur(2px);
}

.canvas-loading__spinner {
  width: 16px;
  height: 16px;
  border: 1.5px solid rgba(45, 58, 50, 0.14);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 1280px) {
  .coach {
    width: 210px;
  }
}

@media (max-height: 760px) {
  .coach {
    padding: 10px 11px;
  }

  .coach p {
    display: none;
  }
}

@media (max-width: 760px) {
  .coach {
    display: none;
  }

  .canvas-hud--top {
    pointer-events: none;
  }

  .blueprint-dock {
    bottom: 54px;
    left: 10px;
  }

  /* The canvas card is only ~250 px tall here, so the popover is teleported to
     the body and becomes a bottom sheet that can use the full viewport width. */
  .blueprint-dock__panel.is-sheet {
    position: fixed;
    z-index: 90;
    right: 10px;
    bottom: 132px;
    left: 10px;
    width: auto;
    max-height: calc(100dvh - 160px);
    padding: 10px;
    border-radius: 16px;
    box-shadow: 0 -14px 44px rgba(37, 46, 39, 0.22);
  }

  .preset-card {
    padding: 6px;
  }

  .preset-card__thumb {
    flex-basis: 56px;
    height: 38px;
  }

  .selection-bar {
    bottom: 12px;
    padding: 4px 5px 4px 9px;
  }
}
</style>
