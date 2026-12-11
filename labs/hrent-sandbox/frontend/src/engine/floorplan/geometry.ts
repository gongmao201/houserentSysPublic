import type { Floorplan, Opening, Point, Wall, WallProjection } from '@/types'

export const MIN_ROOM_SIZE = 100
export const MIN_OPENING_GAP = 10
export const EPSILON = 1e-6

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function snapValue(value: number, snap: number): number {
  if (snap <= 0) return value
  return Math.round(value / snap) * snap
}

export function snapPoint(point: Point, snap: number): Point {
  return { x: snapValue(point.x, snap), y: snapValue(point.y, snap) }
}

export function clampPointToCanvas(point: Point, plan: Floorplan): Point {
  return {
    x: clamp(point.x, 0, plan.canvas.width),
    y: clamp(point.y, 0, plan.canvas.height),
  }
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

export function wallLength(wall: Wall): number {
  return distance(wall.start, wall.end)
}

export function wallUnit(wall: Wall): Point {
  const length = wallLength(wall)
  if (length < EPSILON) return { x: 1, y: 0 }
  return { x: (wall.end.x - wall.start.x) / length, y: (wall.end.y - wall.start.y) / length }
}

export function wallNormal(wall: Wall): Point {
  const unit = wallUnit(wall)
  return { x: -unit.y, y: unit.x }
}

export function wallAngle(wall: Wall): number {
  return Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x)
}

export function pointAtWallOffset(wall: Wall, offset: number): Point {
  const unit = wallUnit(wall)
  return {
    x: wall.start.x + unit.x * offset,
    y: wall.start.y + unit.y * offset,
  }
}

export function projectPointToSegment(point: Point, start: Point, end: Point): Omit<WallProjection, 'wall'> {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const lengthSquared = dx * dx + dy * dy
  if (lengthSquared < EPSILON) {
    return {
      point: { ...start },
      t: 0,
      offset: 0,
      distance: distance(point, start),
    }
  }
  const rawT = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared
  const t = clamp(rawT, 0, 1)
  const projected = { x: start.x + t * dx, y: start.y + t * dy }
  return {
    point: projected,
    t,
    offset: Math.sqrt(lengthSquared) * t,
    distance: distance(point, projected),
  }
}

export function projectToWall(point: Point, wall: Wall): WallProjection {
  return { ...projectPointToSegment(point, wall.start, wall.end), wall }
}

/** 把开口中心限制在墙体有效区间内，门/窗不会越过墙体端点。 */
export function clampOpeningOffset(offset: number, length: number, width: number): number {
  if (length <= EPSILON) return 0
  const safeWidth = Math.min(width, length)
  const half = safeWidth / 2
  return clamp(offset, half, length - half)
}

export function canAttachOpening(wall: Wall, width: number): boolean {
  return wallLength(wall) >= width + MIN_OPENING_GAP * 2
}

export function openingSpan(wall: Wall, opening: Opening): { start: Point; end: Point; center: Point } {
  const startOffset = clamp(opening.offset - opening.width / 2, 0, wallLength(wall))
  const endOffset = clamp(opening.offset + opening.width / 2, 0, wallLength(wall))
  return {
    start: pointAtWallOffset(wall, startOffset),
    end: pointAtWallOffset(wall, endOffset),
    center: pointAtWallOffset(wall, opening.offset),
  }
}

export function openingBounds(opening: Opening): { minOffset: number; maxOffset: number } {
  return { minOffset: opening.offset - opening.width / 2, maxOffset: opening.offset + opening.width / 2 }
}

export function openingsOverlap(a: Opening, b: Opening, gap = 0): boolean {
  if (a.wallId !== b.wallId) return false
  return (
    a.offset - a.width / 2 < b.offset + b.width / 2 + gap &&
    a.offset + a.width / 2 + gap > b.offset - b.width / 2
  )
}

export function getWallOpenings(plan: Floorplan, wallId: string): Opening[] {
  return [
    ...plan.doors.filter((door) => door.wallId === wallId),
    ...plan.windows.filter((window) => window.wallId === wallId),
  ]
}

export function findNearestWall(
  plan: Floorplan,
  point: Point,
  maxDistance = Number.POSITIVE_INFINITY,
): WallProjection | null {
  let best: WallProjection | null = null
  for (const wall of plan.walls) {
    const projection = projectToWall(point, wall)
    if (projection.distance > maxDistance) continue
    if (!best || projection.distance < best.distance) best = projection
  }
  return best
}

export function normalizeRect(start: Point, end: Point): {
  x: number
  y: number
  width: number
  height: number
} {
  const x = Math.min(start.x, end.x)
  const y = Math.min(start.y, end.y)
  return {
    x,
    y,
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  }
}

export function pointInRect(
  point: Point,
  rect: { x: number; y: number; width: number; height: number },
  padding = 0,
): boolean {
  return (
    point.x >= rect.x - padding &&
    point.x <= rect.x + rect.width + padding &&
    point.y >= rect.y - padding &&
    point.y <= rect.y + rect.height + padding
  )
}

export function polygonArea(points: Point[]): number {
  let area = 0
  for (let i = 0; i < points.length; i += 1) {
    const current = points[i]
    const next = points[(i + 1) % points.length]
    area += current.x * next.y - next.x * current.y
  }
  return Math.abs(area / 2)
}

export function roomAreaM2(room: { width: number; height: number }): number {
  return (room.width * room.height) / 10_000
}

export function formatMeters(cm: number): string {
  return `${(cm / 100).toFixed(2)} m`
}

export function formatArea(room: { width: number; height: number }): string {
  return `${roomAreaM2(room).toFixed(1)} m²`
}
