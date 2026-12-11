import type {
  Floorplan,
  Furniture,
  ListingProfile,
  ListingProfileInput,
  Room,
  RoomFunction,
  SmartNode,
} from '@/types'
import { furnitureSpec, resolveRoomFunction } from '@/engine/floorplan/furniture'
import { computeUtilityCoverage } from '@/engine/floorplan/utility'
import { SMART_NODE_META, smartNodeLabel } from '@/engine/floorplan/smart'
import { anglesForTime } from '@/engine/viewer3d/sunlight'

const TECHNICAL_ROOM_NAME = /^房间\s*\d+$/

const FUNCTION_TITLE: Record<RoomFunction, string> = {
  living: '客厅',
  bedroom: '卧室',
  kitchen: '厨房',
  bathroom: '卫生间',
  toilet: '卫生间',
  balcony: '阳台',
  study: '书房',
  corridor: '走廊',
  other: '待布置',
}

export interface ReportRoom {
  id: string
  technicalName: string
  displayName: string
  functionType: RoomFunction
  functionLabel: string
  areaM2: number
  doorCount: number
  windowCount: number
  sunlight: string
  furniture: Array<{ id: string; label: string; type: Furniture['type'] }>
}

export interface ReportUtility {
  kind: 'water' | 'electric' | 'gas'
  label: string
  coveredRooms: number
  totalRooms: number
  complete: boolean
  hasIssue: boolean
  detail: string
}

export interface ReportSmartItem {
  id: string
  label: string
  kind: 'sensor' | 'logic' | 'actuator'
  roomName: string
}

export interface ListingReport {
  roomCounts: Record<RoomFunction, number>
  layoutHeading: string
  totalAreaM2: number
  rooms: ReportRoom[]
  furnitureGroups: Array<{ roomId: string; roomName: string; items: ReportRoom['furniture'] }>
  orientation: string
  orientationDetail: string
  sunlightSummary: string
  windowCount: number
  utility: ReportUtility[]
  utilitySummary: string
  smart: { total: number; sensors: number; logic: number; actuators: number; items: ReportSmartItem[] }
  rent: {
    hasProfile: boolean
    monthlyRentCents: number
    depositMonths: number
    depositCents: number
    waterRate: number
    electricRate: number
    gasRate: number
  }
  profileMissing: string[]
  listingTitle: string
  listingAddress: string
}

function areaOf(room: Room): number {
  return (room.width * room.height) / 10_000
}

function isTechnicalName(room: Room): boolean {
  return TECHNICAL_ROOM_NAME.test(room.name.trim())
}

function latentFunction(room: Room, plan: Floorplan): RoomFunction {
  const resolved = resolveRoomFunction(room)
  if (resolved !== 'other') return resolved
  // 与现有租客清单一致：未标注时只做保守家具推断，不改写图纸。
  const types = plan.furniture.filter((item) => item.roomId === room.id).map((item) => item.type)
  if (types.some((type) => type === 'bed' || type === 'nightstand' || type === 'wardrobe')) return 'bedroom'
  if (types.some((type) => type === 'sofa' || type === 'tv')) return 'living'
  if (types.some((type) => type === 'stove' || type === 'fridge')) return 'kitchen'
  if (types.some((type) => type === 'toilet' || type === 'shower')) return 'bathroom'
  if (types.some((type) => type === 'desk')) return 'study'
  return 'other'
}

/**
 * 技术房名转人话，并保证报告卡与 3D 到站卡使用同一套序号。
 * 卧室按面积降序：最大为主卧，其后次卧 1、次卧 2；卫生间合并 toilet/bathroom 统一编号。
 */
export function guestRoomNames(plan: Floorplan): Record<string, string> {
  const rooms = plan.rooms
  const functions = new Map<string, RoomFunction>()
  for (const room of rooms) functions.set(room.id, latentFunction(room, plan))

  const bedrooms = rooms
    .filter((room) => functions.get(room.id) === 'bedroom' && isTechnicalName(room))
    .sort((left, right) => areaOf(right) - areaOf(left))
  const bedroomNames = new Map<string, string>()
  bedrooms.forEach((room, index) => {
    bedroomNames.set(room.id, index === 0 ? '主卧' : index === 1 ? '次卧' : `次卧 ${index}`)
  })

  const counters = new Map<string, number>()
  const names: Record<string, string> = {}
  for (const room of rooms) {
    if (!isTechnicalName(room)) {
      names[room.id] = room.name
      continue
    }
    const fn = functions.get(room.id) ?? 'other'
    if (fn === 'bedroom' && bedroomNames.has(room.id)) {
      names[room.id] = bedroomNames.get(room.id)!
      continue
    }
    const base = FUNCTION_TITLE[fn]
    const next = (counters.get(base) ?? 0) + 1
    counters.set(base, next)
    // 客厅/厨房/走廊首间不缀序号，卫生间与阳台始终编号，避免“卫生间”无法区分。
    const alwaysNumbered = fn === 'bathroom' || fn === 'toilet' || fn === 'balcony' || fn === 'other'
    names[room.id] = alwaysNumbered || next > 1 ? `${base} ${next}` : base
  }
  return names
}

function roomSunlight(
  room: Room,
  windowCount: number,
  orientation: ListingProfile['orientation'] | null,
): string {
  if (windowCount === 0) return '无窗，主要靠借光'
  const base = windowCount >= 2 ? '双面采光' : '单面采光'
  const orientationHint: Record<string, string> = {
    N: '北向直射少',
    S: '南向正午光足',
    E: '东向上午光好',
    W: '西向下午西晒',
    NE: '东北向晨光',
    NW: '西北向柔光',
    SE: '东南向上午光足',
    SW: '西南向午后光强',
  }
  return orientation ? `${base} · ${orientationHint[orientation] ?? '朝向已知'}` : base
}

function furnitureLabel(item: Furniture): string {
  return item.name?.trim() || furnitureSpec(item.type).label
}

function currentFunction(room: Room, plan: Floorplan): RoomFunction {
  return latentFunction(room, plan)
}

/**
 * 房源报告卡唯一派生入口：只读同一份 Floorplan + ListingProfile。
 * 改 2D 图纸或档案后由 computed 重算，不缓存、不写死任何面积/覆盖率。
 */
export function buildListingReport(
  plan: Floorplan,
  profile: ListingProfile | null,
): ListingReport {
  const names = guestRoomNames(plan)
  const counts: Record<RoomFunction, number> = {
    living: 0,
    bedroom: 0,
    kitchen: 0,
    bathroom: 0,
    toilet: 0,
    balcony: 0,
    study: 0,
    corridor: 0,
    other: 0,
  }
  const rooms: ReportRoom[] = plan.rooms.map((room) => {
    const functionType = currentFunction(room, plan)
    counts[functionType] += 1
    const wallIds = new Set(room.wallIds ?? [])
    const windowCount = plan.windows.filter((window) => wallIds.has(window.wallId)).length
    const items = plan.furniture
      .filter((item) => item.roomId === room.id)
      .map((item) => ({ id: item.id, label: furnitureLabel(item), type: item.type }))
    return {
      id: room.id,
      technicalName: room.name,
      displayName: names[room.id] ?? room.name,
      functionType,
      functionLabel: FUNCTION_TITLE[functionType],
      areaM2: Math.round(areaOf(room) * 10) / 10,
      doorCount: plan.doors.filter((door) => wallIds.has(door.wallId)).length,
      windowCount,
      sunlight: roomSunlight(room, windowCount, profile?.orientation ?? null),
      furniture: items,
    }
  })

  const bathCount = counts.bathroom + counts.toilet
  const layoutHeading = `${counts.bedroom} 室 ${counts.living} 厅 · ${counts.kitchen} 厨 · ${bathCount} 卫`
  const totalAreaM2 = Math.round(rooms.reduce((total, room) => total + room.areaM2, 0) * 10) / 10
  const solar = anglesForTime(12)
  const orientation = profile?.orientation ?? ''
  const orientationDetail: Record<string, string> = {
    N: '北向，直射光少，夏季体感相对温和',
    S: '南向，正午直射充足，冬季采光更稳',
    E: '东向，上午采光好，下午偏暗',
    W: '西向，下午西晒明显，注意遮阳',
    NE: '东北向，晨光柔和，午后偏暗',
    NW: '西北向，直射少，光线偏冷',
    SE: '东南向，上午到正午采光均衡',
    SW: '西南向，午后采光强，夏季注意西晒',
  }
  const windowCount = plan.windows.length
  const sunlightSummary = orientation
    ? `${orientationDetail[orientation] ?? '朝向已记录'}；正午太阳方位约 ${solar.azimuth}°，全屋 ${windowCount} 扇窗。`
    : `档案未填朝向；按现有 ${windowCount} 扇窗与正午太阳方位 ${solar.azimuth}° 估算，具体以现场为准。`

  const coverage = computeUtilityCoverage(plan)
  const utility: ReportUtility[] = coverage.map((item) => ({
    kind: item.kind,
    label: item.label,
    coveredRooms: item.coveredRooms,
    totalRooms: item.totalRooms,
    complete: item.totalRooms > 0 && item.coveredRooms === item.totalRooms && !item.hasIssue,
    hasIssue: item.hasIssue,
    detail: item.totalRooms === 0
      ? '暂无房间可覆盖'
      : item.coveredRooms === item.totalRooms && !item.hasIssue
        ? '覆盖全部房间，未发现漏点'
        : item.hasIssue
          ? `覆盖 ${item.coveredRooms}/${item.totalRooms} 间，存在泄漏或断管`
          : `覆盖 ${item.coveredRooms}/${item.totalRooms} 间，仍有房间未接入`,
  }))
  const utilitySummary = utility.every((item) => item.complete)
    ? '给排水、供电、燃气均覆盖全部房间'
    : utility.filter((item) => !item.complete).map((item) => `${item.label}未全覆盖`).join('；')

  const smartItems: ReportSmartItem[] = plan.smart.nodes.map((node: SmartNode) => ({
    id: node.id,
    label: smartNodeLabel(node),
    kind: node.type,
    roomName: names[node.roomId] ?? node.roomId,
  }))
  const smart = {
    total: smartItems.length,
    sensors: smartItems.filter((item) => item.kind === 'sensor').length,
    logic: smartItems.filter((item) => item.kind === 'logic').length,
    actuators: smartItems.filter((item) => item.kind === 'actuator').length,
    items: smartItems,
  }

  const rent = {
    hasProfile: Boolean(profile),
    monthlyRentCents: profile?.monthlyRentCents ?? 0,
    depositMonths: profile?.depositMonths ?? 0,
    depositCents: (profile?.monthlyRentCents ?? 0) * (profile?.depositMonths ?? 0),
    waterRate: profile?.utilityWaterRate ?? 0,
    electricRate: profile?.utilityElectricRate ?? 0,
    gasRate: profile?.utilityGasRate ?? 0,
  }

  const required: Array<{ key: keyof ListingProfileInput; label: string }> = [
    { key: 'title', label: '标题' },
    { key: 'address', label: '地址' },
    { key: 'monthlyRentCents', label: '月租' },
    { key: 'depositMonths', label: '押金月数' },
    { key: 'utilityWaterRate', label: '水费' },
    { key: 'utilityElectricRate', label: '电费' },
    { key: 'utilityGasRate', label: '燃气费' },
    { key: 'orientation', label: '朝向' },
    { key: 'floor', label: '楼层' },
  ]
  const profileMissing = required
    .filter(({ key }) => {
      const value = profile?.[key]
      if (key === 'orientation') return !value
      if (typeof value === 'number') return value <= 0
      return !String(value ?? '').trim()
    })
    .map((item) => item.label)

  return {
    roomCounts: counts,
    layoutHeading,
    totalAreaM2,
    rooms,
    furnitureGroups: rooms.map((room) => ({
      roomId: room.id,
      roomName: room.displayName,
      items: room.furniture,
    })),
    orientation,
    orientationDetail: orientation ? orientationDetail[orientation] ?? '朝向已记录' : '档案未填朝向',
    sunlightSummary,
    windowCount,
    utility,
    utilitySummary,
    smart,
    rent,
    profileMissing,
    listingTitle: profile?.title?.trim() || plan.name,
    listingAddress: profile?.address?.trim() || '',
  }
}

export interface GuestPreference {
  budgetMinYuan: number
  budgetMaxYuan: number
  quiet: 'quiet' | 'any' | 'lively'
  pets: 'yes' | 'any' | 'no'
}

export const DEFAULT_GUEST_PREFERENCE: GuestPreference = {
  budgetMinYuan: 2500,
  budgetMaxYuan: 4500,
  quiet: 'quiet',
  pets: 'no',
}

export function normalizeGuestPreference(raw: Partial<GuestPreference> | null): GuestPreference {
  const min = Number(raw?.budgetMinYuan)
  const max = Number(raw?.budgetMaxYuan)
  const quiet = raw?.quiet
  const pets = raw?.pets
  return {
    budgetMinYuan: Number.isFinite(min) && min >= 0 ? Math.round(min) : DEFAULT_GUEST_PREFERENCE.budgetMinYuan,
    budgetMaxYuan: Number.isFinite(max) && max >= 0 ? Math.round(max) : DEFAULT_GUEST_PREFERENCE.budgetMaxYuan,
    quiet: quiet === 'quiet' || quiet === 'any' || quiet === 'lively' ? quiet : 'any',
    pets: pets === 'yes' || pets === 'any' || pets === 'no' ? pets : 'any',
  }
}

function petPolicy(profile: ListingProfile | null): 'yes' | 'no' | 'unknown' {
  const text = `${profile?.title ?? ''} ${profile?.note ?? ''}`
  if (/禁养|不可养宠|不允许养宠|无宠/.test(text)) return 'no'
  if (/可养宠|允许养宠|宠物友好|可养猫狗/.test(text)) return 'yes'
  return 'unknown'
}

function orientationQuietTone(orientation: ListingProfile['orientation'] | null): {
  score: number
  label: string
} {
  if (orientation === 'N' || orientation === 'NE' || orientation === 'NW') {
    return { score: 30, label: '朝北/偏北，直射与西晒少，通常更安静' }
  }
  if (orientation === 'E' || orientation === 'W') {
    return { score: 12, label: '东西向临光面更活跃，安静程度需现场确认' }
  }
  if (orientation) return { score: 22, label: `朝向 ${orientation}，安静程度需结合临街面确认` }
  return { score: 8, label: '档案未填朝向，无法判断安静程度' }
}

export interface PreferenceMatch {
  score: number
  tone: 'good' | 'warn' | 'bad'
  reason: string
  budgetScore: number
  quietScore: number
  petScore: number
  petPolicy: 'yes' | 'no' | 'unknown'
}

/**
 * 三偏好匹配：预算 40 + 安静 30 + 宠物 30。
 * 档案缺字段时给中性分并明确说明，不假装确定。
 */
export function matchGuestPreference(
  profile: ListingProfile | null,
  preference: GuestPreference,
): PreferenceMatch {
  const budgetMin = Math.min(preference.budgetMinYuan, preference.budgetMaxYuan)
  const budgetMax = Math.max(preference.budgetMinYuan, preference.budgetMaxYuan)
  const rentYuan = Math.round((profile?.monthlyRentCents ?? 0) / 100)
  let budgetScore = 0
  let budgetReason = ''
  if (!profile || rentYuan <= 0) {
    budgetScore = 10
    budgetReason = '房源档案未填月租，预算只能按中性处理'
  } else if (rentYuan >= budgetMin && rentYuan <= budgetMax) {
    budgetScore = 40
    budgetReason = `月租 ¥${rentYuan} 落在预算 ¥${budgetMin}–${budgetMax} 内`
  } else if (rentYuan < budgetMin) {
    budgetScore = 34
    budgetReason = `月租 ¥${rentYuan} 低于预算下限，预算压力更小`
  } else if (rentYuan <= budgetMax * 1.1) {
    budgetScore = 22
    budgetReason = `月租 ¥${rentYuan} 略高于预算上限 ¥${budgetMax}`
  } else {
    budgetScore = 0
    budgetReason = `月租 ¥${rentYuan} 超出预算上限 ¥${budgetMax}`
  }

  const quietTone = orientationQuietTone(profile?.orientation ?? null)
  let quietScore = 10
  let quietReason = '未选择安静偏好'
  if (preference.quiet === 'any') {
    quietScore = 30
    quietReason = '对临街/朝向没有硬性要求'
  } else if (preference.quiet === 'quiet') {
    quietScore = quietTone.score
    quietReason = quietTone.label
  } else {
    quietScore = profile?.orientation === 'E' || profile?.orientation === 'W' ? 30 : 18
    quietReason = '偏好热闹临街面，东西向更匹配'
  }

  const policy = petPolicy(profile)
  let petScore = 10
  let petReason = '档案未写明宠物政策'
  if (policy === 'unknown') {
    petScore = 12
    petReason = '档案未写明宠物政策，需向房东确认'
  } else if (preference.pets === 'any') {
    petScore = 30
    petReason = `档案宠物政策：${policy === 'yes' ? '可养宠' : '不可养宠'}，本人无硬性要求`
  } else if (preference.pets === 'yes') {
    petScore = policy === 'yes' ? 30 : 0
    petReason = policy === 'yes' ? '档案注明可养宠' : '档案注明不可养宠，与养宠需求冲突'
  } else {
    petScore = policy === 'no' ? 30 : 24
    petReason = policy === 'no' ? '不养宠，与禁养政策无冲突' : '不养宠，宠物政策不影响'
  }

  const score = Math.max(0, Math.min(100, Math.round(budgetScore + quietScore + petScore)))
  const tone = score >= 75 ? 'good' : score >= 55 ? 'warn' : 'bad'
  const reason = score >= 75
    ? `${budgetReason}；${quietReason}；${petReason}。`
    : budgetScore === 0
      ? `${budgetReason}，这是主要扣分项。`
      : petScore === 0
        ? `${petReason}，建议先问清宠物政策。`
        : `${budgetReason}；${quietReason}。`
  return { score, tone, reason, budgetScore, quietScore, petScore, petPolicy: policy }
}
