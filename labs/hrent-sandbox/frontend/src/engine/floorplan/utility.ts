import type {
  Door,
  Floorplan,
  Point,
  Room,
  UtilityNetwork,
  UtilityPoint,
  UtilityPointKind,
  UtilityRoute,
  UtilityRouteKind,
  UtilityStatus,
  Wall,
} from '@/types'

export const UTILITY_SNAP_CM = 50
export const UTILITY_WALL_CLEARANCE_CM = 12
export const UTILITY_MAX_AUTO_LINK_CM = 600

export const UTILITY_POINT_META: Record<
  UtilityPointKind,
  { label: string; routeKind: UtilityRouteKind; color: string; icon: string }
> = {
  water_in: { label: '给水', routeKind: 'water', color: 'var(--pipe-water)', icon: 'waterPipe' },
  water_out: { label: '排水', routeKind: 'drain', color: 'var(--pipe-drain)', icon: 'drainPipe' },
  electric: { label: '电', routeKind: 'electric', color: 'var(--pipe-electric)', icon: 'electricCable' },
  gas: { label: '燃气', routeKind: 'gas', color: 'var(--pipe-gas)', icon: 'gasPipe' },
}

export const UTILITY_ROUTE_META: Record<
  UtilityRouteKind,
  { label: string; color: string; glow: string }
> = {
  water: { label: '给水管', color: 'var(--pipe-water)', glow: 'var(--pipe-water-glow)' },
  drain: { label: '排水管', color: 'var(--pipe-drain)', glow: 'var(--pipe-water-glow)' },
  electric: { label: '电缆', color: 'var(--pipe-electric)', glow: 'var(--pipe-electric-glow)' },
  gas: { label: '燃气管', color: 'var(--pipe-gas)', glow: 'var(--pipe-electric-glow)' },
}

type Axis = 'horizontal' | 'vertical'
interface Rect {
  x: number
  y: number
  width: number
  height: number
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function snapUtilityCoordinate(value: number, snap = UTILITY_SNAP_CM): number {
  return Math.round(value / snap) * snap
}

export function snapUtilityPoint(point: Point, snap = UTILITY_SNAP_CM): Point {
  return { x: snapUtilityCoordinate(point.x, snap), y: snapUtilityCoordinate(point.y, snap) }
}

function distanceToSegment(point: Point, start: Point, end: Point): number {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const lengthSquared = dx * dx + dy * dy
  if (lengthSquared === 0) return Math.hypot(point.x - start.x, point.y - start.y)
  const t = clamp(((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared, 0, 1)
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy))
}

export function pointInWallBody(point: Point, wall: Wall): boolean {
  return (
    distanceToSegment(point, wall.start, wall.end) <= Math.max(wall.thickness, 10) / 2 + 2
  )
}

export function pointIsClearOfWalls(point: Point, walls: Wall[]): boolean {
  return !walls.some((wall) => pointInWallBody(point, wall))
}

export function roomAtPoint(rooms: Room[], point: Point): Room | null {
  return (
    rooms.find(
      (room) =>
        point.x >= room.x &&
        point.x <= room.x + room.width &&
        point.y >= room.y &&
        point.y <= room.y + room.height,
    ) ?? null
  )
}

function wallAxis(wall: Wall): Axis {
  return Math.abs(wall.start.x - wall.end.x) >= Math.abs(wall.start.y - wall.end.y)
    ? 'horizontal'
    : 'vertical'
}

function doorRect(wall: Wall, door: Door, clearance = UTILITY_WALL_CLEARANCE_CM): Rect {
  const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) || 1
  const t = clamp(door.offset / length, 0, 1)
  const cx = wall.start.x + (wall.end.x - wall.start.x) * t
  const cy = wall.start.y + (wall.end.y - wall.start.y) * t
  const halfWidth = Math.max(door.width, 20) / 2 + clearance
  const halfDepth = Math.max(wall.thickness, 10) / 2 + clearance
  if (wallAxis(wall) === 'horizontal') {
    return { x: cx - halfWidth, y: cy - halfDepth, width: halfWidth * 2, height: halfDepth * 2 }
  }
  return { x: cx - halfDepth, y: cy - halfWidth, width: halfDepth * 2, height: halfWidth * 2 }
}

/** Liang–Barsky: whether an axis-aligned segment enters the rect. */
function segmentIntersectsRect(a: Point, b: Point, rect: Rect): boolean {
  const dx = b.x - a.x
  const dy = b.y - a.y
  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
    return a.x >= rect.x && a.x <= rect.x + rect.width && a.y >= rect.y && a.y <= rect.y + rect.height
  }
  const p = [-dx, dx, -dy, dy]
  const q = [a.x - rect.x, rect.x + rect.width - a.x, a.y - rect.y, rect.y + rect.height - a.y]
  let t0 = 0
  let t1 = 1
  for (let index = 0; index < 4; index += 1) {
    if (p[index] === 0) {
      if (q[index] < 0) return false
      continue
    }
    const t = q[index] / p[index]
    if (p[index] < 0) t0 = Math.max(t0, t)
    else t1 = Math.min(t1, t)
    if (t0 > t1) return false
  }
  return true
}

function pathLength(path: Point[]): number {
  let total = 0
  for (let index = 1; index < path.length; index += 1) {
    total += Math.abs(path[index].x - path[index - 1].x) + Math.abs(path[index].y - path[index - 1].y)
  }
  return total
}

function scorePath(path: Point[], walls: Wall[], doors: Door[]): number {
  // 长度优先，折点只做 10 分/个的轻量惩罚：没有障碍时仍选弯更少的 L 形。
  let score = pathLength(path) + Math.max(0, path.length - 2) * 10
  const doorBoxes = doors
    .map((door) => {
      const wall = walls.find((item) => item.id === door.wallId)
      return wall ? doorRect(wall, door) : null
    })
    .filter((box): box is Rect => Boolean(box))
  for (let index = 1; index < path.length; index += 1) {
    const from = path[index - 1]
    const to = path[index]
    for (const box of doorBoxes) {
      if (segmentIntersectsRect(from, to, box)) score += 50000
    }
    for (const wall of walls) {
      const wallBox: Rect = {
        x: Math.min(wall.start.x, wall.end.x) - wall.thickness / 2,
        y: Math.min(wall.start.y, wall.end.y) - wall.thickness / 2,
        width: Math.abs(wall.end.x - wall.start.x) + wall.thickness,
        height: Math.abs(wall.end.y - wall.start.y) + wall.thickness,
      }
      if (segmentIntersectsRect(from, to, wallBox)) score += 900
    }
  }
  return score
}

function candidates(from: Point, to: Point): Point[][] {
  if (Math.abs(from.x - to.x) < 0.01 || Math.abs(from.y - to.y) < 0.01) {
    return [[from, to]]
  }
  const fractions = [0.25, 0.5, 0.75]
  // L 形两份：先横后竖 / 先竖后横。
  const options: Point[][] = [
    [from, { x: to.x, y: from.y }, to],
    [from, { x: from.x, y: to.y }, to],
  ]
  // Z 形六份：在 1/4、1/2、3/4 处折一次，分别提供“横-竖-横”与“竖-横-竖”模板。
  for (const fraction of fractions) {
    const midX = from.x + (to.x - from.x) * fraction
    options.push([from, { x: midX, y: from.y }, { x: midX, y: to.y }, to])
    const midY = from.y + (to.y - from.y) * fraction
    options.push([from, { x: from.x, y: midY }, { x: to.x, y: midY }, to])
  }
  return options
}

/**
 * L/Z 正交走线择优。候选只允许横平竖直；门洞按墙厚 + 12cm 净空扩成矩形，
 * 穿越门洞的候选会被重罚，从而优先绕到门洞外侧。墙体穿越也计惩罚，
 * 保证贴墙布线时优先选择较短且不穿墙的折点。
 */
export function orthoToolRoute(from: Point, to: Point, walls: Wall[], doors: Door[]): Point[] {
  const options = candidates(from, to)
  let best = options[0]
  let bestScore = Number.POSITIVE_INFINITY
  for (const option of options) {
    const score = scorePath(option, walls, doors)
    if (score < bestScore) {
      best = option
      bestScore = score
    }
  }
  return best.map((point) => ({ x: Number(point.x.toFixed(2)), y: Number(point.y.toFixed(2)) }))
}

export function utilityRoutePathLength(path: Point[]): number {
  return pathLength(path)
}

function routeKindForPoint(kind: UtilityPointKind): UtilityRouteKind {
  return UTILITY_POINT_META[kind].routeKind
}

function pointKindMatchesRoute(point: UtilityPoint, routeKind: UtilityRouteKind): boolean {
  if (routeKind === 'water') return point.kind === 'water_in'
  if (routeKind === 'drain') return point.kind === 'water_out'
  return point.kind === routeKind
}

/**
 * 落点后仅在“同类点位、600cm 内、尚未连线”的情况下自动接一根最近管线。
 * 不做全屋自动布线，避免把用户还没确认的点位强行串起来。
 */
export function placeUtilityPoint(
  plan: Floorplan,
  input: { kind: UtilityPointKind; point: Point; id: string; routeId?: string },
): { plan: Floorplan; createdRouteId: string | null; reason?: string } {
  const point = snapUtilityPoint(input.point)
  if (!pointIsClearOfWalls(point, plan.walls)) {
    return { plan, createdRouteId: null, reason: '点位落在墙体里，请移到房间内' }
  }
  const room = roomAtPoint(plan.rooms, point)
  if (!room) return { plan, createdRouteId: null, reason: '点位必须落在房间内' }

  const newPoint: UtilityPoint = {
    id: input.id,
    kind: input.kind,
    roomId: room.id,
    x: point.x,
    y: point.y,
    rotation: 0,
    label: UTILITY_POINT_META[input.kind].label,
  }
  const points = [...plan.utility.points, newPoint]
  const sameKind = points.filter((item) => item.id !== newPoint.id && item.kind === newPoint.kind)
  const connected = new Set(
    plan.utility.routes
      .filter((route) => route.kind === routeKindForPoint(newPoint.kind))
      .flatMap((route) => [route.fromPointId, route.toPointId]),
  )
  const nearest = sameKind
    .filter((item) => !connected.has(item.id))
    .map((item) => ({ item, distance: Math.hypot(item.x - newPoint.x, item.y - newPoint.y) }))
    .filter((entry) => entry.distance <= UTILITY_MAX_AUTO_LINK_CM)
    .sort((left, right) => left.distance - right.distance)[0]

  if (!nearest) {
    return {
      plan: { ...plan, utility: { ...plan.utility, points } },
      createdRouteId: null,
      reason: sameKind.length === 0 ? '已落点，放下一个同类点位会自动接线' : undefined,
    }
  }
  const routeKind = routeKindForPoint(newPoint.kind)
  const createdRouteId = input.routeId ?? `route-${newPoint.kind}-${Date.now()}`
  const route: UtilityRoute = {
    id: createdRouteId,
    kind: routeKind,
    fromPointId: nearest.item.id,
    toPointId: newPoint.id,
    path: orthoToolRoute(
      { x: nearest.item.x, y: nearest.item.y },
      { x: newPoint.x, y: newPoint.y },
      plan.walls,
      plan.doors,
    ),
    status: 'OK',
  }
  return {
    plan: { ...plan, utility: { points, routes: [...plan.utility.routes, route] } },
    createdRouteId,
  }
}

export function updateUtilityPoint(
  plan: Floorplan,
  pointId: string,
  patch: Partial<Pick<UtilityPoint, 'label' | 'rotation'>>,
): Floorplan {
  return {
    ...plan,
    utility: {
      ...plan.utility,
      points: plan.utility.points.map((point) =>
        point.id === pointId ? { ...point, ...patch } : point,
      ),
    },
  }
}

export function updateUtilityRouteStatus(
  plan: Floorplan,
  routeId: string,
  status: UtilityStatus,
): Floorplan {
  return {
    ...plan,
    utility: {
      ...plan.utility,
      routes: plan.utility.routes.map((route) =>
        route.id === routeId ? { ...route, status } : route,
      ),
    },
  }
}

export function deleteUtilityPoint(plan: Floorplan, pointId: string): Floorplan {
  return {
    ...plan,
    utility: {
      points: plan.utility.points.filter((point) => point.id !== pointId),
      routes: plan.utility.routes.filter(
        (route) => route.fromPointId !== pointId && route.toPointId !== pointId,
      ),
    },
  }
}

export function deleteUtilityRoute(plan: Floorplan, routeId: string): Floorplan {
  return {
    ...plan,
    utility: {
      ...plan.utility,
      routes: plan.utility.routes.filter((route) => route.id !== routeId),
    },
  }
}

export function pointForRoute(
  network: UtilityNetwork,
  pointId: string,
): UtilityPoint | undefined {
  return network.points.find((point) => point.id === pointId)
}

export interface UtilityComponent {
  pointIds: string[]
  routeIds: string[]
  roomIds: string[]
  status: UtilityStatus
  hasBroken: boolean
  hasLeak: boolean
}

function worseStatus(left: UtilityStatus, right: UtilityStatus): UtilityStatus {
  if (left === 'BROKEN' || right === 'BROKEN') return 'BROKEN'
  if (left === 'LEAK' || right === 'LEAK') return 'LEAK'
  return 'OK'
}

/** 并查集求同 kind 连通分量；只读 network，不碰渲染层。 */
export function computeUtilityComponents(
  network: UtilityNetwork,
  routeKinds: UtilityRouteKind[],
  pointKinds: UtilityPointKind[],
): UtilityComponent[] {
  const points = network.points.filter((point) => pointKinds.includes(point.kind))
  const pointIds = new Set(points.map((point) => point.id))
  const routes = network.routes.filter(
    (route) =>
      routeKinds.includes(route.kind) &&
      pointIds.has(route.fromPointId) &&
      pointIds.has(route.toPointId),
  )
  const parent = new Map(points.map((point) => [point.id, point.id]))
  const find = (id: string): string => {
    const current = parent.get(id)
    if (!current || current === id) return id
    const root = find(current)
    parent.set(id, root)
    return root
  }
  const union = (left: string, right: string) => {
    const a = find(left)
    const b = find(right)
    if (a !== b) parent.set(a, b)
  }
  for (const route of routes) union(route.fromPointId, route.toPointId)

  const grouped = new Map<string, { points: UtilityPoint[]; routes: UtilityRoute[] }>()
  for (const point of points) {
    const root = find(point.id)
    const entry = grouped.get(root) ?? { points: [], routes: [] }
    entry.points.push(point)
    grouped.set(root, entry)
  }
  for (const route of routes) {
    grouped.get(find(route.fromPointId))?.routes.push(route)
  }
  return [...grouped.values()].map((entry) => ({
    pointIds: entry.points.map((point) => point.id),
    routeIds: entry.routes.map((route) => route.id),
    roomIds: [...new Set(entry.points.map((point) => point.roomId))],
    status: entry.routes.reduce<UtilityStatus>((status, route) => worseStatus(status, route.status), 'OK'),
    hasBroken: entry.routes.some((route) => route.status === 'BROKEN'),
    hasLeak: entry.routes.some((route) => route.status === 'LEAK'),
  }))
}

export type UtilityCoverageKind = 'water' | 'electric' | 'gas'

export interface UtilityKindCoverage {
  kind: UtilityCoverageKind
  label: string
  weight: number
  coveredRooms: number
  totalRooms: number
  ratio: number
  hasIssue: boolean
  componentCount: number
  missingRoomId: string | null
}

export const UTILITY_COVERAGE_WEIGHTS: Record<UtilityCoverageKind, number> = {
  water: 9,
  electric: 8,
  gas: 8,
}

const COVERAGE_FILTERS: Record<
  UtilityCoverageKind,
  { routeKinds: UtilityRouteKind[]; pointKinds: UtilityPointKind[] }
> = {
  water: { routeKinds: ['water', 'drain'], pointKinds: ['water_in', 'water_out'] },
  electric: { routeKinds: ['electric'], pointKinds: ['electric'] },
  gas: { routeKinds: ['gas'], pointKinds: ['gas'] },
}

export function computeUtilityCoverage(plan: Floorplan): UtilityKindCoverage[] {
  const rooms = plan.rooms
  return (Object.keys(UTILITY_COVERAGE_WEIGHTS) as UtilityCoverageKind[]).map((kind) => {
    const filter = COVERAGE_FILTERS[kind]
    const components = computeUtilityComponents(plan.utility, filter.routeKinds, filter.pointKinds)
    const covered = new Set<string>()
    for (const component of components) {
      const usable = component.routeIds.length > 0 && !component.hasBroken
      if (!usable) continue
      for (const roomId of component.roomIds) covered.add(roomId)
    }
    const missing = rooms.find((room) => !covered.has(room.id))
    const hasIssue = components.some((component) => component.hasLeak || component.hasBroken)
    return {
      kind,
      label: kind === 'water' ? '给排水' : kind === 'electric' ? '供电' : '燃气',
      weight: UTILITY_COVERAGE_WEIGHTS[kind],
      coveredRooms: covered.size,
      totalRooms: rooms.length,
      ratio: rooms.length === 0 ? 0 : covered.size / rooms.length,
      hasIssue,
      componentCount: components.filter((component) => component.routeIds.length > 0).length,
      missingRoomId: missing?.id ?? null,
    }
  })
}

export function coverageScore(coverage: UtilityKindCoverage): number {
  if (coverage.totalRooms === 0) return 0
  return coverage.weight * coverage.ratio * (coverage.hasIssue ? 0.65 : 1)
}

export function coverageGapLabel(coverage: UtilityKindCoverage): string {
  if (coverage.totalRooms === 0) return '还没有房间'
  if (coverage.ratio === 0) return `没有可用的${coverage.label}管线`
  if (coverage.ratio < 1) return `${coverage.coveredRooms}/${coverage.totalRooms} 间已连通`
  if (coverage.hasIssue) return '已连通，但存在泄漏或断管'
  return `覆盖 ${coverage.totalRooms} 间房`
}
