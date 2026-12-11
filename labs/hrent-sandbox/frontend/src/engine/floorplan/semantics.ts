import type { Furniture, Room, RoomFunction } from '@/types'
import { furnitureSpec } from './furniture'

export interface RoomSemanticSuggestion {
  roomId: string
  functionType: RoomFunction
  name: string
  confidence: number
  reasons: string[]
}

function areaOf(room: Room): number {
  return (room.width * room.height) / 10_000
}

function rectGap(a: Room, b: Room): number {
  const dx = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), 0)
  const dy = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height), 0)
  return Math.hypot(dx, dy)
}

function contains(room: Room, x: number, y: number): boolean {
  return x >= room.x && x <= room.x + room.width && y >= room.y && y <= room.y + room.height
}

function furnitureInRoom(room: Room, furniture: Furniture[]): Furniture[] {
  return furniture.filter((item) => {
    if (item.roomId) return item.roomId === room.id
    return contains(room, item.x, item.y)
  })
}

function namesOfKinds(items: Furniture[], kinds: Furniture['type'][]): string[] {
  return items
    .filter((item) => kinds.includes(item.type))
    .map((item) => item.name || furnitureSpec(item.type).shortLabel)
}

/**
 * 单间房间语义推断：家具是强信号，其次是邻接厨卫，最后看面积与形状。
 * 纯函数，不修改输入；供墙线闭合、批量标注和属性面板确认条共用。
 */
export function inferRoomSemantics(
  room: Room,
  neighbors: Room[],
  furniture: Furniture[],
): RoomSemanticSuggestion {
  const area = areaOf(room)
  const items = furnitureInRoom(room, furniture)
  const reasons: string[] = []
  const has = (...kinds: Furniture['type'][]): boolean => items.some((item) => kinds.includes(item.type))

  const bedroomNames = namesOfKinds(items, ['bed', 'nightstand'])
  const livingNames = namesOfKinds(items, ['sofa', 'tv'])
  const kitchenNames = namesOfKinds(items, ['stove', 'sink', 'fridge'])
  const bathNames = namesOfKinds(items, ['toilet', 'shower'])

  if (has('bed', 'nightstand')) {
    reasons.push(`已有${bedroomNames.slice(0, 2).join('、')}`)
    if (area >= 14) reasons.push(`面积 ${area.toFixed(1)}㎡，按主卧`)
    return {
      roomId: room.id,
      functionType: 'bedroom',
      name: area >= 14 ? '主卧' : '次卧',
      confidence: 0.94,
      reasons,
    }
  }
  if (has('sofa', 'tv')) {
    reasons.push(`已有${livingNames.slice(0, 2).join('、')}`, `面积 ${area.toFixed(1)}㎡`)
    return { roomId: room.id, functionType: 'living', name: '客厅', confidence: 0.92, reasons }
  }
  if (has('stove', 'sink', 'fridge')) {
    reasons.push(`已有${kitchenNames.slice(0, 3).join('、')}`)
    return { roomId: room.id, functionType: 'kitchen', name: '厨房', confidence: 0.92, reasons }
  }
  if (has('toilet', 'shower')) {
    reasons.push(`已有${bathNames.slice(0, 2).join('、')}`)
    const type: RoomFunction = has('toilet') && !has('shower') ? 'toilet' : 'bathroom'
    return {
      roomId: room.id,
      functionType: type,
      name: '卫生间',
      confidence: 0.9,
      reasons,
    }
  }
  if (has('desk')) {
    reasons.push('已有书桌')
    return { roomId: room.id, functionType: 'study', name: '书房', confidence: 0.86, reasons }
  }

  let nearestWet: { room: Room; gap: number } | null = null
  let nearestKitchen: { room: Room; gap: number } | null = null
  for (const neighbor of neighbors) {
    if (neighbor.id === room.id) continue
    const gap = rectGap(room, neighbor)
    if (neighbor.functionType === 'kitchen') {
      if (!nearestKitchen || gap < nearestKitchen.gap) nearestKitchen = { room: neighbor, gap }
    }
    if (neighbor.functionType === 'bathroom' || neighbor.functionType === 'toilet') {
      if (!nearestWet || gap < nearestWet.gap) nearestWet = { room: neighbor, gap }
    }
  }

  if (nearestWet && nearestWet.gap <= 80 && area <= 7.5) {
    reasons.push(`距${nearestWet.room.name} ${nearestWet.gap.toFixed(0)}cm`, `面积 ${area.toFixed(1)}㎡`)
    return {
      roomId: room.id,
      functionType: area <= 5.2 ? 'toilet' : 'bathroom',
      name: '卫生间',
      confidence: 0.8,
      reasons,
    }
  }
  if (nearestKitchen && nearestKitchen.gap <= 120 && area <= 11.5) {
    reasons.push(`紧邻${nearestKitchen.room.name}`, `面积 ${area.toFixed(1)}㎡`)
    return { roomId: room.id, functionType: 'kitchen', name: '厨房', confidence: 0.78, reasons }
  }

  const ratio = Math.max(room.width, room.height) / Math.max(1, Math.min(room.width, room.height))
  if (ratio >= 2.2 && area <= 10) {
    reasons.push(`长宽比 ${ratio.toFixed(1)}`, `面积 ${area.toFixed(1)}㎡`)
    return { roomId: room.id, functionType: 'corridor', name: '走廊', confidence: 0.7, reasons }
  }
  if (area >= 18) {
    reasons.push(`面积 ${area.toFixed(1)}㎡，更像公共客厅`)
    return { roomId: room.id, functionType: 'living', name: '客厅', confidence: 0.72, reasons }
  }
  if (area >= 14) {
    reasons.push(`面积 ${area.toFixed(1)}㎡，按主卧`)
    return { roomId: room.id, functionType: 'bedroom', name: '主卧', confidence: 0.66, reasons }
  }
  reasons.push(`面积 ${area.toFixed(1)}㎡，默认次卧`)
  return { roomId: room.id, functionType: 'bedroom', name: '次卧', confidence: 0.6, reasons }
}

/** 同名时加 2/3…，避免闭合后出现两个“主卧”。 */
export function uniqueSemanticName(base: string, rooms: Room[], exceptId?: string): string {
  const used = new Set(rooms.filter((room) => room.id !== exceptId).map((room) => room.name))
  if (!used.has(base)) return base
  let index = 2
  while (used.has(`${base} ${index}`)) index += 1
  return `${base} ${index}`
}
