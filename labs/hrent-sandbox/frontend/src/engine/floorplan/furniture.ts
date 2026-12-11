import type { Furniture, FurnitureType, Point, Room, RoomFunction, Wall } from '@/types'
import { projectPointToSegment } from './geometry'

export interface FurnitureSpec {
  type: FurnitureType
  label: string
  shortLabel: string
  /** 沿局部 X 轴的默认宽度（cm）。 */
  width: number
  /** 沿局部 Z / 图纸 Y 轴的默认深度（cm）。 */
  depth: number
  /** 3D 高度（cm），用于转换器。 */
  height3d: number
  color: string
  mount: 'floor' | 'wall'
  /** 允许放置的空间；空数组表示不限制。 */
  allowedRoomFunctions: RoomFunction[]
  /** 优先匹配的空间，用于提示而非硬阻断。 */
  preferredRoomFunctions: RoomFunction[]
  icon: string
}

export const ROOM_FUNCTION_LABEL: Record<RoomFunction, string> = {
  living: '大厅 / 客厅',
  bedroom: '卧室',
  kitchen: '厨房',
  toilet: '厕所',
  bathroom: '浴室',
  corridor: '走廊',
  balcony: '阳台',
  study: '书房',
  other: '未标注',
}

export const FURNITURE_CATALOG: FurnitureSpec[] = [
  {
    type: 'bed',
    label: '双人床',
    shortLabel: '床',
    width: 150,
    depth: 200,
    height3d: 48,
    color: '#C9B9A0',
    mount: 'floor',
    allowedRoomFunctions: ['bedroom'],
    preferredRoomFunctions: ['bedroom'],
    icon: 'bed',
  },
  {
    type: 'sofa',
    label: '三人沙发',
    shortLabel: '沙发',
    width: 180,
    depth: 82,
    height3d: 78,
    color: '#9EAE9D',
    mount: 'floor',
    allowedRoomFunctions: ['living', 'bedroom', 'study'],
    preferredRoomFunctions: ['living'],
    icon: 'sofa',
  },
  {
    type: 'tv',
    label: '电视',
    shortLabel: '电视',
    width: 120,
    depth: 28,
    height3d: 118,
    color: '#37423D',
    mount: 'wall',
    allowedRoomFunctions: ['living', 'bedroom', 'study'],
    preferredRoomFunctions: ['living', 'bedroom'],
    icon: 'tv',
  },
  {
    type: 'nightstand',
    label: '床头柜',
    shortLabel: '床头柜',
    width: 45,
    depth: 40,
    height3d: 52,
    color: '#B79B78',
    mount: 'floor',
    allowedRoomFunctions: ['bedroom'],
    preferredRoomFunctions: ['bedroom'],
    icon: 'table',
  },
  {
    type: 'table',
    label: '餐桌 / 书桌',
    shortLabel: '桌子',
    width: 120,
    depth: 70,
    height3d: 74,
    color: '#B49978',
    mount: 'floor',
    allowedRoomFunctions: ['living', 'bedroom', 'study', 'kitchen'],
    preferredRoomFunctions: ['living', 'study'],
    icon: 'table',
  },
  {
    type: 'stove',
    label: '灶台',
    shortLabel: '灶台',
    width: 60,
    depth: 60,
    height3d: 86,
    color: '#727A76',
    mount: 'floor',
    allowedRoomFunctions: ['kitchen'],
    preferredRoomFunctions: ['kitchen'],
    icon: 'stove',
  },
  {
    type: 'sink',
    label: '洗手台',
    shortLabel: '洗手台',
    width: 80,
    depth: 50,
    height3d: 82,
    color: '#D9DEDB',
    mount: 'wall',
    allowedRoomFunctions: ['bathroom', 'toilet', 'kitchen'],
    preferredRoomFunctions: ['bathroom', 'toilet'],
    icon: 'sink',
  },
  {
    type: 'toilet',
    label: '马桶',
    shortLabel: '马桶',
    width: 68,
    depth: 48,
    height3d: 74,
    color: '#E8E8E2',
    mount: 'floor',
    allowedRoomFunctions: ['toilet', 'bathroom'],
    preferredRoomFunctions: ['toilet'],
    icon: 'toilet',
  },
  {
    type: 'shower',
    label: '淋浴间',
    shortLabel: '淋浴',
    width: 90,
    depth: 90,
    height3d: 210,
    color: '#B9CDD0',
    mount: 'floor',
    allowedRoomFunctions: ['bathroom', 'toilet'],
    preferredRoomFunctions: ['bathroom'],
    icon: 'shower',
  },
  {
    type: 'fridge',
    label: '冰箱',
    shortLabel: '冰箱',
    width: 70,
    depth: 70,
    height3d: 180,
    color: '#D2D7D4',
    mount: 'floor',
    allowedRoomFunctions: ['kitchen', 'living'],
    preferredRoomFunctions: ['kitchen'],
    icon: 'fridge',
  },
  {
    type: 'wardrobe',
    label: '衣柜',
    shortLabel: '衣柜',
    width: 120,
    depth: 60,
    height3d: 220,
    color: '#BBA98F',
    mount: 'wall',
    allowedRoomFunctions: ['bedroom', 'study'],
    preferredRoomFunctions: ['bedroom'],
    icon: 'wardrobe',
  },
  {
    type: 'washing_machine',
    label: '洗衣机',
    shortLabel: '洗衣机',
    width: 60,
    depth: 60,
    height3d: 86,
    color: '#D6D9D5',
    mount: 'floor',
    allowedRoomFunctions: ['bathroom', 'toilet', 'kitchen', 'balcony'],
    preferredRoomFunctions: ['bathroom', 'balcony'],
    icon: 'washer',
  },
  {
    type: 'desk',
    label: '书桌',
    shortLabel: '书桌',
    width: 100,
    depth: 55,
    height3d: 74,
    color: '#B49A7B',
    mount: 'floor',
    allowedRoomFunctions: ['bedroom', 'study'],
    preferredRoomFunctions: ['study', 'bedroom'],
    icon: 'table',
  },
  {
    type: 'chair',
    label: '椅子',
    shortLabel: '椅子',
    width: 46,
    depth: 48,
    height3d: 82,
    color: '#9F8B72',
    mount: 'floor',
    allowedRoomFunctions: ['living', 'bedroom', 'study', 'kitchen'],
    preferredRoomFunctions: ['study', 'living'],
    icon: 'chair',
  },
  {
    type: 'lamp',
    label: '落地灯 / 台灯',
    shortLabel: '灯具',
    width: 40,
    depth: 35,
    height3d: 150,
    color: '#D7B36A',
    mount: 'floor',
    allowedRoomFunctions: ['living', 'bedroom', 'study', 'toilet', 'bathroom'],
    preferredRoomFunctions: ['bedroom', 'living'],
    icon: 'lamp',
  },
]

const SPEC_BY_TYPE = new Map(FURNITURE_CATALOG.map((spec) => [spec.type, spec]))

export function furnitureSpec(type: FurnitureType): FurnitureSpec {
  return SPEC_BY_TYPE.get(type) ?? FURNITURE_CATALOG[0]
}

export function normalizeRotation(rotation: number): number {
  const normalized = ((Math.round(rotation) % 360) + 360) % 360
  return normalized
}

export function inferRoomFunction(name: string): RoomFunction {
  if (/厨|灶|餐/.test(name)) return 'kitchen'
  if (/浴|淋浴/.test(name)) return 'bathroom'
  if (/厕|卫|洗手/.test(name)) return 'toilet'
  if (/卧|主卧|次卧|榻/.test(name)) return 'bedroom'
  if (/客|厅|起居/.test(name)) return 'living'
  if (/走廊|过道|玄关/.test(name)) return 'corridor'
  if (/阳台|露台/.test(name)) return 'balcony'
  if (/书|工作/.test(name)) return 'study'
  return 'other'
}

export function resolveRoomFunction(room: Room): RoomFunction {
  return room.functionType ?? inferRoomFunction(room.name)
}

export function roomAtPoint(plan: { rooms: Room[] }, point: Point): Room | null {
  for (let index = plan.rooms.length - 1; index >= 0; index -= 1) {
    const room = plan.rooms[index]
    if (point.x >= room.x && point.x <= room.x + room.width && point.y >= room.y && point.y <= room.y + room.height) {
      return room
    }
  }
  return null
}

/** 返回旋转后的轴对齐包围盒（AABB）。 */
export function furnitureAABB(furniture: Furniture): { x: number; y: number; width: number; height: number } {
  const radians = (normalizeRotation(furniture.rotation) * Math.PI) / 180
  const cos = Math.abs(Math.cos(radians))
  const sin = Math.abs(Math.sin(radians))
  const width = furniture.width * cos + furniture.height * sin
  const height = furniture.width * sin + furniture.height * cos
  return {
    x: furniture.x - width / 2,
    y: furniture.y - height / 2,
    width,
    height,
  }
}

/** 点是否落在旋转后的家具矩形内（用于命中检测）。 */
export function pointInFurniture(point: Point, furniture: Furniture, padding = 0): boolean {
  const radians = (-normalizeRotation(furniture.rotation) * Math.PI) / 180
  const dx = point.x - furniture.x
  const dy = point.y - furniture.y
  const localX = dx * Math.cos(radians) - dy * Math.sin(radians)
  const localY = dx * Math.sin(radians) + dy * Math.cos(radians)
  return (
    Math.abs(localX) <= furniture.width / 2 + padding &&
    Math.abs(localY) <= furniture.height / 2 + padding
  )
}

export function furnitureCorners(furniture: Furniture): Point[] {
  const radians = (normalizeRotation(furniture.rotation) * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const hw = furniture.width / 2
  const hh = furniture.height / 2
  return [
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ].map((corner) => ({
    x: furniture.x + corner.x * cos - corner.y * sin,
    y: furniture.y + corner.x * sin + corner.y * cos,
  }))
}

export function aabbIntersectionRatio(a: Furniture, b: Furniture): number {
  const first = furnitureAABB(a)
  const second = furnitureAABB(b)
  const overlapWidth = Math.max(0, Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x))
  const overlapHeight = Math.max(0, Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y))
  const overlapArea = overlapWidth * overlapHeight
  const smaller = Math.min(first.width * first.height, second.width * second.height)
  return smaller > 0 ? overlapArea / smaller : 0
}

export function nearestRoomId(rooms: Room[], point: Point): string | null {
  return roomAtPoint({ rooms }, point)?.id ?? null
}

/** 找到距离家具中心最近的墙，超过 maxDistance 返回 null。 */
export function nearestWallId(walls: Wall[], point: Point, maxDistance = 90): string | null {
  let best: { id: string; distance: number } | null = null
  for (const wall of walls) {
    const projection = projectPointToSegment(point, wall.start, wall.end)
    if (projection.distance <= maxDistance && (!best || projection.distance < best.distance)) {
      best = { id: wall.id, distance: projection.distance }
    }
  }
  return best?.id ?? null
}

export function furnitureDisplayName(furniture: Furniture): string {
  return furniture.name || furnitureSpec(furniture.type).label
}

export function createFurniture(
  type: FurnitureType,
  id: string,
  point: Point,
  rotation: number,
  rooms: Room[],
  walls: Wall[],
): Furniture {
  const spec = furnitureSpec(type)
  return {
    id,
    type,
    name: spec.label,
    x: point.x,
    y: point.y,
    width: spec.width,
    height: spec.depth,
    rotation: normalizeRotation(rotation),
    color: spec.color,
    roomId: nearestRoomId(rooms, point),
    wallId: spec.mount === 'wall' ? nearestWallId(walls, point, 120) : null,
  }
}
