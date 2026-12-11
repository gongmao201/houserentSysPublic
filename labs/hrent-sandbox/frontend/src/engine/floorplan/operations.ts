import type {
  Door,
  Floorplan,
  FloorComment,
  Furniture,
  FurnitureType,
  ObjectRef,
  Opening,
  Point,
  Room,
  RoomBlueprint,
  RoomFunction,
  Wall,
  WindowOpening,
} from '@/types'
import {
  canAttachOpening,
  clampOpeningOffset,
  findNearestWall,
  MIN_OPENING_GAP,
  MIN_ROOM_SIZE,
  normalizeRect,
  openingsOverlap,
  projectToWall,
  roomAreaM2,
  snapPoint,
  wallLength,
} from './geometry'
import {
  createFurniture,
  furnitureCorners,
  furnitureSpec,
  nearestRoomId,
  nearestWallId,
  normalizeRotation,
} from './furniture'

export class FloorplanOperationError extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'FloorplanOperationError'
    this.code = code
  }
}

const ROOM_COLORS = ['#E8D9BF', '#D9E4DC', '#E3DED0', '#D8E6EA', '#EADCCB', '#DDE1D5']

function nowIso(): string {
  return new Date().toISOString()
}

function createId(prefix: string): string {
  const suffix = globalThis.crypto?.randomUUID?.().slice(0, 8) ?? Math.random().toString(36).slice(2, 10)
  return `${prefix}-${suffix}`
}

export function cloneFloorplan(plan: Floorplan): Floorplan {
  // 历史快照必须是纯数据。JSON 序列化会同时剥离 Vue 的响应式 Proxy，
  // 避免 structuredClone(reactiveProxy) 抛出 DataCloneError。
  const cloned = JSON.parse(JSON.stringify(plan)) as Floorplan
  if (!Array.isArray(cloned.furniture)) cloned.furniture = []
  if (!cloned.smart?.nodes || !cloned.smart?.edges) cloned.smart = { nodes: [], edges: [] }
  return cloned
}

function touch(plan: Floorplan): Floorplan {
  plan.updatedAt = nowIso()
  return plan
}

function nextRoomName(plan: Floorplan): string {
  const used = new Set(plan.rooms.map((room) => room.name))
  let index = plan.rooms.length + 1
  while (used.has(`房间 ${index}`)) index += 1
  return `房间 ${index}`
}

export interface RoomAttachmentInfo {
  snappedEdges: number
  sharedWalls: number
  doorAdded: boolean
}

/**
 * Drag-to-build magnetism: if a dragged room edge lands near an existing room
 * edge, pull it flush so the two rooms actually share a wall line instead of
 * leaving a 20 cm sliver of hallway between them. This is what makes "drag
 * next door to the last one" feel like building rather than CAD drafting.
 */
export function snapRoomRect(
  plan: Floorplan,
  start: Point,
  end: Point,
  tolerance = 34,
): { start: Point; end: Point; snapped: boolean; edges: number } {
  const rect = normalizeRect(start, end)
  const left = rect.x
  const right = rect.x + rect.width
  const top = rect.y
  const bottom = rect.y + rect.height

  const snapX = (value: number): number => {
    let best = value
    let bestDelta = tolerance + 1
    for (const room of plan.rooms) {
      const overlap = Math.min(bottom, room.y + room.height) - Math.max(top, room.y)
      if (overlap < 30) continue
      for (const edge of [room.x, room.x + room.width]) {
        const delta = Math.abs(edge - value)
        if (delta <= tolerance && delta < bestDelta) {
          best = edge
          bestDelta = delta
        }
      }
    }
    return best
  }
  const snapY = (value: number): number => {
    let best = value
    let bestDelta = tolerance + 1
    for (const room of plan.rooms) {
      const overlap = Math.min(right, room.x + room.width) - Math.max(left, room.x)
      if (overlap < 30) continue
      for (const edge of [room.y, room.y + room.height]) {
        const delta = Math.abs(edge - value)
        if (delta <= tolerance && delta < bestDelta) {
          best = edge
          bestDelta = delta
        }
      }
    }
    return best
  }

  const nextLeft = snapX(left)
  const nextRight = snapX(right)
  const nextTop = snapY(top)
  const nextBottom = snapY(bottom)
  if (nextRight - nextLeft < MIN_ROOM_SIZE || nextBottom - nextTop < MIN_ROOM_SIZE) {
    return { start, end, snapped: false, edges: 0 }
  }
  // Keep the original drag direction so the room still grows away from the
  // pointer, not toward it.
  const leftward = start.x <= end.x
  const upward = start.y <= end.y
  return {
    start: { x: leftward ? nextLeft : nextRight, y: upward ? nextTop : nextBottom },
    end: { x: leftward ? nextRight : nextLeft, y: upward ? nextBottom : nextTop },
    snapped: nextLeft !== left || nextRight !== right || nextTop !== top || nextBottom !== bottom,
    edges:
      Number(nextLeft !== left) + Number(nextRight !== right) + Number(nextTop !== top) + Number(nextBottom !== bottom),
  }
}

function wallSpan(wall: Wall): { dx: number; dy: number; length: number } {
  const dx = wall.end.x - wall.start.x
  const dy = wall.end.y - wall.start.y
  return { dx, dy, length: Math.hypot(dx, dy) }
}

/** True when `existing` fully covers `candidate` on the same line (2 cm slack). */
function wallCovers(existing: Wall, candidate: Wall): boolean {
  const ex = wallSpan(existing)
  const ca = wallSpan(candidate)
  if (ex.length < 1 || ca.length < 1) return false
  const exUx = ex.dx / ex.length
  const exUy = ex.dy / ex.length
  const caUx = ca.dx / ca.length
  const caUy = ca.dy / ca.length
  if (Math.abs(exUx * caUy - exUy * caUx) > 0.03) return false
  // Measure in the candidate's own frame: perpendicular offset must be ~0,
  // and the existing wall must span the whole candidate from end to end.
  const offset = (point: Point) =>
    (point.x - candidate.start.x) * -caUy + (point.y - candidate.start.y) * caUx
  if (Math.abs(offset(existing.start)) > 3 || Math.abs(offset(existing.end)) > 3) return false
  const along = (point: Point) =>
    (point.x - candidate.start.x) * caUx + (point.y - candidate.start.y) * caUy
  const t0 = along(existing.start)
  const t1 = along(existing.end)
  return Math.min(t0, t1) <= 2 && Math.max(t0, t1) >= ca.length - 2
}

/**
 * The stretch of a wall that runs along another room's boundary (even when
 * that neighbour, like the corridor, has no walls of its own). Used to put the
 * automatic doorway where the two spaces actually touch.
 */
function facesRoomSpan(
  plan: Floorplan,
  roomId: string,
  wall: Wall,
): { from: number; to: number; neighbourId: string; neighbourFunction: RoomFunction | undefined } | null {
  const horizontal = Math.abs(wall.start.y - wall.end.y) < 2
  if (horizontal && Math.abs(wall.start.x - wall.end.x) < 2) return null
  if (!horizontal && Math.abs(wall.start.y - wall.end.y) < 2) return null
  const line = horizontal ? wall.start.y : wall.start.x
  const origin = horizontal ? wall.start.x : wall.start.y
  const sign = horizontal
    ? Math.sign(wall.end.x - wall.start.x) || 1
    : Math.sign(wall.end.y - wall.start.y) || 1
  let best: { from: number; to: number; neighbourId: string; neighbourFunction: RoomFunction | undefined } | null = null
  for (const room of plan.rooms) {
    if (room.id === roomId) continue
    if (horizontal) {
      if (Math.abs(room.y - line) > 3 && Math.abs(room.y + room.height - line) > 3) continue
      const a = Math.max(Math.min(wall.start.x, wall.end.x), room.x)
      const b = Math.min(Math.max(wall.start.x, wall.end.x), room.x + room.width)
      if (b - a < 40) continue
      const from = Math.min((a - origin) * sign, (b - origin) * sign)
      const to = Math.max((a - origin) * sign, (b - origin) * sign)
      if (!best || to - from > best.to - best.from) {
        best = { from, to, neighbourId: room.id, neighbourFunction: room.functionType }
      }
    } else {
      if (Math.abs(room.x - line) > 3 && Math.abs(room.x + room.width - line) > 3) continue
      const a = Math.max(Math.min(wall.start.y, wall.end.y), room.y)
      const b = Math.min(Math.max(wall.start.y, wall.end.y), room.y + room.height)
      if (b - a < 40) continue
      const from = Math.min((a - origin) * sign, (b - origin) * sign)
      const to = Math.max((a - origin) * sign, (b - origin) * sign)
      if (!best || to - from > best.to - best.from) {
        best = { from, to, neighbourId: room.id, neighbourFunction: room.functionType }
      }
    }
  }
  return best
}

function rectGap(a: { x: number; y: number; width: number; height: number }, b: Room): number {
  const dx = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), 0)
  const dy = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height), 0)
  return Math.hypot(dx, dy)
}

/**
 * 新房间落位后按邻接关系猜功能：紧邻厨房/卫浴且面积不大时跟随，
 * 其余默认卧室。猜错可在属性面板改，先把「一键房间 → 一键布置」链路走通。
 */
export function inferRoomFunctionForRect(
  source: Floorplan,
  rect: { x: number; y: number; width: number; height: number },
): RoomFunction {
  const area = (rect.width * rect.height) / 10_000
  let kitchenGap = Number.POSITIVE_INFINITY
  let wetGap = Number.POSITIVE_INFINITY
  let wetType: 'bathroom' | 'toilet' = 'bathroom'
  for (const room of source.rooms) {
    const fn = room.functionType
    if (fn !== 'kitchen' && fn !== 'bathroom' && fn !== 'toilet') continue
    const gap = rectGap(rect, room)
    if (fn === 'kitchen') {
      kitchenGap = Math.min(kitchenGap, gap)
      continue
    }
    if (gap < wetGap) {
      wetGap = gap
      wetType = fn
    }
  }
  // 小面积贴卫浴优先判厕所，稍大再按浴室；厨房面积上限更宽。
  if (wetGap <= 80 && area <= 7.5 && wetGap < kitchenGap) {
    if (wetType === 'toilet' && area <= 5.2) return 'toilet'
    return 'bathroom'
  }
  if (kitchenGap <= 120 && area <= 11.5) return 'kitchen'
  return 'bedroom'
}

const NEW_ROOM_LABEL: Partial<Record<RoomFunction, string>> = {
  bedroom: '卧室',
  living: '客厅',
  kitchen: '厨房',
  bathroom: '卫生间',
  toilet: '卫生间',
  study: '书房',
  balcony: '阳台',
  corridor: '走廊',
}

/** 新房间按功能起名（卧室 1 / 卫生间 2），避免继续生成「房间 11」。 */
export function nextFunctionRoomName(source: Floorplan, functionType: RoomFunction): string {
  const label = NEW_ROOM_LABEL[functionType] ?? '房间'
  const used = source.rooms.filter((room) => {
    if (room.functionType === functionType) return true
    return new RegExp(`^${label}\\s*\\d+$`).test(room.name ?? '')
  }).length
  return `${label} ${used + 1}`
}

export function addRoom(
  source: Floorplan,
  start: Point,
  end: Point,
  options: {
    name?: string
    color?: string
    roomId?: string
    functionType?: RoomFunction
    /** Share walls with neighbours the dragged rect lands against, and add a door. */
    attach?: boolean
  } = {},
): { plan: Floorplan; room: Room; attachment: RoomAttachmentInfo } {
  const snapped = options.attach ? snapRoomRect(source, start, end) : null
  const rectStart = snapped?.start ?? start
  const rectEnd = snapped?.end ?? end
  const rect = normalizeRect(rectStart, rectEnd)
  if (rect.width < MIN_ROOM_SIZE || rect.height < MIN_ROOM_SIZE) {
    throw new FloorplanOperationError(
      'ROOM_TOO_SMALL',
      `房间宽高至少需要 ${MIN_ROOM_SIZE} cm（当前 ${Math.round(rect.width)} × ${Math.round(rect.height)} cm）`,
    )
  }
  if (
    rect.x < 0 ||
    rect.y < 0 ||
    rect.x + rect.width > source.canvas.width ||
    rect.y + rect.height > source.canvas.height
  ) {
    throw new FloorplanOperationError('ROOM_OUT_OF_BOUNDS', '房间超出了 2000 × 2000 cm 图纸范围')
  }

  let plan = cloneFloorplan(source)
  const roomId = options.roomId ?? createId('room')
  const roomName = options.name ?? nextRoomName(plan)
  const wallIds = [createId('wall'), createId('wall'), createId('wall'), createId('wall')]
  const corners: Point[] = [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.width, y: rect.y },
    { x: rect.x + rect.width, y: rect.y + rect.height },
    { x: rect.x, y: rect.y + rect.height },
  ]
  const walls: Wall[] = wallIds.map((id, index) => ({
    id,
    start: corners[index],
    end: corners[(index + 1) % 4],
    thickness: 16,
    roomId,
  }))
  const room: Room = {
    id: roomId,
    name: roomName,
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    color: options.color ?? ROOM_COLORS[plan.rooms.length % ROOM_COLORS.length],
    wallIds,
    functionType: options.functionType ?? 'other',
  }
  plan.rooms.push(room)
  plan.walls.push(...walls)

  const attachment: RoomAttachmentInfo = {
    snappedEdges: snapped?.edges ?? 0,
    sharedWalls: 0,
    doorAdded: false,
  }
  if (options.attach) {
    // Reuse a neighbour's wall when the new edge sits exactly on it. The room
    // keeps that wall in its wallIds, so openings and selection still resolve
    // through the same wall the neighbour uses.
    const reuse: Array<{ index: number; wallId: string }> = []
    for (let index = 0; index < room.wallIds.length; index += 1) {
      const wall = plan.walls.find((candidate) => candidate.id === room.wallIds[index])
      if (!wall) continue
      const existing = plan.walls.find(
        (candidate) => !room.wallIds.includes(candidate.id) && wallCovers(candidate, wall),
      )
      if (existing) reuse.push({ index, wallId: existing.id })
    }
    for (const item of reuse) {
      const stale = room.wallIds[item.index]
      plan.walls = plan.walls.filter((wall) => wall.id !== stale)
      room.wallIds[item.index] = item.wallId
      attachment.sharedWalls += 1
    }
    // A room grafted onto a neighbour is a dead box without a doorway where
    // the two spaces touch — even when the neighbour (the corridor) owns no
    // wall of its own, so also match the new wall against room boundaries.
    if (room.functionType !== 'corridor') {
      const candidates = room.wallIds
        .map((wallId) => plan.walls.find((wall) => wall.id === wallId))
        .filter((wall): wall is Wall => Boolean(wall))
        .map((wall) => ({ wall, span: facesRoomSpan(plan, room.id, wall) }))
        .filter(
          (
            entry,
          ): entry is {
            wall: Wall
            span: { from: number; to: number; neighbourId: string; neighbourFunction: RoomFunction | undefined }
          } => {
            if (!entry.span) return false
            return entry.span.to - entry.span.from >= 100 && wallLength(entry.wall) >= 100
          },
        )
        // A doorway is most useful on the circulation side: a storage room
        // grafted between the corridor and the bathroom should open to the
        // corridor, not into the bathroom.
        .sort((a, b) => {
          const corridor = Number(b.span.neighbourFunction === 'corridor') - Number(a.span.neighbourFunction === 'corridor')
          if (corridor !== 0) return corridor
          return b.span.to - b.span.from - (a.span.to - a.span.from)
        })
      for (const entry of candidates) {
        const length = wallLength(entry.wall)
        const offset = clampOpeningOffset((entry.span.from + entry.span.to) / 2, length, 90)
        try {
          const attached = attachOpening(plan, entry.wall.id, offset, 'door')
          plan = attached.plan
          attachment.doorAdded = true
          break
        } catch {
          // An existing door/window may already sit on this stretch.
        }
      }
    }
  }
  return { plan: touch(plan), room, attachment }
}

/**
 * Blueprint duplicate: copy a room with its four walls, every opening mounted on
 * those walls, and the furniture assigned to the room. New ids keep the copy
 * independent from the source. This is the 2D-build equivalent of an Endfield
 * blueprint stamp, scoped to one room.
 */
function pointToRectDistance(
  point: Point,
  rect: { x: number; y: number; width: number; height: number },
): number {
  const dx = Math.max(rect.x - point.x, 0, point.x - (rect.x + rect.width))
  const dy = Math.max(rect.y - point.y, 0, point.y - (rect.y + rect.height))
  return Math.hypot(dx, dy)
}

interface AxisWall {
  id: string
  horizontal: boolean
  /** 水平墙记录 y，垂直墙记录 x。 */
  fixed: number
  start: number
  end: number
}

const AXIS_TOLERANCE = 3
const LOOP_MIN_SIZE = 160

function axisWallOf(wall: Wall): AxisWall | null {
  const dx = Math.abs(wall.end.x - wall.start.x)
  const dy = Math.abs(wall.end.y - wall.start.y)
  if (dx < AXIS_TOLERANCE && dy < AXIS_TOLERANCE) return null
  if (dy <= AXIS_TOLERANCE) {
    return {
      id: wall.id,
      horizontal: true,
      fixed: (wall.start.y + wall.end.y) / 2,
      start: Math.min(wall.start.x, wall.end.x),
      end: Math.max(wall.start.x, wall.end.x),
    }
  }
  if (dx <= AXIS_TOLERANCE) {
    return {
      id: wall.id,
      horizontal: false,
      fixed: (wall.start.x + wall.end.x) / 2,
      start: Math.min(wall.start.y, wall.end.y),
      end: Math.max(wall.start.y, wall.end.y),
    }
  }
  return null
}

function findEdge(
  edges: AxisWall[],
  horizontal: boolean,
  fixed: number,
  from: number,
  to: number,
): AxisWall | null {
  return (
    edges.find(
      (edge) =>
        edge.horizontal === horizontal &&
        Math.abs(edge.fixed - fixed) <= AXIS_TOLERANCE &&
        Math.abs(edge.start - from) <= AXIS_TOLERANCE &&
        Math.abs(edge.end - to) <= AXIS_TOLERANCE,
    ) ?? null
  )
}

/**
 * 把已经画好的 4 条未归属墙段识别成矩形房间。
 * 只认横平竖直、端点闭合、至少 1.6 m 见方的环，避免误把家具或斜墙圈进来。
 */
export function closeWallLoops(source: Floorplan): { plan: Floorplan; rooms: Room[] } {
  const plan = cloneFloorplan(source)
  const assigned = new Set<string>()
  for (const room of plan.rooms) for (const wallId of room.wallIds) assigned.add(wallId)
  for (const wall of plan.walls) if (wall.roomId) assigned.add(wall.id)

  const created: Room[] = []
  let guard = 0
  while (guard < 12) {
    guard += 1
    const edges = plan.walls
      .filter((wall) => !assigned.has(wall.id) && !wall.roomId)
      .map(axisWallOf)
      .filter((edge): edge is AxisWall => Boolean(edge))
    if (edges.length < 4) break

    const verticals = edges.filter((edge) => !edge.horizontal)
    let found: {
      left: AxisWall
      right: AxisWall
      top: AxisWall
      bottom: AxisWall
      rect: { x: number; y: number; width: number; height: number }
    } | null = null

    for (let i = 0; i < verticals.length && !found; i += 1) {
      const left = verticals[i]
      for (let j = i + 1; j < verticals.length && !found; j += 1) {
        const right = verticals[j]
        if (Math.abs(left.start - right.start) > AXIS_TOLERANCE) continue
        if (Math.abs(left.end - right.end) > AXIS_TOLERANCE) continue
        const x1 = Math.min(left.fixed, right.fixed)
        const x2 = Math.max(left.fixed, right.fixed)
        const y1 = Math.min(left.start, left.end)
        const y2 = Math.max(left.start, left.end)
        if (x2 - x1 < LOOP_MIN_SIZE || y2 - y1 < LOOP_MIN_SIZE) continue

        const top = findEdge(edges, true, y1, x1, x2)
        const bottom = findEdge(edges, true, y2, x1, x2)
        if (!top || !bottom) continue
        if (assigned.has(top.id) || assigned.has(bottom.id)) continue

        const rect = { x: x1, y: y1, width: x2 - x1, height: y2 - y1 }
        if (rectHasRoomCollision(plan, rect)) continue
        found = { left, right, top, bottom, rect }
      }
    }

    if (!found) break
    const roomId = createId('room')
    const room: Room = {
      id: roomId,
      name: nextRoomName(plan),
      x: Math.round(found.rect.x),
      y: Math.round(found.rect.y),
      width: Math.round(found.rect.width),
      height: Math.round(found.rect.height),
      color: ROOM_COLORS[plan.rooms.length % ROOM_COLORS.length],
      wallIds: [found.left.id, found.top.id, found.right.id, found.bottom.id],
      functionType: 'other',
    }
    for (const edge of [found.left, found.top, found.right, found.bottom]) {
      const wall = plan.walls.find((candidate) => candidate.id === edge.id)
      if (wall) wall.roomId = roomId
      assigned.add(edge.id)
    }
    plan.rooms.push(room)
    created.push(room)
  }

  return { plan, rooms: created }
}

export function duplicateRoom(
  source: Floorplan,
  roomId: string,
  target: Point,
): { plan: Floorplan; room: Room; furnitureCount: number; openingCount: number } {
  const original = source.rooms.find((room) => room.id === roomId)
  if (!original) throw new FloorplanOperationError('ROOM_NOT_FOUND', '要复制的房间不存在')

  const usedNames = new Set(source.rooms.map((room) => room.name))
  let name = `${original.name}·副本`
  let index = 2
  while (usedNames.has(name.slice(0, 24))) {
    name = `${original.name}·副本${index}`
    index += 1
  }

  const created = addRoom(source, target, { x: target.x + original.width, y: target.y + original.height }, {
    name: name.slice(0, 24),
    color: original.color,
    functionType: original.functionType,
  })
  let plan = created.plan
  const room = created.room
  let openingCount = 0
  let furnitureCount = 0
  let hasDoor = false

  const wallMap = new Map<string, string>()
  original.wallIds.forEach((wallId, wallIndex) => {
    const nextWallId = room.wallIds[wallIndex]
    if (nextWallId) wallMap.set(wallId, nextWallId)
  })

  for (const door of source.doors) {
    const nextWallId = wallMap.get(door.wallId)
    if (!nextWallId) continue
    plan.doors.push({ ...door, id: createId('door'), wallId: nextWallId })
    openingCount += 1
    hasDoor = true
  }
  for (const window of source.windows) {
    const nextWallId = wallMap.get(window.wallId)
    if (!nextWallId) continue
    plan.windows.push({ ...window, id: createId('window'), wallId: nextWallId })
    openingCount += 1
  }

  // A duplicated room without a door is a dead box. Open it toward the
  // nearest other room (usually the corridor) using the same wall-nearest
  // heuristic as the one-click room tool.
  if (!hasDoor && original.functionType !== 'corridor') {
    const candidates = room.wallIds
      .map((wallId) => plan.walls.find((wall) => wall.id === wallId))
      .filter((wall): wall is Wall => Boolean(wall))
      .map((wall) => {
        const midpoint = { x: (wall.start.x + wall.end.x) / 2, y: (wall.start.y + wall.end.y) / 2 }
        const distance = plan.rooms
          .filter((candidate) => candidate.id !== room.id && candidate.id !== original.id)
          .reduce((best, candidate) => Math.min(best, pointToRectDistance(midpoint, candidate)), Infinity)
        return { wall, distance }
      })
      .filter(({ wall }) => wallLength(wall) >= 90)
      .sort((a, b) => a.distance - b.distance)
    if (candidates[0]) {
      try {
        const attached = attachOpening(plan, candidates[0].wall.id, wallLength(candidates[0].wall) / 2, 'door')
        plan = attached.plan
        openingCount += 1
      } catch {
        // A wall that is too short for a 90 cm door simply stays closed.
      }
    }
  }

  const dx = target.x - original.x
  const dy = target.y - original.y
  for (const item of source.furniture.filter((furniture) => furniture.roomId === roomId)) {
    const wallIndex = item.wallId ? original.wallIds.indexOf(item.wallId) : -1
    const nextWallId = wallIndex >= 0 ? room.wallIds[wallIndex] ?? null : null
    const result = addFurniture(
      plan,
      item.type,
      { x: item.x + dx, y: item.y + dy },
      {
        name: item.name,
        width: item.width,
        height: item.height,
        rotation: item.rotation,
        roomId: room.id,
        wallId: nextWallId,
      },
    )
    plan = result.plan
    furnitureCount += 1
  }

  return { plan: touch(plan), room, furnitureCount, openingCount }
}

export function stampBlueprint(
  source: Floorplan,
  blueprint: RoomBlueprint,
  target: Point,
): { plan: Floorplan; room: Room; furnitureCount: number; openingCount: number } {
  const created = addRoom(
    source,
    target,
    { x: target.x + blueprint.width, y: target.y + blueprint.height },
    {
      name: `${blueprint.name}·蓝图`,
      color: blueprint.room.color,
      functionType: blueprint.room.functionType,
    },
  )
  let plan = created.plan
  const room = created.room
  let openingCount = 0
  let doorCount = 0
  let furnitureCount = 0
  const wallMap = new Map<string, string>()
  const nextWalls = room.wallIds
    .map((wallId) => plan.walls.find((candidate) => candidate.id === wallId))
    .filter((wall): wall is Wall => Boolean(wall))
  blueprint.walls.forEach((wall) => {
    const relativeStart = { x: wall.start.x - blueprint.room.x, y: wall.start.y - blueprint.room.y }
    const relativeEnd = { x: wall.end.x - blueprint.room.x, y: wall.end.y - blueprint.room.y }
    const expectedStart = { x: target.x + relativeStart.x, y: target.y + relativeStart.y }
    const expectedEnd = { x: target.x + relativeEnd.x, y: target.y + relativeEnd.y }
    const close = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) <= 1
    const match = nextWalls.find(
      (candidate) =>
        (close(candidate.start, expectedStart) && close(candidate.end, expectedEnd)) ||
        (close(candidate.start, expectedEnd) && close(candidate.end, expectedStart)),
    )
    if (match) wallMap.set(wall.id, match.id)
  })
  for (const door of blueprint.doors) {
    const nextWallId = wallMap.get(door.wallId)
    if (!nextWallId) continue
    plan.doors.push({ ...door, id: createId('door'), wallId: nextWallId })
    openingCount += 1
    doorCount += 1
  }
  for (const window of blueprint.windows) {
    const nextWallId = wallMap.get(window.wallId)
    if (!nextWallId) continue
    plan.windows.push({ ...window, id: createId('window'), wallId: nextWallId })
    openingCount += 1
  }
  // A stamped room without any opening would be a sealed box. Give it a door
  // on the wall facing the nearest existing room.
  if (doorCount === 0) {
    const others = plan.rooms.filter((candidate) => candidate.id !== room.id)
    let bestWall: Wall | null = null
    let bestDistance = Number.POSITIVE_INFINITY
    for (const wallId of room.wallIds) {
      const wall = plan.walls.find((candidate) => candidate.id === wallId)
      if (!wall) continue
      const midpoint = {
        x: (wall.start.x + wall.end.x) / 2,
        y: (wall.start.y + wall.end.y) / 2,
      }
      for (const other of others) {
        const distance = pointToRectDistance(midpoint, other)
        if (distance < bestDistance) {
          bestDistance = distance
          bestWall = wall
        }
      }
    }
    if (bestWall && canAttachOpening(bestWall, 90)) {
      plan = attachOpening(plan, bestWall.id, wallLength(bestWall) / 2, 'door').plan
      openingCount += 1
    }
  }
  for (const item of blueprint.furniture) {
    const result = addFurniture(
      plan,
      item.type,
      {
        x: target.x + (item.x - blueprint.room.x),
        y: target.y + (item.y - blueprint.room.y),
      },
      {
        name: item.name,
        width: item.width,
        height: item.height,
        rotation: item.rotation,
        roomId: room.id,
        wallId: null,
      },
    )
    plan = result.plan
    furnitureCount += 1
  }
  return { plan: touch(plan), room, furnitureCount, openingCount }
}

export function addWall(source: Floorplan, start: Point, end: Point): { plan: Floorplan; wall: Wall } {  if (Math.hypot(end.x - start.x, end.y - start.y) < 50) {
    throw new FloorplanOperationError('WALL_TOO_SHORT', '单段墙至少需要 50 cm')
  }
  const plan = cloneFloorplan(source)
  const wall: Wall = {
    id: createId('wall'),
    start: { ...start },
    end: { ...end },
    thickness: 16,
  }
  plan.walls.push(wall)
  return { plan: touch(plan), wall }
}

export function attachOpening(
  source: Floorplan,
  wallId: string,
  desiredOffset: number,
  type: 'door' | 'window',
): { plan: Floorplan; opening: Opening } {
  const wall = source.walls.find((candidate) => candidate.id === wallId)
  if (!wall) throw new FloorplanOperationError('WALL_NOT_FOUND', '门窗必须依附在有效墙体上')

  const width = type === 'door' ? 90 : 120
  if (!canAttachOpening(wall, width)) {
    throw new FloorplanOperationError('WALL_TOO_SHORT', '这面墙太短，无法容纳门窗')
  }
  const offset = clampOpeningOffset(desiredOffset, wallLength(wall), width)
  const allOpenings: Opening[] = [...source.doors, ...source.windows]
  const probe: Opening =
    type === 'door'
      ? { id: 'probe', type: 'door', wallId, offset, width, swing: 'left' }
      : { id: 'probe', type: 'window', wallId, offset, width, sillHeight: 90 }
  if (allOpenings.some((opening) => openingsOverlap(probe, opening, MIN_OPENING_GAP))) {
    throw new FloorplanOperationError('OPENING_OVERLAP', '该位置与已有门窗重叠，请沿墙体换一个位置')
  }

  const plan = cloneFloorplan(source)
  if (type === 'door') {
    const door: Door = {
      id: createId('door'),
      type: 'door',
      wallId,
      offset,
      width,
      swing: desiredOffset < wallLength(wall) / 2 ? 'right' : 'left',
    }
    plan.doors.push(door)
    return { plan: touch(plan), opening: door }
  }
  const window: WindowOpening = {
    id: createId('window'),
    type: 'window',
    wallId,
    offset,
    width,
    sillHeight: 90,
  }
  plan.windows.push(window)
  return { plan: touch(plan), opening: window }
}

export function attachOpeningAtPoint(
  source: Floorplan,
  point: Point,
  type: 'door' | 'window',
  maxWallDistance = 45,
): { plan: Floorplan; opening: Opening } {
  const nearest = findNearestWall(source, point, maxWallDistance)
  if (!nearest) {
    throw new FloorplanOperationError('WALL_REQUIRED', '请把门窗放在墙体上（点击墙体附近）')
  }
  const projection = projectToWall(point, nearest.wall)
  return attachOpening(source, nearest.wall.id, projection.offset, type)
}

export function addComment(source: Floorplan, position: Point, text = '现场备注'): { plan: Floorplan; comment: FloorComment } {
  const plan = cloneFloorplan(source)
  const comment: FloorComment = {
    id: createId('note'),
    position: {
      x: Math.min(Math.max(position.x, 0), plan.canvas.width),
      y: Math.min(Math.max(position.y, 0), plan.canvas.height),
    },
    text,
    color: '#F3DE9C',
  }
  plan.comments.push(comment)
  return { plan: touch(plan), comment }
}

export interface AddFurnitureOptions {
  id?: string
  rotation?: number
  roomId?: string | null
  wallId?: string | null
  width?: number
  height?: number
  name?: string
}

export function addFurniture(
  source: Floorplan,
  type: FurnitureType,
  point: Point,
  options: AddFurnitureOptions = {},
): { plan: Floorplan; furniture: Furniture } {
  const plan = cloneFloorplan(source)
  const spec = furnitureSpec(type)
  const width = clampDimension(options.width ?? spec.width, 20, plan.canvas.width)
  const height = clampDimension(options.height ?? spec.depth, 20, plan.canvas.height)
  const rotation = normalizeRotation(options.rotation ?? 0)
  const center = clampFurnitureCenter(
    { x: point.x, y: point.y },
    width,
    height,
    rotation,
    plan.canvas,
  )
  const furniture = createFurniture(
    type,
    options.id ?? createId('furn'),
    center,
    rotation,
    plan.rooms,
    plan.walls,
  )
  furniture.width = width
  furniture.height = height
  if (options.roomId !== undefined) furniture.roomId = options.roomId
  if (options.wallId !== undefined) furniture.wallId = options.wallId
  if (options.name) furniture.name = options.name
  assertFurnitureFitsCanvas(furniture, plan.canvas)
  plan.furniture.push(furniture)
  return { plan: touch(plan), furniture }
}

export function updateFurniture(
  source: Floorplan,
  furnitureId: string,
  patch: Partial<Pick<Furniture, 'name' | 'x' | 'y' | 'width' | 'height' | 'rotation' | 'roomId' | 'wallId' | 'color'>>,
): Floorplan {
  const plan = cloneFloorplan(source)
  const furniture = plan.furniture.find((candidate) => candidate.id === furnitureId)
  if (!furniture) throw new FloorplanOperationError('FURNITURE_NOT_FOUND', '家具不存在')

  if (patch.name !== undefined) furniture.name = patch.name.trim().slice(0, 24) || furnitureSpec(furniture.type).label
  if (patch.width !== undefined) furniture.width = clampDimension(patch.width, 20, plan.canvas.width)
  if (patch.height !== undefined) furniture.height = clampDimension(patch.height, 20, plan.canvas.height)
  if (patch.rotation !== undefined) furniture.rotation = normalizeRotation(patch.rotation)
  if (patch.color !== undefined) furniture.color = patch.color
  if (patch.roomId !== undefined) {
    furniture.roomId = patch.roomId && plan.rooms.some((room) => room.id === patch.roomId) ? patch.roomId : null
  }
  if (patch.wallId !== undefined) {
    furniture.wallId = patch.wallId && plan.walls.some((wall) => wall.id === patch.wallId) ? patch.wallId : null
  }

  const geometryChanged =
    patch.x !== undefined ||
    patch.y !== undefined ||
    patch.width !== undefined ||
    patch.height !== undefined ||
    patch.rotation !== undefined
  if (geometryChanged) {
    // 尺寸和旋转会改变旋转后的 AABB。只改宽度/角度也必须重新 clamp，
    // 否则家具会从画布内“长”到画布外。
    const center = clampFurnitureCenter(
      { x: patch.x ?? furniture.x, y: patch.y ?? furniture.y },
      furniture.width,
      furniture.height,
      furniture.rotation,
      plan.canvas,
    )
    furniture.x = center.x
    furniture.y = center.y
    if (patch.roomId === undefined) {
      furniture.roomId = nearestRoomId(plan.rooms, center) ?? furniture.roomId ?? null
    }
  }
  assertFurnitureFitsCanvas(furniture, plan.canvas)
  return touch(plan)
}

export function rotateFurniture(source: Floorplan, furnitureId: string, rotation: number): Floorplan {
  return updateFurniture(source, furnitureId, { rotation })
}

export function attachFurnitureToNearestWall(
  source: Floorplan,
  furnitureId: string,
  maxDistance = 180,
): Floorplan {
  const plan = cloneFloorplan(source)
  const furniture = plan.furniture.find((candidate) => candidate.id === furnitureId)
  if (!furniture) throw new FloorplanOperationError('FURNITURE_NOT_FOUND', '家具不存在')
  furniture.wallId = nearestWallId(plan.walls, { x: furniture.x, y: furniture.y }, maxDistance)
  return touch(plan)
}

export function setRoomFunction(source: Floorplan, roomId: string, functionType: RoomFunction): Floorplan {
  const plan = cloneFloorplan(source)
  const room = plan.rooms.find((candidate) => candidate.id === roomId)
  if (!room) throw new FloorplanOperationError('ROOM_NOT_FOUND', '房间不存在')
  room.functionType = functionType
  return touch(plan)
}

function clampDimension(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, Math.round(value)))
}

export function clampFurnitureCenter(
  center: Point,
  width: number,
  height: number,
  rotation: number,
  canvas: { width: number; height: number },
): Point {
  const probe: Furniture = {
    id: 'probe',
    type: 'table',
    name: 'probe',
    x: center.x,
    y: center.y,
    width,
    height,
    rotation: normalizeRotation(rotation),
  }
  const corners = furnitureCorners(probe)
  const minX = Math.min(...corners.map((corner) => corner.x))
  const maxX = Math.max(...corners.map((corner) => corner.x))
  const minY = Math.min(...corners.map((corner) => corner.y))
  const maxY = Math.max(...corners.map((corner) => corner.y))
  let dx = 0
  let dy = 0
  if (minX < 0) dx = -minX
  if (maxX > canvas.width) dx = canvas.width - maxX
  if (minY < 0) dy = -minY
  if (maxY > canvas.height) dy = canvas.height - maxY
  return { x: center.x + dx, y: center.y + dy }
}

/** 旋转后的 AABB 必须完整落在画布内；大尺寸 + 45° 不能靠中心 clamp 修好。 */
export function assertFurnitureFitsCanvas(
  furniture: Furniture,
  canvas: { width: number; height: number },
): void {
  const corners = furnitureCorners(furniture)
  const minX = Math.min(...corners.map((corner) => corner.x))
  const maxX = Math.max(...corners.map((corner) => corner.x))
  const minY = Math.min(...corners.map((corner) => corner.y))
  const maxY = Math.max(...corners.map((corner) => corner.y))
  if (minX < -0.01 || minY < -0.01 || maxX > canvas.width + 0.01 || maxY > canvas.height + 0.01) {
    throw new FloorplanOperationError(
      'FURNITURE_OUT_OF_BOUNDS',
      `家具「${furniture.name}」旋转后超出 ${canvas.width} × ${canvas.height} cm 图纸范围`,
    )
  }
}

function openingBelongsToWall(opening: Opening, wallId: string): boolean {
  return opening.wallId === wallId
}

export interface SelectionBounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
  width: number
  height: number
  center: Point
}

function roomSetFor(refs: ObjectRef[]): Set<string> {
  return new Set(refs.filter((ref) => ref.kind === 'room').map((ref) => ref.id))
}

function furnitureSetFor(refs: ObjectRef[]): Set<string> {
  return new Set(refs.filter((ref) => ref.kind === 'furniture').map((ref) => ref.id))
}

export function selectionBounds(plan: Floorplan, refs: ObjectRef[]): SelectionBounds | null {
  const roomIds = roomSetFor(refs)
  const furnitureIds = furnitureSetFor(refs)
  const xs: number[] = []
  const ys: number[] = []
  for (const room of plan.rooms) {
    if (!roomIds.has(room.id)) continue
    xs.push(room.x, room.x + room.width)
    ys.push(room.y, room.y + room.height)
  }
  for (const item of plan.furniture) {
    if (!furnitureIds.has(item.id)) continue
    xs.push(item.x - item.width / 2, item.x + item.width / 2)
    ys.push(item.y - item.height / 2, item.y + item.height / 2)
  }
  if (!xs.length || !ys.length) return null
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  const maxX = Math.max(...xs)
  const maxY = Math.max(...ys)
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
  }
}

function selectionDeltaLimit(plan: Floorplan, refs: ObjectRef[], dx: number, dy: number): { dx: number; dy: number } {
  const bounds = selectionBounds(plan, refs)
  if (!bounds) return { dx, dy }
  const pad = 20
  return {
    dx: Math.min(plan.canvas.width - pad - bounds.maxX, Math.max(pad - bounds.minX, dx)),
    dy: Math.min(plan.canvas.height - pad - bounds.maxY, Math.max(pad - bounds.minY, dy)),
  }
}

/** Translate rooms as complete groups: walls, openings and their furniture. */
export function translateSelection(
  source: Floorplan,
  refs: ObjectRef[],
  desiredDx: number,
  desiredDy: number,
): { plan: Floorplan; dx: number; dy: number } {
  const plan = cloneFloorplan(source)
  const { dx, dy } = selectionDeltaLimit(source, refs, desiredDx, desiredDy)
  const roomIds = roomSetFor(refs)
  const furnitureIds = furnitureSetFor(refs)
  const movedFurniture = new Set<string>()
  const movedWalls = new Set<string>()

  for (const room of plan.rooms) {
    if (!roomIds.has(room.id)) continue
    room.x += dx
    room.y += dy
    for (const wallId of room.wallIds) {
      if (movedWalls.has(wallId)) continue
      movedWalls.add(wallId)
      const wall = plan.walls.find((candidate) => candidate.id === wallId)
      if (!wall) continue
      wall.start = { x: wall.start.x + dx, y: wall.start.y + dy }
      wall.end = { x: wall.end.x + dx, y: wall.end.y + dy }
    }
    for (const item of plan.furniture) {
      if (item.roomId !== room.id || movedFurniture.has(item.id)) continue
      item.x += dx
      item.y += dy
      movedFurniture.add(item.id)
    }
  }
  for (const item of plan.furniture) {
    if (!furnitureIds.has(item.id) || movedFurniture.has(item.id)) continue
    item.x += dx
    item.y += dy
    movedFurniture.add(item.id)
  }
  return { plan: touch(plan), dx, dy }
}

function rotatePoint(point: Point, pivot: Point, turns: number): Point {
  const angle = (Math.PI / 2) * turns
  const cos = Math.round(Math.cos(angle))
  const sin = Math.round(Math.sin(angle))
  const x = point.x - pivot.x
  const y = point.y - pivot.y
  return {
    x: Math.round(pivot.x + x * cos - y * sin),
    y: Math.round(pivot.y + x * sin + y * cos),
  }
}

/** Rotate a whole selection in 90° steps around its own centre. */
export function rotateSelection(source: Floorplan, refs: ObjectRef[], turns = 1): Floorplan {
  const bounds = selectionBounds(source, refs)
  if (!bounds) return touch(cloneFloorplan(source))
  const plan = cloneFloorplan(source)
  const roomIds = roomSetFor(refs)
  const furnitureIds = furnitureSetFor(refs)
  const pivot = bounds.center
  const movedWalls = new Set<string>()
  const movedFurniture = new Set<string>()

  for (const room of plan.rooms) {
    if (!roomIds.has(room.id)) continue
    const oldCenter = { x: room.x + room.width / 2, y: room.y + room.height / 2 }
    const nextCenter = rotatePoint(oldCenter, pivot, turns)
    const oldWalls = room.wallIds
      .map((wallId) => plan.walls.find((candidate) => candidate.id === wallId))
      .filter((wall): wall is Wall => Boolean(wall))
    room.width = Math.round(room.width)
    room.height = Math.round(room.height)
    ;[room.width, room.height] = [room.height, room.width]
    room.x = Math.round(nextCenter.x - room.width / 2)
    room.y = Math.round(nextCenter.y - room.height / 2)
    for (const wall of oldWalls) {
      if (movedWalls.has(wall.id)) continue
      movedWalls.add(wall.id)
      wall.start = rotatePoint(wall.start, pivot, turns)
      wall.end = rotatePoint(wall.end, pivot, turns)
    }
    for (const item of plan.furniture) {
      if (item.roomId !== room.id || movedFurniture.has(item.id)) continue
      const next = rotatePoint(item, pivot, turns)
      item.x = next.x
      item.y = next.y
      item.rotation = (item.rotation + 90 * turns + 360) % 360
      movedFurniture.add(item.id)
    }
  }
  for (const item of plan.furniture) {
    if (!furnitureIds.has(item.id) || movedFurniture.has(item.id)) continue
    const next = rotatePoint(item, pivot, turns)
    item.x = next.x
    item.y = next.y
    item.rotation = (item.rotation + 90 * turns + 360) % 360
    movedFurniture.add(item.id)
  }
  return touch(plan)
}

export function selectionHasRoomCollision(plan: Floorplan, refs: ObjectRef[]): boolean {
  const roomIds = roomSetFor(refs)
  const selected = plan.rooms.filter((room) => roomIds.has(room.id))
  const others = plan.rooms.filter((room) => !roomIds.has(room.id))
  for (const room of selected) {
    for (const other of others) {
      const overlapX = Math.min(room.x + room.width, other.x + other.width) - Math.max(room.x, other.x)
      const overlapY = Math.min(room.y + room.height, other.y + other.height) - Math.max(room.y, other.y)
      if (overlapX > 2 && overlapY > 2) return true
    }
  }
  return false
}

/**
 * Rect-vs-room overlap used by the live blueprint ghost. A shared wall (edge
 * touching) is fine; only a real interior overlap blocks placement.
 */
export function rectHasRoomCollision(
  plan: Floorplan,
  rect: { x: number; y: number; width: number; height: number },
): boolean {
  for (const room of plan.rooms) {
    const overlapX = Math.min(rect.x + rect.width, room.x + room.width) - Math.max(rect.x, room.x)
    const overlapY = Math.min(rect.y + rect.height, room.y + room.height) - Math.max(rect.y, room.y)
    if (overlapX > 2 && overlapY > 2) return true
  }
  return false
}

export function deleteObject(source: Floorplan, kind: string, id: string): Floorplan {
  const plan = cloneFloorplan(source)
  if (kind === 'comment') {
    plan.comments = plan.comments.filter((comment) => comment.id !== id)
    return touch(plan)
  }
  if (kind === 'door') {
    plan.doors = plan.doors.filter((door) => door.id !== id)
    return touch(plan)
  }
  if (kind === 'window') {
    plan.windows = plan.windows.filter((window) => window.id !== id)
    return touch(plan)
  }
  if (kind === 'furniture') {
    plan.furniture = plan.furniture.filter((furniture) => furniture.id !== id)
    return touch(plan)
  }
  if (kind === 'smart_node') {
    plan.smart.nodes = plan.smart.nodes.filter((node) => node.id !== id)
    plan.smart.edges = plan.smart.edges.filter(
      (edge) => edge.fromNodeId !== id && edge.toNodeId !== id,
    )
    return touch(plan)
  }
  if (kind === 'smart_edge') {
    plan.smart.edges = plan.smart.edges.filter((edge) => edge.id !== id)
    return touch(plan)
  }
  if (kind === 'wall') {
    deleteWallWithDependants(plan, id)
    return touch(plan)
  }
  if (kind === 'room') {
    const room = plan.rooms.find((candidate) => candidate.id === id)
    if (!room) return touch(plan)
    // A wall shared with a neighbouring room belongs to both: only tear it
    // down when nobody else still uses it, otherwise the neighbour would be
    // left with a hole where their wall used to be.
    const neighbours = plan.rooms.filter((candidate) => candidate.id !== id)
    for (const wallId of room.wallIds) {
      if (neighbours.some((candidate) => candidate.wallIds.includes(wallId))) {
        plan.furniture = plan.furniture.map((furniture) =>
          furniture.wallId === wallId ? { ...furniture, wallId: null } : furniture,
        )
        continue
      }
      deleteWallWithDependants(plan, wallId)
    }
    plan.rooms = plan.rooms.filter((candidate) => candidate.id !== id)
    plan.furniture = plan.furniture.filter((furniture) => furniture.roomId !== id)
    const removedNodes = plan.smart.nodes.filter((node) => node.roomId === id).map((node) => node.id)
    plan.smart.nodes = plan.smart.nodes.filter((node) => node.roomId !== id)
    plan.smart.edges = plan.smart.edges.filter(
      (edge) => !removedNodes.includes(edge.fromNodeId) && !removedNodes.includes(edge.toNodeId),
    )
    return touch(plan)
  }
  return touch(plan)
}

/** 删除墙体时，级联删除挂载在墙体上的门与窗。 */
function deleteWallWithDependants(plan: Floorplan, wallId: string): void {
  plan.walls = plan.walls.filter((wall) => wall.id !== wallId)
  plan.doors = plan.doors.filter((door) => !openingBelongsToWall(door, wallId))
  plan.windows = plan.windows.filter((window) => !openingBelongsToWall(window, wallId))
  plan.rooms = plan.rooms.map((room) => ({
    ...room,
    wallIds: room.wallIds.filter((id) => id !== wallId),
  }))
  plan.furniture = plan.furniture.map((furniture) =>
    furniture.wallId === wallId ? { ...furniture, wallId: null } : furniture,
  )
}

export function renameRoom(source: Floorplan, roomId: string, name: string): Floorplan {
  const trimmed = name.trim()
  if (!trimmed) throw new FloorplanOperationError('ROOM_NAME_REQUIRED', '房间名称不能为空')
  const plan = cloneFloorplan(source)
  const room = plan.rooms.find((candidate) => candidate.id === roomId)
  if (!room) throw new FloorplanOperationError('ROOM_NOT_FOUND', '房间不存在')
  room.name = trimmed.slice(0, 24)
  return touch(plan)
}

export function recolorRoom(source: Floorplan, roomId: string, color: string): Floorplan {
  const plan = cloneFloorplan(source)
  const room = plan.rooms.find((candidate) => candidate.id === roomId)
  if (!room) throw new FloorplanOperationError('ROOM_NOT_FOUND', '房间不存在')
  room.color = color
  return touch(plan)
}

export function updateComment(source: Floorplan, commentId: string, text: string): Floorplan {
  const plan = cloneFloorplan(source)
  const comment = plan.comments.find((candidate) => candidate.id === commentId)
  if (!comment) throw new FloorplanOperationError('COMMENT_NOT_FOUND', '留言不存在')
  comment.text = text.trim().slice(0, 80) || '现场备注'
  return touch(plan)
}

export function updateDoor(source: Floorplan, doorId: string, patch: { swing?: 'left' | 'right' }): Floorplan {
  const plan = cloneFloorplan(source)
  const door = plan.doors.find((candidate) => candidate.id === doorId)
  if (!door) throw new FloorplanOperationError('DOOR_NOT_FOUND', '门不存在')
  if (patch.swing) door.swing = patch.swing
  return touch(plan)
}

export function describeHit(plan: Floorplan, kind: string, id: string): string | null {
  if (kind === 'room') {
    const room = plan.rooms.find((candidate) => candidate.id === id)
    return room ? `${room.name} · ${roomAreaM2(room).toFixed(1)} m²` : null
  }
  if (kind === 'wall') {
    const wall = plan.walls.find((candidate) => candidate.id === id)
    return wall ? `墙体 · ${(wallLength(wall) / 100).toFixed(2)} m` : null
  }
  if (kind === 'door') return '门 · 90 cm'
  if (kind === 'window') return '窗 · 120 cm'
  if (kind === 'furniture') {
    const furniture = plan.furniture.find((candidate) => candidate.id === id)
    return furniture ? `${furniture.name} · ${furniture.width}×${furniture.height} cm` : null
  }
  if (kind === 'comment') {
    return plan.comments.find((candidate) => candidate.id === id)?.text ?? null
  }
  return null
}

export function getDraftRect(start: Point, end: Point, snap: number) {
  const rect = normalizeRect(snapPoint(start, snap), snapPoint(end, snap))
  return { ...rect, areaM2: roomAreaM2(rect) }
}
