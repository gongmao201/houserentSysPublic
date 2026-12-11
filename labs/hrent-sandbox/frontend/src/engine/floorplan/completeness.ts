import type { Floorplan, Furniture, ListingProfile, ListingProfileInput, Room, RoomFunction } from '@/types'
import { computeUtilityCoverage, coverageGapLabel, coverageScore } from '@/engine/floorplan/utility'

export type CompletenessKey = 'labels' | 'furniture' | 'utilities' | 'orientation' | 'profile'
export type ListingField = keyof ListingProfileInput | 'listing'

export interface CompletenessTarget {
  kind: 'room' | 'listing'
  roomId?: string
  field?: ListingField
}

export interface CompletenessItem {
  key: CompletenessKey
  label: string
  weight: number
  earned: number
  detail: string
  missing: string
  target: CompletenessTarget | null
}

export interface CompletenessReport {
  score: number
  items: CompletenessItem[]
}

function areaOf(room: Room): number {
  return (room.width * room.height) / 10_000
}

function contains(room: Room, x: number, y: number): boolean {
  return x >= room.x && x <= room.x + room.width && y >= room.y && y <= room.y + room.height
}

function furnitureOfRoom(room: Room, furniture: Furniture[]): Furniture[] {
  return furniture.filter((item) => {
    if (item.roomId) return item.roomId === room.id
    return contains(room, item.x, item.y)
  })
}

const SUITE_REQUIREMENTS: Partial<Record<RoomFunction, Furniture['type'][]>> = {
  bedroom: ['bed', 'wardrobe', 'lamp'],
  living: ['sofa', 'table'],
  kitchen: ['stove', 'sink', 'fridge'],
  bathroom: ['sink', 'shower'],
  toilet: ['toilet', 'sink'],
  study: ['desk', 'chair'],
}

const SUITE_LABEL: Partial<Record<RoomFunction, string>> = {
  bedroom: '床、衣柜、床头灯',
  living: '沙发、茶几',
  kitchen: '灶台、水槽、冰箱',
  bathroom: '洗手盆、淋浴',
  toilet: '马桶、洗手盆',
  study: '书桌、椅子',
}

function toneLimit(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)))
}

export function scoreTone(score: number): 'good' | 'warn' | 'bad' {
  if (score >= 80) return 'good'
  if (score >= 55) return 'warn'
  return 'bad'
}

/**
 * 房源完整度：功能标注 20 + 家具套系 25 + 水电燃气 25 + 采光朝向 15 + 档案字段 15。
 * 全部由当前户型和档案实时计算，不写死分数。
 */
export function computeListingCompleteness(
  layout: Floorplan,
  profile: ListingProfile | ListingProfileInput | null,
): CompletenessReport {
  const rooms = layout.rooms
  const furniture = layout.furniture
  const items: CompletenessItem[] = []

  const labeled = rooms.filter((room) => (room.functionType ?? 'other') !== 'other')
  const labelEarned = rooms.length ? (labeled.length / rooms.length) * 20 : 0
  const unlabeledRoom = rooms.find((room) => (room.functionType ?? 'other') === 'other') ?? null
  items.push({
    key: 'labels',
    label: '功能标注',
    weight: 20,
    earned: toneLimit(labelEarned),
    detail: `${labeled.length}/${rooms.length} 间已标注`,
    missing: unlabeledRoom ? `先从「${unlabeledRoom.name}」开始` : '全部已标注',
    target: unlabeledRoom ? { kind: 'room', roomId: unlabeledRoom.id } : null,
  })

  const functional = rooms.filter((room) => {
    const fn = room.functionType ?? 'other'
    return fn !== 'other' && fn !== 'corridor' && fn !== 'balcony'
  })
  let suitePass = 0
  let suiteMissing = ''
  let suiteTarget: Room | null = null
  for (const room of functional) {
    const fn = room.functionType as RoomFunction
    const required = SUITE_REQUIREMENTS[fn]
    if (!required) {
      suitePass += 1
      continue
    }
    const types = new Set(furnitureOfRoom(room, furniture).map((item) => item.type))
    const missing = required.filter((type) => !types.has(type))
    if (!missing.length) {
      suitePass += 1
    } else if (!suiteMissing) {
      suiteMissing = `${room.name} 缺 ${missing.map((type) => (type === 'lamp' ? '灯' : type)).join('、')}`
      suiteTarget = room
    }
  }
  const suiteScore = functional.length ? (suitePass / functional.length) * 25 : 0
  items.push({
    key: 'furniture',
    label: '家具套系',
    weight: 25,
    earned: toneLimit(suiteScore),
    detail: `${suitePass}/${functional.length} 间有基础套系`,
    missing: suiteTarget
      ? `${suiteTarget.name} 建议补 ${SUITE_LABEL[suiteTarget.functionType as RoomFunction] ?? '基础家具'}`
      : functional.length
        ? '套系齐全'
        : '先标注功能再布置',
    target: suiteTarget ? { kind: 'room', roomId: suiteTarget.id } : null,
  })

  const coverage = computeUtilityCoverage(layout)
  const utilityEarned = coverage.reduce((total, item) => total + coverageScore(item), 0)
  const missingKind = coverage
    .filter((item) => item.ratio < 1 || item.hasIssue)
    .sort((left, right) => left.ratio - right.ratio)[0]
  const utilityMissingRoom = missingKind?.missingRoomId
    ? rooms.find((room) => room.id === missingKind.missingRoomId) ?? null
    : null
  items.push({
    key: 'utilities',
    label: '管线覆盖',
    weight: 25,
    earned: toneLimit(utilityEarned),
    detail: coverage
      .map((item) => `${item.label} ${item.coveredRooms}/${item.totalRooms}`)
      .join(' · '),
    missing: missingKind
      ? `${missingKind.label}：${coverageGapLabel(missingKind)}`
      : rooms.length
        ? '给排水、供电、燃气已覆盖全部房间'
        : '还没有房间可覆盖',
    target: utilityMissingRoom ? { kind: 'room', roomId: utilityMissingRoom.id } : null,
  })

  const orientation = profile?.orientation ?? null
  const hasWindow = layout.windows.length > 0
  const lightEarned = (orientation ? 8 : 0) + (hasWindow ? 7 : 0)
  items.push({
    key: 'orientation',
    label: '采光与朝向',
    weight: 15,
    earned: lightEarned,
    detail: `${orientation ? `朝向 ${orientation}` : '朝向未填'} · ${hasWindow ? `${layout.windows.length} 扇窗` : '无窗'}`,
    missing: !orientation ? '档案里补朝向' : !hasWindow ? '至少画一扇窗' : '采光信息完整',
    target: !orientation
      ? { kind: 'listing', field: 'orientation' }
      : !hasWindow && rooms[0]
        ? { kind: 'room', roomId: rooms[0].id }
        : null,
  })

  const requiredFields: Array<{ key: keyof ListingProfileInput; label: string }> = [
    { key: 'title', label: '标题' },
    { key: 'address', label: '地址' },
    { key: 'monthlyRentCents', label: '月租' },
    { key: 'depositMonths', label: '押金' },
    { key: 'utilityWaterRate', label: '水费' },
    { key: 'utilityElectricRate', label: '电费' },
    { key: 'utilityGasRate', label: '燃气费' },
    { key: 'orientation', label: '朝向' },
    { key: 'floor', label: '楼层' },
    { key: 'coverSnapshotId', label: '封面快照' },
  ]
  const filled = requiredFields.filter((field) => {
    const value = profile?.[field.key]
    if (field.key === 'orientation') return Boolean(value)
    if (typeof value === 'number') return value > 0
    return Boolean(String(value ?? '').trim())
  })
  const firstMissing = requiredFields.find((field) => {
    const value = profile?.[field.key]
    if (field.key === 'orientation') return !value
    if (typeof value === 'number') return value <= 0
    return !String(value ?? '').trim()
  })
  items.push({
    key: 'profile',
    label: '房源档案',
    weight: 15,
    earned: toneLimit((filled.length / requiredFields.length) * 15),
    detail: `${filled.length}/${requiredFields.length} 项已填`,
    missing: firstMissing ? `缺${firstMissing.label}` : '档案字段齐全',
    target: firstMissing ? { kind: 'listing', field: firstMissing.key } : null,
  })

  const score = items.reduce((total, item) => total + item.earned, 0)
  return { score: toneLimit(score), items }
}

export function areaLabel(room: Room): string {
  return `${areaOf(room).toFixed(1)}㎡`
}
