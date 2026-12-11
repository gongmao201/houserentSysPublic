import type { Floorplan, Furniture, FurnitureType, Point, Room, Wall } from '@/types'
import { distance, projectPointToSegment } from './geometry'
import {
  furnitureAABB,
  furnitureSpec,
  pointInFurniture,
  resolveRoomFunction,
  roomAtPoint,
  ROOM_FUNCTION_LABEL,
} from './furniture'

export type PlacementTone = 'good' | 'warn' | 'bad'

export interface PlacementAdvice {
  tone: PlacementTone
  /** 画布上的一行短提示，例如「床头靠墙 ✓」。 */
  pill: string
  /** 家具面板里的完整建议。 */
  detail: string
  /** 建议的旋转角（90 的整数倍），与当前不同时可一键校正。 */
  suggestedRotation?: number
}

/** 家具正面朝向：与 3D 转换器一致，局部 +Z（图纸 +Y）为正面。 */
export function frontVector(rotation: number): Point {
  const radians = (normalize(rotation) * Math.PI) / 180
  return { x: -Math.sin(radians), y: Math.cos(radians) }
}

export function backVector(rotation: number): Point {
  const front = frontVector(rotation)
  return { x: -front.x, y: -front.y }
}

function normalize(rotation: number): number {
  return ((Math.round(rotation) % 360) + 360) % 360
}

const COMPASS: Array<{ label: string; vector: Point }> = [
  { label: '南', vector: { x: 0, y: 1 } },
  { label: '西南', vector: { x: -0.707, y: 0.707 } },
  { label: '西', vector: { x: -1, y: 0 } },
  { label: '西北', vector: { x: -0.707, y: -0.707 } },
  { label: '北', vector: { x: 0, y: -1 } },
  { label: '东北', vector: { x: 0.707, y: -0.707 } },
  { label: '东', vector: { x: 1, y: 0 } },
  { label: '东南', vector: { x: 0.707, y: 0.707 } },
]

/** 罗盘方位，图纸上方为北。 */
export function orientationLabel(rotation: number): string {
  const front = frontVector(rotation)
  let best = COMPASS[0]
  let bestDot = -Infinity
  for (const entry of COMPASS) {
    const dot = front.x * entry.vector.x + front.y * entry.vector.y
    if (dot > bestDot) {
      bestDot = dot
      best = entry
    }
  }
  return `朝${best.label}`
}

/** 让家具正面指向 to 需要的旋转角。 */
export function rotationFacing(from: Point, to: Point): number {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (Math.hypot(dx, dy) < 1e-6) return 0
  const degrees = (Math.atan2(-dx, dy) * 180) / Math.PI
  return normalize(Math.round(degrees / 15) * 15)
}

/** 点到最近墙体表面的距离（cm），墙体按中心线 + 厚度的一半计算。 */
export function wallFaceGap(walls: Wall[], point: Point): number {
  let best = Number.POSITIVE_INFINITY
  for (const wall of walls) {
    const projection = projectPointToSegment(point, wall.start, wall.end)
    const half = (wall.thickness ?? 10) / 2
    best = Math.min(best, Math.max(0, projection.distance - half))
  }
  return best
}

function inRoom(point: Point, room: Room, margin = 0): boolean {
  return (
    point.x >= room.x + margin &&
    point.x <= room.x + room.width - margin &&
    point.y >= room.y + margin &&
    point.y <= room.y + room.height - margin
  )
}

function rectOf(type: FurnitureType, point: Point, rotation: number): Furniture {
  const spec = furnitureSpec(type)
  return {
    id: 'probe',
    type,
    name: spec.label,
    x: point.x,
    y: point.y,
    width: spec.width,
    height: spec.depth,
    rotation: normalize(rotation),
    color: spec.color,
    roomId: null,
    wallId: null,
  }
}

/** 靠墙优先的家具：背面应贴墙或至少靠住墙体。 */
const BACK_TO_WALL: Record<string, { strict: boolean; label: string }> = {
  bed: { strict: false, label: '床头' },
  sofa: { strict: false, label: '沙发背' },
  tv: { strict: true, label: '电视背面' },
  wardrobe: { strict: true, label: '衣柜背面' },
  sink: { strict: true, label: '洗手台背面' },
  toilet: { strict: true, label: '马桶水箱' },
  stove: { strict: false, label: '灶台背面' },
  fridge: { strict: false, label: '冰箱背面' },
  nightstand: { strict: false, label: '床头柜背面' },
  desk: { strict: false, label: '书桌背面' },
}

const FACE_COMPANION: Partial<Record<FurnitureType, { peers: FurnitureType[]; label: string; inverse?: boolean }>> = {
  tv: { peers: ['sofa'], label: '电视', inverse: false },
  sofa: { peers: ['tv'], label: '沙发', inverse: true },
  chair: { peers: ['table', 'desk'], label: '椅子', inverse: true },
}

function bestWallRotation(
  plan: Pick<Floorplan, 'walls' | 'furniture' | 'rooms'>,
  type: FurnitureType,
  point: Point,
  room: Room,
  current: number,
): number | undefined {
  const spec = furnitureSpec(type)
  const roomFurniture = plan.furniture.filter((item) => item.roomId === room.id)
  let bestRotation: number | undefined
  let bestScore = Number.POSITIVE_INFINITY
  for (const rotation of [0, 90, 180, 270]) {
    const back = backVector(rotation)
    const backPoint = { x: point.x + back.x * (spec.depth / 2), y: point.y + back.y * (spec.depth / 2) }
    const gap = wallFaceGap(plan.walls, backPoint)
    const front = frontVector(rotation)
    const frontPoint = { x: point.x + front.x * (spec.depth / 2 + 55), y: point.y + front.y * (spec.depth / 2 + 55) }
    const blocked =
      !inRoom(frontPoint, room, -4) ||
      roomFurniture.some((item) => pointInFurniture(frontPoint, item, -6))
    const score = gap * 1.2 + (blocked ? 220 : 0) + (Math.abs(rotation - normalize(current)) > 180 ? 8 : 0)
    if (score < bestScore) {
      bestScore = score
      bestRotation = rotation
    }
  }
  const normalized = normalize(current)
  return bestRotation !== undefined && normalize(bestRotation) !== normalized ? normalize(bestRotation) : undefined
}

/**
 * 放置家具时的朝向与落位判断：
 * 1) 是否落在房间里、房间功能是否合适；
 * 2) 床头 / 沙发背 / 壁挂家具是否靠墙；
 * 3) 正面是否有墙体或其它家具挡住动线；
 * 4) 电视与沙发、椅子与桌面的成组关系。
 */
export function evaluateFurniturePlacement(
  plan: Pick<Floorplan, 'rooms' | 'walls' | 'furniture'>,
  input: { type: FurnitureType; point: Point; rotation: number; id?: string },
): PlacementAdvice {
  const spec = furnitureSpec(input.type)
  const room = roomAtPoint(plan, input.point)
  if (!room) {
    return {
      tone: 'bad',
      pill: '先放进房间',
      detail: '家具要落在房间范围内，落进走廊或图纸空白处不会生效。',
    }
  }
  const rotation = normalize(input.rotation)
  const front = frontVector(rotation)
  const back = backVector(rotation)
  const backPoint = {
    x: input.point.x + back.x * (spec.depth / 2),
    y: input.point.y + back.y * (spec.depth / 2),
  }
  const frontPoint = {
    x: input.point.x + front.x * (spec.depth / 2 + 55),
    y: input.point.y + front.y * (spec.depth / 2 + 55),
  }
  const roomFurniture = plan.furniture.filter((item) => item.id !== input.id)
  const frontBlocked =
    !inRoom(frontPoint, room, -4) || roomFurniture.some((item) => pointInFurniture(frontPoint, item, -6))
  const gap = wallFaceGap(plan.walls, backPoint)
  const functionLabel = ROOM_FUNCTION_LABEL[resolveRoomFunction(room)]

  // 房间功能不匹配属于软提示，不阻断落位。
  if (
    spec.allowedRoomFunctions.length &&
    resolveRoomFunction(room) !== 'other' &&
    !spec.allowedRoomFunctions.includes(resolveRoomFunction(room))
  ) {
    const better = spec.preferredRoomFunctions
      .map((fn) => ROOM_FUNCTION_LABEL[fn])
      .filter(Boolean)
      .slice(0, 2)
      .join(' / ')
    return {
      tone: 'warn',
      pill: `${functionLabel}里放${spec.shortLabel}？`,
      detail: `${spec.label}一般放在${better || '更合适的空间'}。确认要放在${functionLabel}，可以直接落位。`,
      suggestedRotation: bestWallRotation(plan, input.type, input.point, room, rotation),
    }
  }

  const companion = FACE_COMPANION[input.type]
  if (companion) {
    const peers = roomFurniture.filter((item) => companion.peers.includes(item.type))
    const nearest = peers
      .map((item) => ({ item, gap: distance(input.point, { x: item.x, y: item.y }) }))
      .sort((a, b) => a.gap - b.gap)[0]
    if (nearest && nearest.gap <= 420) {
      const target = { x: nearest.item.x, y: nearest.item.y }
      const toward = { x: target.x - input.point.x, y: target.y - input.point.y }
      const length = Math.hypot(toward.x, toward.y) || 1
      const dot = (front.x * toward.x + front.y * toward.y) / length
      const facing = rotationFacing(input.point, target)
      if (dot >= 0.55) {
        const meters = (nearest.gap / 100).toFixed(1)
        return {
          tone: 'good',
          pill: `${companion.label}正对${furnitureSpec(nearest.item.type).shortLabel} ✓`,
          detail: `${orientationLabel(rotation)}，与${furnitureSpec(nearest.item.type).shortLabel}相距 ${meters} m，视线关系正确。`,
        }
      }
      return {
        tone: 'warn',
        pill: dot < -0.3 ? `背对${furnitureSpec(nearest.item.type).shortLabel}` : `斜对${furnitureSpec(nearest.item.type).shortLabel}`,
        detail: `${orientationLabel(rotation)}，和${furnitureSpec(nearest.item.type).shortLabel}没对上。转 ${facing}° 可正对。`,
        suggestedRotation: facing,
      }
    }
  }

  const wallRule = BACK_TO_WALL[input.type]
  if (wallRule) {
    const limit = wallRule.strict ? 32 : 48
    if (gap > limit + 40) {
      const suggestion = bestWallRotation(plan, input.type, input.point, room, rotation)
      return {
        tone: 'bad',
        pill: `${wallRule.label}悬空`,
        detail: `${wallRule.label}离墙 ${Math.round(gap)} cm，${wallRule.strict ? '这类家具必须靠墙才放得稳' : '看起来会悬在房间中间'}。${
          suggestion !== undefined ? `转 ${suggestion}° 可让背面贴墙。` : '把它拖到墙边再放。'
        }`,
        suggestedRotation: suggestion,
      }
    }
    if (gap > limit) {
      const suggestion = bestWallRotation(plan, input.type, input.point, room, rotation)
      return {
        tone: 'warn',
        pill: `${wallRule.label}离墙 ${Math.round(gap)} cm`,
        detail: `${wallRule.label}还没贴住墙，${suggestion !== undefined ? `转 ${suggestion}° 或往墙边挪一点更自然。` : '往墙边挪一点更自然。'}`,
        suggestedRotation: suggestion,
      }
    }
  }

  if (frontBlocked) {
    const suggestion = bestWallRotation(plan, input.type, input.point, room, rotation)
    return {
      tone: 'warn',
      pill: '正面被挡住',
      detail: `正面 55 cm 内是墙体或其它家具，${spec.shortLabel}用起来会别扭。${
        suggestion !== undefined ? `转 ${suggestion}° 能让正面朝开阔处。` : '换个位置或转个方向。'
      }`,
      suggestedRotation: suggestion,
    }
  }

  if (wallRule && gap <= (wallRule.strict ? 32 : 22)) {
    return {
      tone: 'good',
      pill: `${wallRule.label}靠墙 ✓`,
      detail: `${wallRule.label}贴住墙体，${orientationLabel(rotation)}，正面动线开阔。`,
    }
  }

  return {
    tone: 'good',
    pill: `正面开阔 · ${orientationLabel(rotation)}`,
    detail: `${spec.label}落在${functionLabel}内，${orientationLabel(rotation)}，正面 55 cm 内没有遮挡。`,
  }
}

/**
 * 贴墙吸附：背面离墙 45 cm 内时，把家具沿背向平移到墙面，保留当前旋转。
 * 这一步是「放上去就好看」的关键，避免用户反复微调。
 */
export function snapFurnitureAgainstWall(
  plan: Pick<Floorplan, 'walls' | 'rooms'>,
  type: FurnitureType,
  point: Point,
  rotation: number,
): Point {
  const spec = furnitureSpec(type)
  const back = backVector(rotation)
  const backPoint = { x: point.x + back.x * (spec.depth / 2), y: point.y + back.y * (spec.depth / 2) }
  let best: { gap: number; direction: Point } | null = null
  for (const wall of plan.walls) {
    const projection = projectPointToSegment(backPoint, wall.start, wall.end)
    const half = (wall.thickness ?? 10) / 2
    const gap = Math.max(0, projection.distance - half)
    if (!best || gap < best.gap) {
      const direction = {
        x: projection.point.x - backPoint.x,
        y: projection.point.y - backPoint.y,
      }
      const length = Math.hypot(direction.x, direction.y)
      best = {
        gap,
        direction: length < 1e-6 ? { x: 0, y: 0 } : { x: direction.x / length, y: direction.y / length },
      }
    }
  }
  if (!best || best.gap > 45) return point
  const shift = Math.max(0, best.gap - 1.5)
  return {
    x: Math.round((point.x + best.direction.x * shift) * 10) / 10,
    y: Math.round((point.y + best.direction.y * shift) * 10) / 10,
  }
}
