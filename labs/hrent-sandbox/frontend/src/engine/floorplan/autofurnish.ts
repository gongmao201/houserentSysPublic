import type { Floorplan, Furniture, FurnitureType, Opening, Point, Room } from '@/types'
import { distance, openingSpan, projectPointToSegment } from './geometry'
import { furnitureAABB, furnitureSpec, resolveRoomFunction } from './furniture'

export interface AutoPlacement {
  type: FurnitureType
  x: number
  y: number
  rotation: number
  roomId: string
  reason: string
}

interface Edge {
  side: 'top' | 'right' | 'bottom' | 'left'
  start: Point
  end: Point
  inward: Point
  tangent: Point
  length: number
}

const MIN_GAP = 8
const DOOR_CLEARANCE = 62

function normalizeRotation(rotation: number): number {
  return ((Math.round(rotation / 90) * 90) % 360 + 360) % 360
}

function roomEdges(room: Room): Edge[] {
  const { x, y, width, height } = room
  return [
    {
      side: 'top',
      start: { x, y },
      end: { x: x + width, y },
      inward: { x: 0, y: 1 },
      tangent: { x: 1, y: 0 },
      length: width,
    },
    {
      side: 'right',
      start: { x: x + width, y },
      end: { x: x + width, y: y + height },
      inward: { x: -1, y: 0 },
      tangent: { x: 0, y: 1 },
      length: height,
    },
    {
      side: 'bottom',
      start: { x: x + width, y: y + height },
      end: { x, y: y + height },
      inward: { x: 0, y: -1 },
      tangent: { x: -1, y: 0 },
      length: width,
    },
    {
      side: 'left',
      start: { x, y: y + height },
      end: { x, y },
      inward: { x: 1, y: 0 },
      tangent: { x: 0, y: -1 },
      length: height,
    },
  ]
}

function rotationFromInward(inward: Point): number {
  const degrees = (Math.atan2(-inward.x, inward.y) * 180) / Math.PI
  return normalizeRotation(Math.round(degrees))
}

function aabbOverlapRatio(a: Furniture, b: Furniture): number {
  const first = furnitureAABB(a)
  const second = furnitureAABB(b)
  const overlapWidth = Math.max(0, Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x))
  const overlapHeight = Math.max(0, Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y))
  const smaller = Math.min(first.width * first.height, second.width * second.height)
  return smaller > 0 ? (overlapWidth * overlapHeight) / smaller : 0
}

function probeFurniture(type: FurnitureType, center: Point, rotation: number, roomId: string | null): Furniture {
  const spec = furnitureSpec(type)
  return {
    id: 'auto-probe',
    type,
    name: spec.label,
    x: center.x,
    y: center.y,
    width: spec.width,
    height: spec.depth,
    rotation,
    color: spec.color,
    roomId,
    wallId: null,
  }
}

function insideRoom(rect: { x: number; y: number; width: number; height: number }, room: Room, margin = 1): boolean {
  return (
    rect.x >= room.x + margin &&
    rect.y >= room.y + margin &&
    rect.x + rect.width <= room.x + room.width - margin &&
    rect.y + rect.height <= room.y + room.height - margin
  )
}

/** 房间四周的门（含门洞开启半径），用于避让开门弧线。 */
function doorPoints(plan: Floorplan, room: Room): Point[] {
  const roomWalls = new Set(room.wallIds ?? [])
  const points: Point[] = []
  for (const door of plan.doors) {
    if (!roomWalls.has(door.wallId)) continue
    const wall = plan.walls.find((candidate) => candidate.id === door.wallId)
    if (!wall) continue
    const span = openingSpan(wall, door as Opening)
    points.push(span.center)
  }
  return points
}

function blocksDoor(point: Point, halfWidth: number, doors: Point[]): boolean {
  return doors.some((door) => distance(point, door) < halfWidth + DOOR_CLEARANCE)
}

function placementAt(
  edge: Edge,
  t: number,
  spec: { width: number; depth: number },
): { center: Point; rotation: number } {
  const center = {
    x: edge.start.x + edge.tangent.x * t + edge.inward.x * (spec.depth / 2 + MIN_GAP),
    y: edge.start.y + edge.tangent.y * t + edge.inward.y * (spec.depth / 2 + MIN_GAP),
  }
  return { center, rotation: rotationFromInward(edge.inward) }
}

function tryPlaceOnEdge(
  edge: Edge,
  type: FurnitureType,
  plan: Floorplan,
  room: Room,
  placed: Furniture[],
  desiredT?: number,
): { center: Point; rotation: number } | null {
  const spec = furnitureSpec(type)
  const doors = doorPoints(plan, room)
  const minT = spec.width / 2 + 2
  const maxT = edge.length - spec.width / 2 - 2
  if (maxT < minT) return null
  const target = desiredT ?? edge.length / 2
  const candidates: number[] = []
  for (let t = minT; t <= maxT; t += 6) candidates.push(Math.round(t))
  candidates.push(Math.round(Math.min(maxT, Math.max(minT, target))))
  candidates.sort((a, b) => Math.abs(a - target) - Math.abs(b - target))
  for (const t of candidates) {
    const candidate = placementAt(edge, t, spec)
    const probe = probeFurniture(type, candidate.center, candidate.rotation, room.id)
    const rect = furnitureAABB(probe)
    if (!insideRoom(rect, room)) continue
    if (blocksDoor(candidate.center, spec.width / 2, doors)) continue
    const clash =
      placed.some((item) => aabbOverlapRatio(probe, item) > 0.04) ||
      plan.furniture.some((item) => item.roomId === room.id && aabbOverlapRatio(probe, item) > 0.04)
    if (clash) continue
    return candidate
  }
  return null
}

function freeSpot(
  plan: Floorplan,
  room: Room,
  placed: Furniture[],
  type: FurnitureType,
  center: Point,
  rotation: number,
): Point | null {
  const probe = probeFurniture(type, center, rotation, room.id)
  const rect = furnitureAABB(probe)
  if (!insideRoom(rect, room)) return null
  if (blocksDoor(center, probe.width / 2, doorPoints(plan, room))) return null
  const clash =
    placed.some((item) => aabbOverlapRatio(probe, item) > 0.04) ||
    plan.furniture.some((item) => item.roomId === room.id && aabbOverlapRatio(probe, item) > 0.04)
  return clash ? null : center
}

function pickEdges(room: Room, plan: Floorplan): Edge[] {
  const edges = roomEdges(room)
  const roomWalls = new Set(room.wallIds ?? [])
  const doorCenters = plan.doors
    .filter((door) => roomWalls.has(door.wallId))
    .map((door) => {
      const wall = plan.walls.find((candidate) => candidate.id === door.wallId)
      return wall ? openingSpan(wall, door as Opening).center : null
    })
    .filter((point): point is Point => Boolean(point))
  return edges
    .map((edge) => ({
      edge,
      doorCount: doorCenters.filter(
        (center) => projectPointToSegment(center, edge.start, edge.end).distance < 25,
      ).length,
    }))
    .sort((a, b) => a.doorCount - b.doorCount || b.edge.length - a.edge.length)
    .map((entry) => entry.edge)
}

function oppositeEdge(room: Room, edge: Edge): Edge {
  const all = roomEdges(room)
  return all.find((candidate) => candidate.side === oppositeSide(edge.side)) ?? all[0]
}

function oppositeSide(side: Edge['side']): Edge['side'] {
  return side === 'top' ? 'bottom' : side === 'bottom' ? 'top' : side === 'left' ? 'right' : 'left'
}

/** 依据房间功能给一间房配上基础家具，背面贴墙、正面朝屋内。 */
export function autoFurnishRoom(plan: Floorplan, room: Room): AutoPlacement[] {
  const fn = resolveRoomFunction(room)
  const edges = pickEdges(room, plan)
  const placed: Furniture[] = []
  const result: AutoPlacement[] = []

  const push = (type: FurnitureType, spot: { center: Point; rotation: number }, reason: string): void => {
    const item = probeFurniture(type, spot.center, spot.rotation, room.id)
    placed.push(item)
    result.push({
      type,
      x: Math.round(spot.center.x),
      y: Math.round(spot.center.y),
      rotation: spot.rotation,
      roomId: room.id,
      reason,
    })
  }

  const primary = edges[0]
  const secondary = edges[1] ?? edges[0]
  const third = edges[2] ?? secondary
  const area = (room.width * room.height) / 10_000

  if (fn === 'bedroom') {
    const bed = tryPlaceOnEdge(primary, 'bed', plan, room, placed, primary.length / 2)
    if (bed) {
      push('bed', bed, '床头贴墙、床尾朝窗/门')
      const bedSpec = furnitureSpec('bed')
      const along =
        (bed.center.x - primary.start.x) * primary.tangent.x +
        (bed.center.y - primary.start.y) * primary.tangent.y
      for (const offset of [bedSpec.width / 2 + 26, -(bedSpec.width / 2 + 26)]) {
        const desired = along + offset
        const nightstand = tryPlaceOnEdge(primary, 'nightstand', plan, room, placed, desired)
        if (nightstand) {
          push('nightstand', nightstand, '床头柜贴着床头')
          break
        }
      }
    }
    if (area >= 7.2) {
      const wardrobe = tryPlaceOnEdge(secondary, 'wardrobe', plan, room, placed, secondary.length / 2)
      if (wardrobe) push('wardrobe', wardrobe, '衣柜靠侧墙，柜门朝房间')
    }
    return result
  }

  if (fn === 'living') {
    const sofa = tryPlaceOnEdge(primary, 'sofa', plan, room, placed, primary.length / 2)
    if (sofa) {
      push('sofa', sofa, '沙发靠主墙，面向电视')
      const opposite = oppositeEdge(room, primary)
      const tv = tryPlaceOnEdge(opposite, 'tv', plan, room, placed, opposite.length / 2)
      if (tv) push('tv', tv, '电视落在沙发对面，视线正对')
      const tableSpec = furnitureSpec('table')
      const centerX = Math.round(room.x + room.width / 2)
      const centerY = Math.round(room.y + room.height / 2)
      const tableSpot = freeSpot(plan, room, placed, 'table', { x: centerX, y: centerY }, 0)
      if (tableSpot) {
        push('table', { center: tableSpot, rotation: 0 }, '茶几放在沙发与电视之间')
        const chairSpec = furnitureSpec('chair')
        const gap = tableSpec.depth / 2 + chairSpec.depth / 2 + 22
        for (const [dy, rotation] of [
          [-gap, 0],
          [gap, 180],
        ] as Array<[number, number]>) {
          const chair = freeSpot(plan, room, placed, 'chair', { x: centerX, y: centerY + dy }, rotation)
          if (chair) push('chair', { center: chair, rotation }, '椅子正对茶几')
        }
      }
      if (area >= 12) {
        const lamp = tryPlaceOnEdge(third, 'lamp', plan, room, placed, third.length - 60)
        if (lamp) push('lamp', lamp, '落地灯补角落照明')
      }
    }
    return result
  }

  if (fn === 'kitchen') {
    const stove = tryPlaceOnEdge(primary, 'stove', plan, room, placed, primary.length * 0.35)
    if (stove) push('stove', stove, '灶台靠墙，操作面朝室内')
    const sink = tryPlaceOnEdge(primary, 'sink', plan, room, placed, primary.length * 0.68)
    if (sink) push('sink', sink, '水槽与灶台同一操作线')
    if (area >= 4.2) {
      const fridge = tryPlaceOnEdge(primary, 'fridge', plan, room, placed, primary.length * 0.12)
      if (fridge) push('fridge', fridge, '冰箱靠墙角，开门不挡灶台')
    }
    return result
  }

  if (fn === 'toilet' || fn === 'bathroom') {
    const toilet = tryPlaceOnEdge(primary, 'toilet', plan, room, placed, primary.length / 2)
    if (toilet) push('toilet', toilet, '马桶水箱靠墙')
    const sink = tryPlaceOnEdge(secondary, 'sink', plan, room, placed, secondary.length / 2)
    if (sink) push('sink', sink, '洗手台靠侧墙')
    if (fn === 'bathroom' || area >= 4.4) {
      const shower = tryPlaceOnEdge(third, 'shower', plan, room, placed, third.length / 2)
      if (shower) push('shower', shower, '淋浴间占住角落，留出干区')
    }
    if (fn === 'toilet' && area >= 4.6) {
      const washer = tryPlaceOnEdge(third, 'washing_machine', plan, room, placed, third.length / 2)
      if (washer) push('washing_machine', washer, '洗衣机挨着洗手台')
    }
    return result
  }

  if (fn === 'study') {
    const desk = tryPlaceOnEdge(primary, 'desk', plan, room, placed, primary.length / 2)
    if (desk) {
      push('desk', desk, '书桌靠墙，背对窗户减少眩光')
      const spec = furnitureSpec('desk')
      const chairSpec = furnitureSpec('chair')
      const inward = primary.inward
      const chair = freeSpot(
        plan,
        room,
        placed,
        'chair',
        {
          x: desk.center.x + inward.x * (spec.depth / 2 + chairSpec.depth / 2 + 16),
          y: desk.center.y + inward.y * (spec.depth / 2 + chairSpec.depth / 2 + 16),
        },
        normalizeRotation(desk.rotation + 180),
      )
      if (chair) push('chair', { center: chair, rotation: normalizeRotation(desk.rotation + 180) }, '椅子正对书桌')
    }
    const lamp = tryPlaceOnEdge(secondary, 'lamp', plan, room, placed, secondary.length - 55)
    if (lamp) push('lamp', lamp, '台灯落在书桌侧后方')
    return result
  }

  // 未标注房间给通用套系：床 + 衣柜 + 灯；一键房间推断失败也至少 3 件。
  // 这是“没有可自动布置的空房间”断链的兜底，不再整间跳过 other。
  const bed = tryPlaceOnEdge(primary, 'bed', plan, room, placed, primary.length / 2)
  if (bed) {
    push('bed', bed, '通用套系：床靠主墙')
    if (area >= 6) {
      const bedSpec = furnitureSpec('bed')
      const along =
        (bed.center.x - primary.start.x) * primary.tangent.x +
        (bed.center.y - primary.start.y) * primary.tangent.y
      const nightstand = tryPlaceOnEdge(
        primary,
        'nightstand',
        plan,
        room,
        placed,
        along + bedSpec.width / 2 + 26,
      )
      if (nightstand) push('nightstand', nightstand, '通用套系：床头柜补位')
    }
  }
  const wardrobe = tryPlaceOnEdge(secondary, 'wardrobe', plan, room, placed, secondary.length / 2)
  if (wardrobe) push('wardrobe', wardrobe, '通用套系：衣柜靠侧墙')
  let lamp = tryPlaceOnEdge(third, 'lamp', plan, room, placed, Math.max(30, third.length - 55))
  if (!lamp) lamp = tryPlaceOnEdge(primary, 'lamp', plan, room, placed, Math.max(30, primary.length - 55))
  if (lamp) push('lamp', lamp, '通用套系：角落补光')
  return result
}

/** 全屋一键布置：只处理还没有家具的房间，避免重复堆叠。 */
export function autoFurnishPlan(plan: Floorplan, options: { onlyEmpty?: boolean } = {}): AutoPlacement[] {
  const onlyEmpty = options.onlyEmpty ?? true
  const occupied = new Set(plan.furniture.map((item) => item.roomId).filter(Boolean) as string[])
  const placements: AutoPlacement[] = []
  for (const room of plan.rooms) {
    if (resolveRoomFunction(room) === 'corridor') continue
    if (onlyEmpty && occupied.has(room.id)) continue
    placements.push(...autoFurnishRoom(plan, room))
  }
  return placements
}
