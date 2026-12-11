<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useFloorplanStore } from '@/stores/floorplan'
import { useGameplayStore } from '@/stores/gameplay'
import { useOperationsStore } from '@/stores/operations'
import { useViewerStore } from '@/stores/viewer'
import { useFeedbackStore } from '@/stores/feedback'
import { useTourStore } from '@/stores/tours'
import { anglesForTime, formatTimeLabel } from '@/engine/viewer3d/sunlight'
import {
  DEFAULT_GUEST_PREFERENCE,
  buildListingReport,
  matchGuestPreference,
  normalizeGuestPreference,
  type GuestPreference,
} from '@/engine/listing/report'
import type {
  CameraPresetId,
  DoorOpenAngle,
  FloorLevel,
  Room,
  RoomFunction,
  ViewId,
  ViewerPickInfo,
  WalkPosture,
  WallDisplayMode,
} from '@/types'
import PageHeader from '@/components/ui/PageHeader.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import ViewerStage from '@/components/viewer/ViewerStage.vue'
import GuestListingReport from '@/components/viewer/GuestListingReport.vue'

const emit = defineEmits<{ navigate: [view: ViewId] }>()
const floorplan = useFloorplanStore()
const gameplay = useGameplayStore()
const operations = useOperationsStore()
const viewerStore = useViewerStore()
const feedback = useFeedbackStore()
const tourStore = useTourStore()
const { layout, listingProfile } = storeToRefs(floorplan)
const { tenants, openRepairs, activeTenant } = storeToRefs(gameplay)
const { floorLevel, roofVisible, wallMode, cameraPreset, floorProfile } = storeToRefs(viewerStore)
const smartOutputs = ref<Record<string, boolean>>({})
let audioContext: AudioContext | null = null

function playAlarmTone(): void {
  try {
    const Ctor = globalThis.AudioContext
    if (!Ctor) return
    audioContext ??= new Ctor()
    const now = audioContext.currentTime
    for (let pulse = 0; pulse < 2; pulse += 1) {
      const oscillator = audioContext.createOscillator()
      const gain = audioContext.createGain()
      oscillator.type = 'square'
      oscillator.frequency.value = 880
      gain.gain.setValueAtTime(0.0001, now + pulse * 0.22)
      gain.gain.exponentialRampToValueAtTime(0.05, now + pulse * 0.22 + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + pulse * 0.22 + 0.16)
      oscillator.connect(gain)
      gain.connect(audioContext.destination)
      oscillator.start(now + pulse * 0.22)
      oscillator.stop(now + pulse * 0.22 + 0.18)
    }
  } catch {
    // 浏览器拦截音频时静默降级，toast 仍然是主反馈。
  }
}

/**
 * 智能执行器联动：只在布尔值上升沿动作，避免每次门角度变化都覆盖
 * 用户手动开关的灯。状态读取自 floorplan store 的只读求值缓冲区。
 */
function applySmartActuators(): void {
  const values = floorplan.smartValues
  const previous = smartOutputs.value
  const next: Record<string, boolean> = { ...previous }
  for (const node of layout.value.smart.nodes) {
    if (node.type !== 'actuator') continue
    const on = Boolean(values[node.id])
    const was = Boolean(previous[node.id])
    if (node.subtype === 'light' && on && !was) {
      viewerStore.setLightPower(`light-${node.roomId}`, true)
    }
    if (node.subtype === 'lock' && on !== was) {
      const doorId = node.config?.doorId ?? layout.value.doors[0]?.id
      if (doorId) viewerStore.setDoorAngle(doorId, on ? 0 : 30)
    }
    if (node.subtype === 'alarm' && on && !was) {
      const room = layout.value.rooms.find((item) => item.id === node.roomId)
      feedback.notify({
        tone: 'warning',
        title: `智能警报 · ${node.config?.label ?? '警报'}`,
        message: `「${room?.name ?? node.roomId}」触发报警；来自门磁/漏水/人体等传感器。`,
        detail: '本次仅演示报警反馈，不自动生成业务工单。',
      })
      playAlarmTone()
    }
    next[node.id] = on
  }
  smartOutputs.value = next
}

function refreshAndApplySmart(): void {
  floorplan.refreshSmart()
  applySmartActuators()
}

watch(
  () => viewerStore.interactionState.doors,
  () => refreshAndApplySmart(),
  { deep: true },
)
watch(
  () => layout.value.smart,
  () => applySmartActuators(),
  { deep: true },
)
watch(
  () => layout.value.utility.routes.map((route) => `${route.id}:${route.status}`).join('|'),
  () => refreshAndApplySmart(),
)
interface ViewerStageHandle {
  resetCamera: () => void
  reload3D: () => void
  nudgeCamera: (direction: 'left' | 'right' | 'up' | 'down' | 'forward' | 'back') => void
  rotateCamera: (direction: 'left' | 'right') => void
  zoomCamera: (factor: number) => void
  topView: () => void
  setPreset: (preset: CameraPresetId) => void
  focusRoom: (roomId: string, keepWalk?: boolean, label?: string, functionLabel?: string) => void
  captureSnapshot: () => string | null
  standUp?: () => void
  walkState?: { active: boolean; locked: boolean }
}

const stageRef = ref<ViewerStageHandle | null>(null)
const walkState = ref<{ active: boolean; locked: boolean }>({ active: false, locked: false })
const walkFocus = ref<ViewerPickInfo | null>(null)
const walkPosture = ref<{ posture: WalkPosture; label: string }>({ posture: 'standing', label: '' })
const walkLocked = computed(() => walkState.value.locked)
const walkActive = computed(() => cameraPreset.value === 'walkthrough')
const walkAction = computed(() => {
  const pick = walkFocus.value
  if (!pick) return ''
  const state = viewerStore.interactionState
  if (pick.kind === 'door') return (state.doors[pick.objectId] ?? 30) > 0 ? '关门' : '开门'
  if (pick.kind === 'window') return (state.windows[pick.objectId] ?? 0) > 0 ? '关窗' : '开窗'
  if (pick.kind === 'tv') return state.tvs[pick.objectId] ? '关电视' : '开电视'
  if (pick.kind === 'light') return (state.lights[pick.objectId] ?? true) ? '关灯' : '开灯'
  if (pick.kind === 'stove') return state.stoves[pick.objectId] ? '熄火' : '点火'
  if (pick.kind === 'fridge') return state.fridges[pick.objectId] ? '关冰箱' : '开冰箱'
  if (pick.kind === 'washer') return state.washers[pick.objectId] ? '停洗衣机' : '启动洗衣机'
  if (pick.kind === 'seat') return '坐下'
  if (pick.kind === 'bed') return '睡觉'
  if (pick.kind === 'faucet') return state.faucets[pick.objectId] ? '关水' : '开水'
  return ''
})

function onWalkState(state: { active: boolean; locked: boolean }): void {
  walkState.value = state
  // Pointer-locked walking means the user is "inside" the flat. Collapse the
  // page chrome so the scene feels like a first-person view, not a dashboard.
  document.body.classList.toggle('walk-immersive', state.active && state.locked)
}

/**
 * Sleep is a real beat, not just a dark overlay: the room clock jumps to the
 * next morning, the sun follows, and the player gets a receipt for it. Sitting
 * down gives a lighter version of the same feedback.
 */
function onWalkPosture(state: { posture: WalkPosture; label: string }): void {
  const previous = walkPosture.value.posture
  walkPosture.value = state
  if (state.posture !== 'sleeping' && sleepTimer !== null) {
    window.clearTimeout(sleepTimer)
    sleepTimer = null
  }
  if (state.posture === 'sleeping' && previous !== 'sleeping') {
    const before = time.value
    time.value = 8
    followSun.value = true
    // Sleeping is a short cut, not a mode: wake automatically so the morning
    // scene is what the player actually returns to. E can shorten it.
    sleepTimer = holdSleepCut
      ? null
      : window.setTimeout(() => {
          sleepTimer = null
          stageRef.value?.standUp?.()
        }, 2600)
    feedback.notify({
      tone: 'success',
      title: '睡到次日 08:00',
      message: `在「${state.label}」休息了一晚，太阳位置与室内光影已同步到清晨。`,
      detail: `入睡时间 ${formatTimeLabel(before)} → 08:00 · 精力恢复`,
    })
    return
  }
  if (state.posture === 'seated' && previous === 'standing') {
    feedback.notify({
      tone: 'info',
      title: `已坐下 · ${state.label}`,
      message: '按 E 或方向键起身。坐下时视角会降到坐姿高度。',
    })
  }
}

const floorOptions: Array<{ id: FloorLevel; label: string; hint: string }> = [
  { id: 'ground', label: '1F', hint: '首层 · 周边遮挡最强' },
  { id: 'middle', label: 'MID', hint: '中间楼层 · 标准采光' },
  { id: 'top', label: 'TOP', hint: '顶层 · 无上方遮挡' },
]
const cameraPresets: Array<{ id: CameraPresetId; label: string; icon: string }> = [
  { id: 'birdseye', label: '鸟瞰', icon: 'cube' },
  { id: 'entry', label: '入户', icon: 'door' },
  { id: 'living', label: '客厅', icon: 'sofa' },
  { id: 'bedroom', label: '卧室', icon: 'bed' },
  { id: 'walkthrough', label: '漫游', icon: 'camera' },
]
const wallModes: Array<{ id: WallDisplayMode; label: string; hint: string }> = [
  { id: 'full', label: '全墙', hint: '完整墙体（Home / End 循环）' },
  { id: 'cutaway', label: '半墙', hint: '娃娃屋剖切，视野最好' },
  { id: 'down', label: '无墙', hint: '只看家具与动线' },
]
const wallModeSequence: WallDisplayMode[] = ['full', 'cutaway', 'down']

const time = ref(15.5)
const followSun = ref(true)
const manualAzimuth = ref(anglesForTime(time.value).azimuth)
const manualElevation = ref(anglesForTime(time.value).elevation)
const playing = ref(false)
const snapshotting = ref(false)
let playTimer: number | null = null
let washerTimer: number | null = null
let sleepTimer: number | null = null

// Dev-only QA switch: `?sleepHold=1` keeps the sleep cut on screen so a
// screenshot run (or a slow software renderer) can actually capture it.
const holdSleepCut =
  import.meta.env.DEV && new URLSearchParams(window.location.search).get('sleepHold') === '1'

// The washing machine runs for a short cycle, then reports completion. It
// gives the appliance a consequence instead of an endless spin animation.
watch(
  () => viewerStore.interactionState.washers,
  (washers) => {
    const running = Object.values(washers).some(Boolean)
    if (running && washerTimer === null) {
      washerTimer = window.setTimeout(() => {
        washerTimer = null
        feedback.notify({
          tone: 'success',
          title: '洗衣程序完成',
          message: '滚筒已停，衣物可以取出晾晒了。',
          detail: '演示：一次完整洗涤约 30 秒',
        })
      }, 30000)
      return
    }
    if (!running && washerTimer !== null) {
      window.clearTimeout(washerTimer)
      washerTimer = null
    }
  },
  { deep: true },
)

const derived = computed(() => anglesForTime(time.value))
const azimuth = computed(() => (followSun.value ? derived.value.azimuth : manualAzimuth.value))
const elevation = computed(() => (followSun.value ? derived.value.elevation : manualElevation.value))
const timeProgress = computed(() => ((time.value - 6) / 16) * 100)
const azimuthProgress = computed(() => (azimuth.value / 360) * 100)
const elevationProgress = computed(() => ((elevation.value - 10) / 70) * 100)
const timeLabel = computed(() => formatTimeLabel(time.value))
const effectiveElevation = computed(() =>
  Math.round(Math.min(84, Math.max(10, elevation.value + floorProfile.value.elevationBias)) * 10) / 10,
)
const phase = computed(() => {
  if (time.value < 8) return '晨光'
  if (time.value < 11.5) return '上午'
  if (time.value < 14) return '正午'
  if (time.value < 17.5) return '午后'
  if (time.value < 20) return '黄昏'
  return '夜晚'
})

const timeSliderStyle = computed<Record<string, string>>(() => ({ '--fill': `${timeProgress.value}%` }))
const azimuthSliderStyle = computed<Record<string, string>>(() => ({ '--fill': `${azimuthProgress.value}%` }))
const elevationSliderStyle = computed<Record<string, string>>(() => ({ '--fill': `${elevationProgress.value}%` }))

/**
 * 租客参观模式：房东分享的链接带 ?guest=1，进入后只读。
 * 租客先看房间面积、门窗与家具有没有，再决定预约哪一场看房。
 */
const guestMode = ref(
  typeof globalThis.location !== 'undefined' && /guest=1/.test(globalThis.location.hash),
)
const tourTab = ref<'rooms' | 'book'>('rooms')
const tourCollapsed = ref(false)
const guestReportOpen = ref(
  typeof globalThis.location !== 'undefined' && /guest=1/.test(globalThis.location.hash),
)
const guestPreference = ref<GuestPreference>({ ...DEFAULT_GUEST_PREFERENCE })
const PREFERENCE_KEY_PREFIX = 'landlord-sandbox:guest-preferences:'

function loadGuestPreference(): void {
  if (!guestMode.value) return
  try {
    const raw = globalThis.localStorage?.getItem(`${PREFERENCE_KEY_PREFIX}${layout.value.id}`)
    if (raw) guestPreference.value = normalizeGuestPreference(JSON.parse(raw))
  } catch {
    guestPreference.value = { ...DEFAULT_GUEST_PREFERENCE }
  }
}

watch(guestPreference, (value) => {
  if (!guestMode.value) return
  try {
    globalThis.localStorage?.setItem(`${PREFERENCE_KEY_PREFIX}${layout.value.id}`, JSON.stringify(value))
  } catch {
    /* 隐私模式下只在本次浏览生效 */
  }
}, { deep: true })
const appointmentSlot = ref('周六上午 10:00')
const appointmentName = ref('')
const appointmentSubmitted = ref(false)
const myBookingId = ref('')
let bookingPoll: ReturnType<typeof globalThis.setInterval> | null = null
const TOUR_STATUS_LABEL = {
  PENDING: '待房东确认',
  CONFIRMED: '房东已确认',
  CANCELLED: '已取消',
} as const

const tourMine = computed(() => tourStore.myBooking)
const tourStatusLabel = computed(() =>
  tourMine.value ? TOUR_STATUS_LABEL[tourMine.value.status] : '',
)
const bookingButtonLabel = computed(() => {
  if (!tourMine.value) return '提交看房意向'
  if (tourMine.value.status === 'CONFIRMED') return '已确认，按预约时间到'
  if (tourMine.value.status === 'CANCELLED') return '重新预约一个时段'
  return '已提交，等待房东确认'
})
const tourMineMessage = computed(() => {
  const booking = tourMine.value
  if (!booking) return ''
  if (booking.status === 'CONFIRMED') {
    return `房东已确认 ${booking.slot}，请按时间到楼栋入口；临时改期直接在站内回复。`
  }
  if (booking.status === 'CANCELLED') {
    return '这个时段已被房东释放，可以重新选一个时间，或先在站内问一句。'
  }
  return '意向已提交，房东确认后这里会变成“房东已确认”，并显示碰面提示。'
})

const ARRIVAL_HINTS: Record<RoomFunction, string> = {
  living: '看采光面和沙发朝向，坐下试试视线会不会被电视墙挡住。',
  bedroom: '核对床宽与到墙距离，关灯看看门缝会不会漏光到床头。',
  kitchen: '灶台—水槽—冰箱是否一条线，转身拿东西别绕路。',
  toilet: '开门看换气与干湿分区，镜子别正对门。',
  bathroom: '看地漏坡度和排风，淋浴区转身会不会碰墙。',
  corridor: '量一下门洞净宽，搬家具和婴儿车能不能过。',
  balcony: '站到采光面看进深，晾衣杆与推拉门别打架。',
  study: '桌面进深够不够，坐下看背后有没有直射窗光。',
  other: '看看墙面和角落，有没有潮痕、空鼓或补漆色差。',
}
const tourStops = computed(() => {
  const rooms = listingReport.value.rooms
  const preferred: RoomFunction[] = ['living', 'bedroom', 'kitchen', 'bathroom', 'study']
  const ordered = preferred
    .map((type) => rooms.find((room) => room.functionType === type))
    .filter((room): room is (typeof rooms)[number] => Boolean(room))
  const seen = new Set(ordered.map((room) => room.id))
  return [...ordered, ...rooms.filter((room) => !seen.has(room.id))].slice(0, 6)
})

const arrival = ref<{
  roomId: string
  roomName: string
  hint: string
  sunlight: string
  areaM2: number
  furnitureCount: number
  windowCount: number
  nextRoomId: string | null
  nextRoomName: string
  nextRoomFunctionLabel: string
} | null>(null)
let arrivalTimer: ReturnType<typeof globalThis.setTimeout> | null = null

function showArrival(roomId: string, roomName: string, functionKey: RoomFunction): void {
  const reportRoom = listingReport.value.rooms.find((room) => room.id === roomId)
  const index = tourStops.value.findIndex((room) => room.id === roomId)
  const nextStop = index >= 0 ? tourStops.value[index + 1] ?? null : tourStops.value[0] ?? null
  arrival.value = {
    roomId,
    roomName,
    hint: ARRIVAL_HINTS[functionKey] ?? ARRIVAL_HINTS.other,
    sunlight: reportRoom?.sunlight ?? '采光待核',
    areaM2: reportRoom?.areaM2 ?? 0,
    furnitureCount: layout.value.furniture.filter((item) => item.roomId === roomId).length,
    windowCount: reportRoom?.windowCount ?? 0,
    nextRoomId: nextStop?.id ?? null,
    nextRoomName: nextStop?.displayName ?? '',
    nextRoomFunctionLabel: nextStop?.functionLabel ?? '',
  }
  if (arrivalTimer !== null) globalThis.clearTimeout(arrivalTimer)
  arrivalTimer = globalThis.setTimeout(() => {
    arrival.value = null
    arrivalTimer = null
  }, 6800)
}

function nextTourStop(): void {
  const nextId = arrival.value?.nextRoomId
  if (!nextId) return
  stageRef.value?.focusRoom(
    nextId,
    cameraPreset.value === 'walkthrough',
    arrival.value?.nextRoomName,
    arrival.value?.nextRoomFunctionLabel,
  )
  if (cameraPreset.value !== 'walkthrough') {
    const target = listingReport.value.rooms.find((room) => room.id === nextId)
    if (target) showArrival(target.id, target.displayName, target.functionType)
  }
}

function roomAtWalkPose(): Room | null {
  const pose = viewerStore.walkPose
  if (!pose) return null
  const x = pose.x * 100
  const z = pose.z * 100
  return (
    layout.value.rooms.find(
      (room) => x >= room.x && x <= room.x + room.width && z >= room.y && z <= room.y + room.height,
    ) ?? null
  )
}

const APPOINTMENT_SLOTS = ['周六上午 10:00', '周六下午 15:00', '工作日晚间 19:30']

function slotSummary(slot: string) {
  return tourStore.slots.find((item) => item.slot === slot)
}

function slotTaken(slot: string): number {
  return slotSummary(slot)?.taken ?? 0
}

function slotFull(slot: string): boolean {
  const summary = slotSummary(slot)
  return summary ? !summary.available : false
}

const listingReport = computed(() => buildListingReport(layout.value, listingProfile.value))
const guestMatch = computed(() => matchGuestPreference(listingProfile.value, guestPreference.value))

const tourRooms = computed(() =>
  listingReport.value.rooms.map((room) => ({
    id: room.id,
    name: room.displayName,
    color: layout.value.rooms.find((item) => item.id === room.id)?.color ?? 'transparent',
    functionKey: room.functionType,
    functionLabel: room.functionLabel,
    area: room.areaM2.toFixed(1),
    doors: room.doorCount,
    windows: room.windowCount,
    furniture: layout.value.furniture.filter((item) => item.roomId === room.id).length,
  })),
)
const tourTotals = computed(() => ({
  rooms: layout.value.rooms.length,
  area: listingReport.value.totalAreaM2.toFixed(1),
  furniture: layout.value.furniture.length,
  doors: layout.value.doors.length,
}))

watch(
  () => viewerStore.walkPose,
  () => {
    if (cameraPreset.value !== 'walkthrough') return
    const room = roomAtWalkPose()
    if (!room) return
    if (arrival.value?.roomId === room.id) return
    const guestRoom = tourRooms.value.find((item) => item.id === room.id)
    if (!guestRoom) return
    showArrival(guestRoom.id, guestRoom.name, guestRoom.functionKey)
  },
)

async function refreshMineBooking(): Promise<void> {
  if (!myBookingId.value) return
  const before = tourStore.myBooking?.status
  const booking = await tourStore.refreshMine(myBookingId.value)
  if (!booking) {
    myBookingId.value = ''
    appointmentSubmitted.value = false
    return
  }
  appointmentSlot.value = booking.slot
  appointmentName.value = booking.name
  appointmentSubmitted.value = booking.status !== 'CANCELLED'
  if (before === 'PENDING' && booking.status === 'CONFIRMED') {
    feedback.notify({
      tone: 'success',
      title: '房东已确认看房',
      message: `${booking.slot} 已确认，按时间到楼栋入口；临时改期先在站内说一声。`,
    })
  }
  if (before && before !== 'CANCELLED' && booking.status === 'CANCELLED') {
    feedback.notify({
      tone: 'warning',
      title: '预约已取消',
      message: '房东释放了这个时段，可以重新选一个时间。',
    })
  }
}

function loadMyBooking(): void {
  try {
    const raw = globalThis.localStorage?.getItem('landlord-sandbox:tour-booking')
    if (!raw) return
    const record = JSON.parse(raw) as { id?: string; layoutId?: string; slot?: string; name?: string }
    if (!record.id || record.layoutId !== layout.value.id) return
    myBookingId.value = record.id
    appointmentSubmitted.value = false
    appointmentName.value = record.name ?? appointmentName.value
    if (record.slot) appointmentSlot.value = record.slot
    void refreshMineBooking()
  } catch {
    // 本机快照只用于回显，坏数据不影响重新预约。
  }
}

function stopBookingPoll(): void {
  if (bookingPoll !== null) globalThis.clearInterval(bookingPoll)
  bookingPoll = null
}

function startBookingPoll(): void {
  stopBookingPoll()
  bookingPoll = globalThis.setInterval(() => {
    if (!guestMode.value) return
    void tourStore.loadSlots(layout.value.id)
    if (myBookingId.value) void refreshMineBooking()
  }, 15_000)
}

function locateGuestRoom(roomId: string): void {
  guestReportOpen.value = false
  const target = listingReport.value.rooms.find((room) => room.id === roomId)
  void nextTick(() => {
    stageRef.value?.setPreset('birdseye')
    // preset watcher 会在同一 tick 再应用一次机位；等它落定后再聚焦，避免被拉回全景。
    globalThis.setTimeout(
      () => stageRef.value?.focusRoom(roomId, false, target?.displayName, target?.functionLabel),
      120,
    )
  })
}

function closeGuestReport(): void {
  guestReportOpen.value = false
}

async function bookTour(): Promise<void> {
  if (appointmentSubmitted.value || tourStore.saving) return
  const name = appointmentName.value.trim()
  if (!name) {
    feedback.notify({
      tone: 'error',
      title: '还差一个称呼',
      message: '留一个称呼就行，房东确认时只用站内联系你。',
    })
    return
  }
  if (slotFull(appointmentSlot.value)) {
    feedback.notify({
      tone: 'error',
      title: '这个时段已满',
      message: `${appointmentSlot.value} 已约满，换一个时段吧。`,
    })
    return
  }
  const booking = await tourStore.create({
    layoutId: layout.value.id,
    layoutName: layout.value.name,
    slot: appointmentSlot.value,
    name,
    note: '来自 3D 参观页',
  })
  if (!booking) {
    feedback.notify({
      tone: 'error',
      title: '预约没提交成功',
      message: tourStore.error || '后端暂时不可用，请稍后重试或直接在站内联系房东。',
    })
    return
  }
  const record = {
    id: booking.id,
    layoutId: layout.value.id,
    layoutName: layout.value.name,
    slot: booking.slot,
    name: booking.name,
    at: booking.createdAt,
  }
  try {
    globalThis.localStorage?.setItem('landlord-sandbox:tour-booking', JSON.stringify(record))
  } catch {
    /* 隐私模式写不进去也不影响提交回执 */
  }
  appointmentSubmitted.value = true
  myBookingId.value = booking.id
  startBookingPoll()
  feedback.notify({
    tone: 'success',
    title: '看房意向已提交',
    message: `${appointmentSlot.value} 已进入房东待办，确认后会收到站内消息。`,
    detail: `预约号 ${booking.id}`,
  })
}

function enterGuidedTour(): void {
  tourCollapsed.value = true
  choosePreset('walkthrough')
  feedback.notify({
    tone: 'info',
    title: '进入第一人称导览',
    message: '点击画面锁定鼠标，WASD 行走；先看客厅采光，再去卧室和厨房。',
  })
}

function leaveGuest(): void {
  guestMode.value = false
  if (globalThis.location.hash.startsWith('#/viewer')) {
    globalThis.history.replaceState(null, '', '#/viewer')
  }
}


const unitSummaries = computed(() =>
  layout.value.rooms
    .filter((room) =>
      room.functionType
        ? !['corridor', 'kitchen', 'toilet', 'bathroom'].includes(room.functionType)
        : !room.name.includes('走廊'),
    )
    .map((room) => {
      const tenant = tenants.value.find((candidate) => candidate.roomId === room.id)
      const hasRepair = tenant
        ? openRepairs.value.some((repair) => repair.tenantId === tenant.id)
        : false
      const status = !tenant
        ? '空置'
        : tenant.role === 'prospect'
          ? '看房中'
          : hasRepair
            ? '待维修'
            : tenant.rentStatus === 'OVERDUE'
              ? '租金逾期'
              : '已出租'
      return {
        id: room.id,
        name: room.name,
        color: room.color,
        status,
        tenantName: tenant?.name ?? '',
        tone: status === '租金逾期' ? 'danger' : status === '待维修' ? 'amber' : status === '看房中' ? 'blue' : 'sage',
      }
    }),
)

function stopPlayback(): void {
  playing.value = false
  if (playTimer !== null) {
    window.clearInterval(playTimer)
    playTimer = null
  }
}

function togglePlayback(): void {
  if (playing.value) {
    stopPlayback()
    return
  }
  followSun.value = true
  if (time.value >= 21.9) time.value = 6
  playing.value = true
  playTimer = window.setInterval(() => {
    time.value = Math.min(22, Number((time.value + 0.12).toFixed(2)))
    if (time.value >= 22) stopPlayback()
  }, 150)
}

function onTimeInput(): void {
  stopPlayback()
  if (followSun.value) {
    manualAzimuth.value = derived.value.azimuth
    manualElevation.value = derived.value.elevation
  }
}

function toggleFollow(): void {
  followSun.value = !followSun.value
  if (followSun.value) {
    manualAzimuth.value = derived.value.azimuth
    manualElevation.value = derived.value.elevation
  }
}

function onAzimuthInput(event: Event): void {
  followSun.value = false
  stopPlayback()
  manualAzimuth.value = Number((event.target as HTMLInputElement).value)
}

function onElevationInput(event: Event): void {
  followSun.value = false
  stopPlayback()
  manualElevation.value = Number((event.target as HTMLInputElement).value)
}

function resetCamera(): void {
  stageRef.value?.resetCamera()
}

async function takeSnapshot(): Promise<void> {
  if (snapshotting.value) return
  const imageDataUrl = stageRef.value?.captureSnapshot()
  if (!imageDataUrl) {
    feedback.notify({
      tone: 'error',
      title: '快照失败',
      message: '当前 WebGL 画布还不可用，请稍后重试。',
    })
    return
  }
  snapshotting.value = true
  const tenant = activeTenant.value
  const created = await operations.createSnapshot({
    layoutId: layout.value.id,
    roomId: tenant?.roomId ?? null,
    tenantId: tenant?.id ?? null,
    repairId: gameplay.latestRepair?.id ?? null,
    cameraPreset: cameraPreset.value,
    floorLevel: floorLevel.value,
    timeOfDay: time.value,
    azimuth: azimuth.value,
    elevation: elevation.value,
    imageDataUrl,
    caption: tenant ? `${tenant.roomLabel} · ${tenant.name} 现场快照` : '全屋现场快照',
  })
  snapshotting.value = false
  if (!created) {
    feedback.notify({
      tone: 'error',
      title: '快照未归档',
      message: operations.error || '后端未返回快照记录。',
    })
    return
  }
  feedback.notify({
    tone: 'success',
    title: '现场快照已归档',
    message: `已绑定 ${tenant?.roomLabel ?? '全屋'}，可关联纠纷案卷或导出包。`,
    detail: `${created.id} · SHA-256 ${created.imageDigest.slice(0, 12)}…`,
  })
}

function choosePreset(preset: CameraPresetId): void {
  if (stageRef.value) {
    stageRef.value.setPreset(preset)
  } else {
    viewerStore.setCameraPreset(preset)
  }
}

function chooseFloor(level: FloorLevel): void {
  viewerStore.setFloorLevel(level)
}

function chooseWallMode(mode: WallDisplayMode): void {
  viewerStore.setWallMode(mode)
}

function cycleWallMode(step: number): void {
  const index = wallModeSequence.indexOf(wallMode.value)
  const next = wallModeSequence[(index + step + wallModeSequence.length) % wallModeSequence.length]
  chooseWallMode(next)
}

function toggleRoof(): void {
  if (!roofVisible.value) {
    // Showing the roof only makes sense with full-height walls.
    viewerStore.setWallMode('full')
    viewerStore.setRoofVisible(true)
    return
  }
  viewerStore.setRoofVisible(false)
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  if (!element) return false
  const tag = element.tagName
  return (
    ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(tag) ||
    element.isContentEditable ||
    Boolean(element.closest('[contenteditable="true"]'))
  )
}

function onViewerKeydown(event: KeyboardEvent): void {
  if (walkState.value.active || isInteractiveTarget(event.target)) return
  if (event.ctrlKey || event.metaKey || event.altKey) return
  const key = event.key.toLowerCase()
  if (key === 'home' || key === 'end') {
    event.preventDefault()
    cycleWallMode(key === 'home' ? -1 : 1)
    return
  }
  if (key === 'q' || key === 'e') {
    event.preventDefault()
    stageRef.value?.rotateCamera(key === 'q' ? 'left' : 'right')
    return
  }
  if (key === 'z' || key === 'x') {
    event.preventDefault()
    stageRef.value?.zoomCamera(key === 'z' ? 1.12 : 0.89)
    return
  }
  if (key === 't') {
    event.preventDefault()
    stageRef.value?.topView()
    return
  }
  const panKeys: Record<string, 'left' | 'right' | 'up' | 'down' | 'forward' | 'back'> = {
    a: 'left',
    d: 'right',
    w: 'forward',
    s: 'back',
  }
  const direction = panKeys[key]
  if (direction) {
    event.preventDefault()
    nudgeCamera(direction)
  }
}

function nudgeCamera(direction: 'left' | 'right' | 'up' | 'down' | 'forward' | 'back'): void {
  viewerStore.nudgeCamera(direction)
}

onMounted(() => {
  window.addEventListener('keydown', onViewerKeydown)
  refreshAndApplySmart()
  if (import.meta.env.DEV) {
    ;(window as unknown as Record<string, unknown>).__viewerSmart = () => ({
      outputs: { ...smartOutputs.value },
      values: { ...floorplan.smartValues },
      lights: { ...viewerStore.interactionState.lights },
      doors: { ...viewerStore.interactionState.doors },
      setDoor: (doorId: string, angle: DoorOpenAngle) => viewerStore.setDoorAngle(doorId, angle),
      setLight: (roomId: string, on: boolean) => viewerStore.setLightPower(`light-${roomId}`, on),
    })
  }
  if (guestMode.value) {
    void floorplan.loadListingProfile(layout.value.id)
    loadGuestPreference()
    tourStore.loadSlots(layout.value.id)
    loadMyBooking()
    startBookingPoll()
  }
})
watch(
  () => layout.value.id,
  (id) => {
    if (guestMode.value && id) {
      void floorplan.loadListingProfile(id)
      loadGuestPreference()
      tourStore.loadSlots(id)
      appointmentSubmitted.value = false
      loadMyBooking()
      startBookingPoll()
    }
  },
)
onBeforeUnmount(stopPlayback)
onBeforeUnmount(() => window.removeEventListener('keydown', onViewerKeydown))
onBeforeUnmount(() => document.body.classList.remove('walk-immersive'))
onBeforeUnmount(stopBookingPoll)
onBeforeUnmount(() => {
  if (arrivalTimer !== null) globalThis.clearTimeout(arrivalTimer)
})
onBeforeUnmount(() => {
  if (washerTimer !== null) window.clearTimeout(washerTimer)
  if (sleepTimer !== null) window.clearTimeout(sleepTimer)
})
</script>

<template>
  <section class="viewer-view">
    <PageHeader
      index="02"
      eyebrow="Spatial Preview"
      title="空间漫游"
      subtitle="户型 JSON 即刻转换为可旋转的 3D 空间。屋顶默认参与遮挡，切换楼层与时间可观察太阳高度角、邻栋遮挡与室内灯光的联动。"
    >
      <template #actions>
        <div v-if="guestMode" class="guest-badge">租客参观 · 只读</div>
        <div class="live-badge">
          <span></span>
          LIVE GEOMETRY
          <em class="mono">V{{ layout.version }}</em>
        </div>
        <button type="button" class="btn" @click="emit('navigate', 'floorplan')">
          <AppIcon name="floorplan" :size="14" />
          返回 2D 平面
        </button>
      </template>
    </PageHeader>

    <div class="viewer-workspace">
      <ViewerStage
        ref="stageRef"
        :time="time"
        :azimuth="azimuth"
        :elevation="elevation"
        @walk-state="onWalkState"
        @walk-focus="walkFocus = $event"
        @walk-posture="onWalkPosture"
      />

      <GuestListingReport
        v-if="guestMode && guestReportOpen"
        :report="listingReport"
        :profile="listingProfile"
        :preference="guestPreference"
        :match="guestMatch"
        :slots="tourStore.slots"
        :booking="tourMine"
        :booking-label="bookingButtonLabel"
        :booking-message="tourMineMessage"
        :submitted="appointmentSubmitted"
        :saving="tourStore.saving"
        v-model:selected-slot="appointmentSlot"
        v-model:guest-name="appointmentName"
        @update:preference="guestPreference = $event"
        @close="closeGuestReport"
        @locate="locateGuestRoom"
        @book="bookTour"
      />

      <div class="scene-overlay" :class="{ 'is-walking': walkActive }">
        <div class="scene-top-left">
          <div class="scene-id">
            <span class="scene-id__mark"><AppIcon name="cube" :size="16" /></span>
            <div>
              <span class="scene-id__eyebrow mono">SPACE / 3D VIEW</span>
              <strong>{{ layout.name }}</strong>
            </div>
            <span class="scene-id__index mono">02</span>
          </div>

          <section v-if="!guestMode" class="light-card">
            <header class="light-card__head">
              <div class="light-card__title">
                <span class="light-card__sun"><AppIcon name="sun" :size="15" /></span>
                <span>
                  <strong>日光控制</strong>
                  <small class="mono">SUNLIGHT SIMULATION</small>
                </span>
              </div>
              <button
                type="button"
                class="play-button"
                :class="{ 'is-playing': playing }"
                :aria-label="playing ? '暂停日轨' : '播放日轨'"
                @click="togglePlayback"
              >
                <AppIcon :name="playing ? 'pause' : 'play'" :size="12" />
              </button>
            </header>

            <div class="time-display">
              <div>
                <span class="mono">LOCAL TIME</span>
                <strong class="mono">{{ timeLabel }}</strong>
              </div>
              <span class="phase-chip">{{ phase }}</span>
            </div>

            <div class="range-track-block">
              <input
                v-model.number="time"
                class="range range--time"
                type="range"
                min="6"
                max="22"
                step="0.25"
                :style="timeSliderStyle"
                aria-label="时间"
                @input="onTimeInput"
              />
              <div class="range-labels mono">
                <span>06:00</span>
                <span>12:00</span>
                <span>18:00</span>
                <span>22:00</span>
              </div>
            </div>

            <div class="sun-metrics">
              <div>
                <span>方位角</span>
                <strong class="mono">{{ Math.round(azimuth) }}°</strong>
              </div>
              <div>
                <span>高度角</span>
                <strong class="mono">{{ Math.round(elevation) }}°</strong>
              </div>
              <div>
                <span>有效高度</span>
                <strong class="mono">{{ effectiveElevation }}°</strong>
              </div>
            </div>

            <div class="floor-control">
              <div class="floor-control__head">
                <span>楼层设置</span>
                <em class="mono">{{ floorProfile.label }}</em>
              </div>
              <div class="floor-segments" role="group" aria-label="楼层设置">
                <button
                  v-for="option in floorOptions"
                  :key="option.id"
                  type="button"
                  class="floor-segment"
                  :class="{ 'is-active': floorLevel === option.id }"
                  :title="option.hint"
                  @click="chooseFloor(option.id)"
                >
                  {{ option.label }}
                </button>
              </div>
              <p class="floor-control__hint">{{ floorProfile.occlusionLabel }}</p>
            </div>

            <button type="button" class="follow-row" @click="toggleFollow">
              <span class="follow-row__copy">
                <strong>跟随太阳轨迹</strong>
                <small>{{ followSun ? '时间与光照方向实时映射' : '光照方向已手动锁定' }}</small>
              </span>
              <span class="switch" :class="{ 'is-on': followSun }"><i></i></span>
            </button>

            <div class="angle-controls" :class="{ 'is-auto': followSun }">
              <label>
                <span>
                  方位角
                  <em class="mono">{{ Math.round(azimuth) }}°</em>
                </span>
                <input
                  class="range range--manual"
                  type="range"
                  min="0"
                  max="360"
                  step="1"
                  :value="Math.round(azimuth)"
                  :style="azimuthSliderStyle"
                  aria-label="方位角"
                  @input="onAzimuthInput"
                />
              </label>
              <label>
                <span>
                  高度角
                  <em class="mono">{{ Math.round(elevation) }}°</em>
                </span>
                <input
                  class="range range--manual"
                  type="range"
                  min="10"
                  max="80"
                  step="1"
                  :value="Math.round(elevation)"
                  :style="elevationSliderStyle"
                  aria-label="高度角"
                  @input="onElevationInput"
                />
              </label>
            </div>

            <div class="light-card__foot">
              <span><i></i> 主光源 + 半球环境光</span>
              <span class="mono">06:00—22:00</span>
            </div>
          </section>
        </div>

        <aside v-if="guestMode" class="tour-panel" :class="{ 'is-collapsed': tourCollapsed }">
          <div v-if="tourCollapsed" class="tour-pill">
            <div class="tour-pill__copy">
              <span class="tour-panel__eyebrow mono">GUEST TOUR</span>
              <strong>{{ layout.name }}</strong>
              <small class="mono">{{ tourTotals.rooms }} 间 · {{ tourTotals.area }} ㎡</small>
              <small v-if="tourMine" class="tour-pill__booking" :class="`is-${tourMine.status.toLowerCase()}`">
                预约 {{ tourMine.slot }} · {{ tourStatusLabel }}
              </small>
            </div>
            <div class="tour-pill__actions">
              <button type="button" @click="guestReportOpen = true">房源报告</button>
              <button type="button" @click="tourCollapsed = false">展开</button>
              <button type="button" class="is-primary" @click="enterGuidedTour">进屋走一圈</button>
            </div>
          </div>

          <template v-else>
          <header class="tour-panel__head">
            <div>
              <span class="tour-panel__eyebrow mono">GUEST TOUR / 租客参观</span>
              <strong>{{ layout.name }}</strong>
              <p class="mono">{{ tourTotals.rooms }} 间 · {{ tourTotals.area }} ㎡ · {{ tourTotals.furniture }} 件家具 · {{ tourTotals.doors }} 门</p>
            </div>
            <div class="tour-panel__head-actions">
              <button type="button" class="tour-panel__report" @click="guestReportOpen = true">房源报告</button>
              <button type="button" class="tour-panel__collapse" aria-label="收起参观面板" @click="tourCollapsed = true">
                —
              </button>
              <button type="button" class="tour-panel__leave" @click="leaveGuest()">退出参观</button>
            </div>
          </header>

          <div class="tour-tabs" role="tablist">
            <button
              type="button"
              :class="{ 'is-active': tourTab === 'rooms' }"
              @click="tourTab = 'rooms'"
            >
              房屋构造
            </button>
            <button
              type="button"
              :class="{ 'is-active': tourTab === 'book' }"
              @click="tourTab = 'book'"
            >
              预约看房
            </button>
          </div>

          <div v-if="tourTab === 'rooms'" class="tour-rooms">
            <button type="button" class="tour-walk-cta" @click="enterGuidedTour">
              <span>进入第一人称导览</span>
              <small>WASD 行走 · 鼠标转向 · 点击画面锁定</small>
            </button>
            <div class="tour-stops">
              <span><i></i>先看客厅采光</span>
              <span><i></i>再核对卧室尺寸</span>
              <span><i></i>最后看厨房操作线</span>
            </div>
            <div v-for="room in tourRooms" :key="room.id" class="tour-room">
              <span class="tour-room__dot" :style="{ background: room.color }"></span>
              <div class="tour-room__copy">
                <strong>{{ room.name }}</strong>
                <small>{{ room.functionLabel }} · {{ room.area }} ㎡ · {{ room.doors }} 门 {{ room.windows }} 窗</small>
              </div>
              <span class="tour-room__furn mono">{{ room.furniture }} 件</span>
            </div>
            <p class="tour-note">
              面积与门窗按 2D 图纸实时换算，仅作看房前参考。进屋后可走到对应房间核对采光与动线。
            </p>
          </div>

          <div v-else class="tour-book">
            <p class="tour-note">先选一个时间段，房东会带着走一遍户型、家具与采光。</p>
            <div class="tour-slots">
              <button
                v-for="slot in APPOINTMENT_SLOTS"
                :key="slot"
                type="button"
                :class="{ 'is-active': appointmentSlot === slot, 'is-full': slotFull(slot) }"
                :disabled="slotFull(slot)"
                @click="appointmentSlot = slot"
              >
                {{ slot }}
                <small class="mono">{{ slotTaken(slot) }}/2</small>
              </button>
            </div>
            <label class="tour-name">
              <span>称呼 / 联系方式（站内）</span>
              <input v-model="appointmentName" type="text" placeholder="例如：王先生（只留站内称呼）" maxlength="24" />
            </label>
            <button type="button" class="tour-book__submit" :disabled="appointmentSubmitted" @click="bookTour()">
              {{ bookingButtonLabel }}
            </button>
            <div v-if="tourMine" class="tour-book__status" :class="`is-${tourMine.status.toLowerCase()}`">
              <span class="tour-book__status-chip">{{ tourStatusLabel }}</span>
              <p>{{ tourMineMessage }}</p>
              <small class="mono">预约号 {{ tourMine.id }} · {{ tourMine.slot }}</small>
            </div>
            <p v-else-if="appointmentSubmitted" class="tour-book__done">
              已记录：{{ appointmentSlot }}。可继续在 3D 里逛，房东确认后会发来具体楼栋入口。
            </p>
            <p v-else-if="tourStore.error" class="tour-book__error">{{ tourStore.error }}</p>
          </div>
          </template>
        </aside>

        <div class="scene-top-right">
          <button
            v-if="!guestMode"
            type="button"
            class="scene-tool-button scene-tool-button--snapshot"
            :disabled="snapshotting"
            @click="takeSnapshot"
          >
            <AppIcon name="camera" :size="13" />
            {{ snapshotting ? '归档中…' : '现场快照' }}
          </button>
          <div class="wall-modes" role="group" aria-label="墙体显示模式">
            <span class="wall-modes__label mono">WALLS</span>
            <button
              v-for="mode in wallModes"
              :key="mode.id"
              type="button"
              class="wall-mode"
              :class="{ 'is-active': wallMode === mode.id }"
              :aria-pressed="wallMode === mode.id"
              :title="mode.hint"
              @click="chooseWallMode(mode.id)"
            >
              {{ mode.label }}
            </button>
          </div>
          <button
            type="button"
            class="scene-tool-button"
            :class="{ 'is-active': roofVisible }"
            :aria-pressed="roofVisible"
            @click="toggleRoof"
          >
            <AppIcon name="layers" :size="13" />
            {{ roofVisible ? '隐藏屋顶' : '显示屋顶' }}
          </button>
          <button type="button" class="scene-tool-button" @click="resetCamera">
            <AppIcon name="reset" :size="13" />
            重置视角
          </button>
        </div>

        <div class="camera-dock">
          <span class="camera-dock__label mono">CAMERA</span>
          <div class="camera-dock__presets" role="group" aria-label="摄像机机位">
            <button
              v-for="preset in cameraPresets"
              :key="preset.id"
              type="button"
              class="camera-preset"
              :class="{ 'is-active': cameraPreset === preset.id }"
              @click="choosePreset(preset.id)"
            >
              <AppIcon :name="preset.icon" :size="12" />
              {{ preset.label }}
            </button>
          </div>
          <div class="camera-nudge" role="group" aria-label="视角微调">
            <button type="button" aria-label="视角上移" @click="nudgeCamera('up')">↑</button>
            <button type="button" aria-label="视角左移" @click="nudgeCamera('left')">←</button>
            <button type="button" aria-label="视角右移" @click="nudgeCamera('right')">→</button>
            <button type="button" aria-label="视角下移" @click="nudgeCamera('down')">↓</button>
          </div>
        </div>

        <div class="scene-bottom">
          <div class="unit-legend">
            <span class="unit-legend__label mono">ROOMS / {{ unitSummaries.length }}</span>
            <div class="unit-legend__items">
              <div v-for="unit in unitSummaries" :key="unit.id" class="unit" :class="`unit--${unit.tone}`">
                <span class="unit__dot" :style="{ background: unit.color }"></span>
                <strong>{{ unit.name }}</strong>
                <span>{{ unit.tenantName ? `${unit.tenantName} · ` : '' }}{{ unit.status }}</span>
              </div>
            </div>
          </div>
          <div class="render-spec mono">
            <span>WEBGL 2</span>
            <i></i>
            <span>{{ layout.furniture.length }} FURNITURE</span>
            <i></i>
            <span>{{ layout.walls.length }} WALLS</span>
            <i></i>
            <span>ROOF OCCLUDER</span>
          </div>
        </div>

        <div v-if="walkActive" class="walk-hud">
          <Transition name="arrival">
            <div v-if="arrival" class="walk-arrival">
              <span class="walk-arrival__eyebrow mono">已到站 · ROOM ARRIVAL</span>
              <strong>{{ arrival.roomName }}</strong>
              <p>{{ arrival.hint }}</p>
              <div class="walk-arrival__metrics">
                <span>采光<em>{{ arrival.sunlight }}</em></span>
                <span>面积<em class="mono">{{ arrival.areaM2 }} ㎡</em></span>
                <span>家具<em class="mono">{{ arrival.furnitureCount }} 件</em></span>
                <span>窗<em class="mono">{{ arrival.windowCount }}</em></span>
              </div>
              <button v-if="arrival.nextRoomId" type="button" class="walk-arrival__next" @click="nextTourStop">
                下一站 · {{ arrival.nextRoomName }}
                <AppIcon name="arrowRight" :size="12" />
              </button>
            </div>
          </Transition>
          <div v-if="walkLocked" class="walk-crosshair" aria-hidden="true">
            <i></i><i></i>
          </div>
          <div v-if="walkLocked && walkFocus && walkAction" class="walk-focus">
            <kbd>E</kbd>
            <span>{{ walkAction }} · {{ walkFocus.label }}</span>
          </div>
          <div v-if="walkLocked && walkPosture.posture === 'seated'" class="walk-posture">
            <kbd>E</kbd>
            <span>已坐下 · 起身</span>
          </div>
          <div v-if="walkLocked && walkPosture.posture === 'sleeping'" class="walk-sleep">
            <span class="walk-sleep__zzz">z z Z</span>
            <strong>睡到次日 08:00</strong>
            <p>即将自动醒来 · 按 E 立即起身</p>
          </div>
          <div class="walk-card" :class="{ 'is-locked': walkLocked }">
            <span class="walk-card__eyebrow mono">FIRST PERSON / WALKTHROUGH</span>
            <strong>{{ walkLocked ? '正在屋内行走' : '点击画面开始行走' }}</strong>
            <p v-if="!walkLocked">
              WASD 移动 · 鼠标转向 · Shift 疾跑 · 空格 跳跃 · E 开关/坐下/睡觉<br />
              Esc 释放鼠标；也可以直接退出漫游。
            </p>
            <p v-else>WASD 移动 · 鼠标转向 · Shift 疾跑 · 空格 跳跃 · E 开关门灯 · Esc 释放鼠标</p>
            <div v-if="!walkLocked" class="walk-card__actions">
              <button type="button" @click="choosePreset('birdseye')">退出漫游</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.viewer-view {
  display: flex;
  height: 100%;
  min-height: 0;
  flex-direction: column;
  gap: 17px;
  padding: 21px 25px 18px;
  overflow: hidden;
}

.live-badge {
  display: inline-flex;
  min-height: 31px;
  align-items: center;
  gap: 7px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: rgba(250, 248, 241, 0.72);
  color: var(--ink-50);
  font-family: var(--font-mono);
  font-size: 7px;
  font-weight: 600;
  letter-spacing: 0.05em;
}

.live-badge > span {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--sage);
  box-shadow: 0 0 0 3px rgba(93, 123, 104, 0.1);
}

.live-badge em {
  color: var(--ink-35);
  font-size: 7px;
  font-style: normal;
}

.viewer-workspace {
  position: relative;
  min-height: 0;
  flex: 1;
  overflow: hidden;
  border: 1px solid rgba(40, 54, 45, 0.11);
  border-radius: 19px;
  background: #dce7e1;
  box-shadow: var(--shadow-card);
  animation: viewer-in 500ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
}

@keyframes viewer-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}

.scene-overlay {
  position: absolute;
  z-index: 3;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 17px;
  pointer-events: none;
}

.scene-overlay.is-walking > .scene-top-left,
.scene-overlay.is-walking > .scene-top-right,
.scene-overlay.is-walking > .camera-dock,
.scene-overlay.is-walking > .scene-bottom {
  display: none;
}

.walk-arrival {
  position: absolute;
  top: 84px;
  left: 50%;
  width: min(380px, calc(100% - 36px));
  padding: 10px 14px 11px;
  border: 1px solid rgba(190, 226, 255, 0.32);
  border-radius: 11px;
  background: linear-gradient(180deg, rgba(20, 35, 52, 0.9), rgba(15, 26, 40, 0.82));
  box-shadow: 0 14px 36px rgba(6, 14, 24, 0.35);
  color: #e8f2fb;
  transform: translateX(-50%);
  backdrop-filter: blur(12px);
  pointer-events: auto;
}
.walk-arrival__eyebrow {
  color: rgba(180, 214, 240, 0.56);
  font-size: 7px;
  letter-spacing: 0.16em;
}
.walk-arrival strong {
  display: block;
  margin-top: 2px;
  font-size: 15px;
  letter-spacing: 0.02em;
}
.walk-arrival p {
  margin: 3px 0 0;
  color: #b9cddd;
  font-size: 9px;
  line-height: 1.55;
}
.walk-arrival__metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 5px;
  margin-top: 7px;
  padding-top: 7px;
  border-top: 1px solid rgba(190, 226, 255, 0.16);
}
.walk-arrival__metrics span {
  display: grid;
  gap: 1px;
  color: rgba(180, 214, 240, 0.58);
  font-size: 7px;
}
.walk-arrival__metrics em {
  color: #e8f2fb;
  font-size: 9px;
  font-style: normal;
}
.walk-arrival__next {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 30px;
  margin-top: 8px;
  padding: 0 10px;
  border: 1px solid rgba(190, 226, 255, 0.3);
  border-radius: 999px;
  background: transparent;
  color: #e8f2fb;
  font-size: 9px;
}
.walk-arrival__next:hover {
  border-color: #e4623f;
  color: #ffb49b;
}
.arrival-enter-active,
.arrival-leave-active {
  transition: opacity 0.26s ease, transform 0.26s ease;
}
.arrival-enter-from,
.arrival-leave-to {
  opacity: 0;
  transform: translate(-50%, -8px);
}

.walk-hud {
  position: absolute;
  z-index: 5;
  inset: 0;
  display: flex;  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.walk-card {
  display: flex;
  max-width: min(360px, calc(100% - 32px));
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 18px 22px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 16px;
  background: rgba(18, 31, 25, 0.78);
  box-shadow: 0 18px 44px rgba(12, 22, 17, 0.28);
  color: #fbf5e6;
  text-align: center;
  backdrop-filter: blur(14px);
}

.walk-card__eyebrow {
  color: rgba(255, 248, 234, 0.48);
  font-size: 7px;
  letter-spacing: 0.14em;
}

.walk-card strong {
  font-size: 15px;
  letter-spacing: 0.01em;
}

.walk-card p {
  margin: 0;
  color: rgba(255, 248, 234, 0.72);
  font-size: 9px;
  line-height: 1.75;
}

.walk-card__actions {
  margin-top: 5px;
  pointer-events: auto;
}

.walk-card__actions button {
  min-height: 29px;
  padding: 0 13px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.08);
  color: #fbf5e6;
  font-size: 9px;
  cursor: pointer;
}

.walk-card__actions button:hover {
  background: rgba(255, 255, 255, 0.16);
}

.walk-card.is-locked {
  position: absolute;
  top: 15px;
  left: 50%;
  flex-direction: row;
  gap: 9px;
  padding: 7px 14px;
  border-radius: 999px;
  transform: translateX(-50%);
}

.walk-card.is-locked strong {
  font-size: 10px;
  white-space: nowrap;
}

.walk-card.is-locked p {
  font-size: 8px;
  white-space: nowrap;
}

.walk-card.is-locked .walk-card__eyebrow {
  display: none;
}

.walk-crosshair {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 18px;
  height: 18px;
  transform: translate(-50%, -50%);
}

.walk-crosshair i {
  position: absolute;
  background: rgba(255, 251, 240, 0.82);
  box-shadow: 0 0 4px rgba(20, 32, 25, 0.4);
}

.walk-crosshair i:first-child {
  top: 8px;
  left: 0;
  width: 18px;
  height: 1px;
}

.walk-crosshair i:last-child {
  top: 0;
  left: 8px;
  width: 1px;
  height: 18px;
}

.walk-focus {
  position: absolute;
  top: calc(50% + 24px);
  left: 50%;
  display: flex;
  max-width: min(360px, calc(100% - 40px));
  align-items: center;
  gap: 7px;
  padding: 6px 10px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 999px;
  background: rgba(18, 31, 25, 0.74);
  color: rgba(255, 250, 239, 0.86);
  font-size: 8px;
  transform: translateX(-50%);
  backdrop-filter: blur(8px);
}

.walk-focus kbd {
  display: inline-flex;
  min-width: 17px;
  height: 17px;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(255, 255, 255, 0.28);
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.1);
  color: #fff8e8;
  font-family: var(--font-mono);
  font-size: 7px;
}

.walk-focus span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.walk-posture {
  position: absolute;
  bottom: 118px;
  left: 50%;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 12px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 999px;
  background: rgba(18, 31, 25, 0.78);
  color: rgba(255, 250, 239, 0.9);
  font-size: 9px;
  transform: translateX(-50%);
  backdrop-filter: blur(8px);
}

.walk-posture kbd {
  display: inline-flex;
  min-width: 17px;
  height: 17px;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(255, 255, 255, 0.28);
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.1);
  font-family: var(--font-mono);
  font-size: 7px;
}

.walk-sleep {
  position: absolute;
  inset: 0;
  z-index: 6;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 8px;
  background: radial-gradient(circle at 50% 44%, rgba(8, 14, 18, 0.82), rgba(3, 6, 9, 0.97) 72%);
  backdrop-filter: blur(9px) saturate(0.7);
  color: rgba(255, 248, 232, 0.92);
  pointer-events: none;
}

.walk-sleep__zzz {
  font-family: var(--font-mono);
  font-size: 20px;
  letter-spacing: 0.28em;
  color: rgba(255, 244, 214, 0.62);
  animation: sleep-float 3.2s ease-in-out infinite;
}

.walk-sleep strong {
  font-size: 15px;
  letter-spacing: 0.22em;
}

.walk-sleep p {
  margin: 0;
  font-size: 9px;
  color: rgba(255, 248, 232, 0.6);
}

@keyframes sleep-float {
  0%,
  100% {
    opacity: 0.35;
    transform: translateY(2px);
  }
  50% {
    opacity: 0.9;
    transform: translateY(-4px);
  }
}


.scene-top-left {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
}

.scene-id,
.light-card,
.gesture-hint,
.scene-tool-button,
.wall-modes,
.unit-legend,
.render-spec,
.tour-panel {
  pointer-events: auto;
}

.scene-id {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 10px 7px 7px;
  border: 1px solid rgba(255, 255, 255, 0.24);
  border-radius: 10px;
  background: rgba(24, 38, 31, 0.72);
  box-shadow: 0 10px 28px rgba(24, 35, 30, 0.12);
  color: #f8f3e6;
  backdrop-filter: blur(12px);
}

.scene-id__mark {
  display: flex;
  width: 27px;
  height: 27px;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.1);
  color: #f6ddce;
}

.scene-id > div {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.scene-id__eyebrow {
  color: rgba(248, 243, 230, 0.45);
  font-size: 6px;
  letter-spacing: 0.11em;
}

.scene-id strong {
  max-width: 220px;
  overflow: hidden;
  font-size: 10px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.scene-id__index {
  margin-left: 9px;
  color: rgba(248, 243, 230, 0.3);
  font-size: 7px;
}

.light-card {
  width: min(286px, calc(100vw - 140px));
  padding: 14px;
  border: 1px solid rgba(49, 63, 54, 0.12);
  border-radius: 14px;
  background: rgba(255, 253, 246, 0.9);
  box-shadow: 0 18px 46px rgba(32, 44, 36, 0.14);
  backdrop-filter: blur(16px);
}

.light-card__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
}

.light-card__title {
  display: flex;
  align-items: center;
  gap: 8px;
}

.light-card__sun {
  display: flex;
  width: 28px;
  height: 28px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #f4e6ca;
  color: #ad7625;
}

.light-card__title > span:last-child {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.light-card__title strong {
  color: var(--ink);
  font-size: 10.5px;
  font-weight: 600;
}

.light-card__title small {
  color: var(--ink-35);
  font-size: 5.8px;
  letter-spacing: 0.07em;
}

.play-button {
  display: flex;
  width: 26px;
  height: 26px;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--line);
  border-radius: 50%;
  color: var(--ink-55);
  transition:
    background-color 150ms ease,
    color 150ms ease;
}

.play-button:hover,
.play-button.is-playing {
  background: var(--ink);
  color: #fff8ed;
}

.time-display {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  margin-top: 12px;
}

.time-display > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.time-display span:first-child {
  color: var(--ink-35);
  font-size: 6px;
  letter-spacing: 0.1em;
}

.time-display strong {
  color: var(--ink);
  font-family: var(--font-serif);
  font-size: 29px;
  font-weight: 500;
  letter-spacing: -0.045em;
  line-height: 1;
}

.phase-chip {
  padding: 3px 7px;
  border-radius: 999px;
  background: var(--panel-muted);
  color: var(--ink-55);
  font-size: 7.5px;
}

.range-track-block {
  margin-top: 12px;
}

.range {
  display: block;
  width: 100%;
  height: 3px;
  margin: 0;
  border-radius: 999px;
  appearance: none;
  background:
    linear-gradient(
      to right,
      var(--accent) 0%,
      var(--accent) var(--fill),
      rgba(59, 70, 61, 0.12) var(--fill),
      rgba(59, 70, 61, 0.12) 100%
    );
  cursor: pointer;
}

.range::-webkit-slider-thumb {
  width: 13px;
  height: 13px;
  border: 2px solid var(--panel-strong);
  border-radius: 50%;
  appearance: none;
  background: var(--accent);
  box-shadow: 0 2px 7px rgba(67, 48, 37, 0.23);
}

.range::-moz-range-thumb {
  width: 11px;
  height: 11px;
  border: 2px solid var(--panel-strong);
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 2px 7px rgba(67, 48, 37, 0.23);
}

.range-labels {
  display: flex;
  justify-content: space-between;
  margin-top: 7px;
  color: var(--ink-30);
  font-size: 5.8px;
}

.sun-metrics {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 1px;
  margin-top: 10px;
  border: 1px solid var(--line-soft);
  border-radius: 7px;
  overflow: hidden;
  background: var(--line-soft);
}

.sun-metrics div {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 7px;
  background: var(--panel-strong);
}

.sun-metrics span {
  color: var(--ink-35);
  font-size: 6.5px;
}

.sun-metrics strong {
  color: var(--ink-65);
  font-size: 8.5px;
  font-weight: 600;
}

.floor-control {
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px solid var(--line-soft);
}

.floor-control__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.floor-control__head span {
  color: var(--ink-40);
  font-size: 6.5px;
}

.floor-control__head em {
  color: var(--ink-35);
  font-size: 5.8px;
  font-style: normal;
}

.floor-segments {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 3px;
  margin-top: 6px;
  padding: 3px;
  border-radius: 7px;
  background: var(--panel-muted);
}

.floor-segment {
  min-height: 23px;
  border-radius: 5px;
  color: var(--ink-45);
  font-family: var(--font-mono);
  font-size: 6.8px;
  font-weight: 600;
  letter-spacing: 0.02em;
  transition:
    background-color 150ms ease,
    color 150ms ease;
}

.floor-segment:hover {
  color: var(--ink);
}

.floor-segment.is-active {
  background: var(--panel-strong);
  color: var(--accent);
  box-shadow: 0 2px 6px rgba(37, 48, 40, 0.08);
}

.floor-control__hint {
  margin: 6px 0 0;
  color: var(--ink-30);
  font-size: 6px;
  line-height: 1.5;
}

.camera-dock {
  position: absolute;
  z-index: 4;
  bottom: 17px;
  left: 50%;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 7px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 10px;
  background: rgba(24, 38, 31, 0.74);
  box-shadow: 0 12px 30px rgba(23, 35, 28, 0.16);
  pointer-events: auto;
  transform: translateX(-50%);
  backdrop-filter: blur(12px);
}

.camera-dock__label {
  padding: 0 3px;
  color: rgba(255, 250, 239, 0.34);
  font-size: 5.8px;
  letter-spacing: 0.08em;
}

.camera-dock__presets {
  display: flex;
  gap: 2px;
}

.camera-preset {
  display: flex;
  min-height: 27px;
  align-items: center;
  gap: 4px;
  padding: 0 7px;
  border-radius: 6px;
  color: rgba(255, 250, 239, 0.56);
  font-size: 7px;
  transition:
    background-color 150ms ease,
    color 150ms ease;
}

.camera-preset:hover {
  background: rgba(255, 255, 255, 0.08);
  color: rgba(255, 250, 239, 0.9);
}

.camera-preset.is-active {
  background: rgba(255, 250, 239, 0.92);
  color: #26372d;
}

.camera-nudge {
  display: grid;
  grid-template-columns: repeat(3, 15px);
  grid-template-rows: repeat(3, 11px);
  gap: 1px;
  padding-left: 5px;
  border-left: 1px solid rgba(255, 255, 255, 0.13);
}

.camera-nudge button {
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 3px;
  color: rgba(255, 250, 239, 0.55);
  font-family: var(--font-mono);
  font-size: 7px;
}

.camera-nudge button:hover {
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
}

.camera-nudge button:first-child {
  grid-area: 1 / 2;
}

.camera-nudge button:nth-child(2) {
  grid-area: 2 / 1;
}

.camera-nudge button:nth-child(3) {
  grid-area: 2 / 3;
}

.camera-nudge button:nth-child(4) {
  grid-area: 3 / 2;
}

.scene-tool-button.is-active {
  border-color: rgba(246, 221, 206, 0.34);
  color: #f6ddce;
}

.follow-row {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 8px;
  margin-top: 11px;
  padding: 8px 0 0;
  border-top: 1px solid var(--line-soft);
  text-align: left;
}

.follow-row__copy {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.follow-row__copy strong {
  color: var(--ink-65);
  font-size: 8.5px;
  font-weight: 600;
}

.follow-row__copy small {
  color: var(--ink-35);
  font-size: 6.5px;
}

.switch {
  display: flex;
  width: 27px;
  height: 16px;
  flex: none;
  align-items: center;
  padding: 2px;
  border-radius: 999px;
  background: var(--line-strong);
  transition: background-color 160ms ease;
}

.switch i {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18);
  transition: transform 160ms ease;
}

.switch.is-on {
  background: var(--sage);
}

.switch.is-on i {
  transform: translateX(11px);
}

.angle-controls {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 10px;
}

.angle-controls.is-auto {
  opacity: 0.58;
}

.angle-controls label {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.angle-controls label > span {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--ink-40);
  font-size: 6.5px;
}

.angle-controls em {
  color: var(--ink-50);
  font-size: 6.5px;
  font-style: normal;
}

.range--manual {
  height: 2px;
  background:
    linear-gradient(
      to right,
      var(--blue) 0%,
      var(--blue) var(--fill),
      rgba(59, 70, 61, 0.12) var(--fill),
      rgba(59, 70, 61, 0.12) 100%
    );
}

.range--manual::-webkit-slider-thumb {
  width: 10px;
  height: 10px;
  background: var(--blue);
}

.range--manual::-moz-range-thumb {
  width: 8px;
  height: 8px;
  background: var(--blue);
}

.light-card__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--line-soft);
  color: var(--ink-30);
  font-size: 6px;
}

.light-card__foot > span:first-child {
  display: flex;
  align-items: center;
  gap: 4px;
}

.light-card__foot i {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: var(--sage);
}

.guest-badge {
  padding: 5px 10px;
  border: 1px solid rgba(231, 97, 63, 0.32);
  border-radius: 999px;
  background: var(--accent-pale);
  color: var(--accent);
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.06em;
}

.tour-panel {
  position: absolute;
  bottom: 44px;
  left: 17px;
  display: flex;
  width: 300px;
  max-height: min(52vh, 440px);
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 14px;
  background: rgba(24, 38, 31, 0.82);
  box-shadow: 0 18px 42px rgba(18, 28, 23, 0.26);
  color: #f6f2e6;
  backdrop-filter: blur(14px);
  overflow: hidden;
}

.tour-panel__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.tour-panel__head strong {
  display: block;
  font-size: 13px;
  letter-spacing: 0.02em;
}

.tour-panel__head p {
  margin: 3px 0 0;
  color: rgba(246, 242, 230, 0.62);
  font-size: 9px;
}

.tour-panel__eyebrow {
  color: #f0b48f;
  font-size: 7px;
  letter-spacing: 0.12em;
}

.tour-panel.is-collapsed {
  top: 66px;
  bottom: auto;
  width: 232px;
  max-height: none;
  gap: 0;
  padding: 9px 10px;
}

.tour-pill {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.tour-pill__copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.tour-pill__copy strong {
  font-size: 11px;
}

.tour-pill__copy small {
  color: rgba(246, 242, 230, 0.58);
  font-size: 8px;
}

.tour-pill__actions {
  display: flex;
  gap: 4px;
}

.tour-pill__actions button {
  flex: 1;
  height: 24px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 6px;
  color: rgba(246, 242, 230, 0.8);
  font-size: 8px;
}

.tour-pill__actions button.is-primary {
  border-color: rgba(231, 97, 63, 0.6);
  background: rgba(231, 97, 63, 0.26);
  color: #ffe2d5;
  font-weight: 600;
}

.tour-panel__head-actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
}

.tour-panel__collapse {
  width: 22px;
  height: 22px;
  border: 1px solid rgba(255, 255, 255, 0.24);
  border-radius: 6px;
  color: rgba(246, 242, 230, 0.7);
  font-size: 12px;
  line-height: 1;
}

.tour-panel__collapse:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
}

.tour-walk-cta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid rgba(231, 97, 63, 0.5);
  border-radius: 9px;
  background: rgba(231, 97, 63, 0.2);
  color: #ffe4d7;
  text-align: left;
}

.tour-walk-cta span {
  font-size: 10px;
  font-weight: 600;
}

.tour-walk-cta small {
  color: rgba(255, 228, 215, 0.62);
  font-size: 7.5px;
}

.tour-walk-cta:hover {
  background: rgba(231, 97, 63, 0.3);
}

.tour-stops {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.tour-stops span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.06);
  color: rgba(246, 242, 230, 0.6);
  font-size: 7.5px;
}

.tour-stops i {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #f0b48f;
}

.tour-panel__report {
  flex: none;
  height: 22px;
  padding: 0 8px;
  border: 1px solid rgba(228, 98, 63, 0.46);
  border-radius: 6px;
  color: #ffc2ad;
  font-size: 8px;
}

.tour-panel__report:hover {
  background: rgba(228, 98, 63, 0.16);
  color: #fff3ed;
}

.tour-panel__leave {
  flex: none;
  height: 22px;
  padding: 0 8px;
  border: 1px solid rgba(255, 255, 255, 0.24);
  border-radius: 6px;
  color: rgba(246, 242, 230, 0.78);
  font-size: 8px;
}

.tour-panel__leave:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
}

.tour-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 3px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.07);
}

.tour-tabs button {
  height: 26px;
  border-radius: 6px;
  color: rgba(246, 242, 230, 0.68);
  font-size: 9px;
}

.tour-tabs button.is-active {
  background: rgba(255, 255, 255, 0.16);
  color: #fff;
  font-weight: 600;
}

.tour-rooms {
  display: flex;
  flex-direction: column;
  gap: 5px;
  overflow-y: auto;
  padding-right: 2px;
}

.tour-room {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 8px;
  border: 1px solid rgba(255, 255, 255, 0.09);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.05);
}

.tour-room__dot {
  width: 7px;
  height: 7px;
  flex: none;
  border-radius: 50%;
}

.tour-room__copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 1px;
}

.tour-room__copy strong {
  font-size: 10px;
}

.tour-room__copy small {
  color: rgba(246, 242, 230, 0.6);
  font-size: 8px;
}

.tour-room__furn {
  flex: none;
  color: rgba(246, 242, 230, 0.72);
  font-size: 8px;
}

.tour-note {
  margin: 2px 0 0;
  color: rgba(246, 242, 230, 0.56);
  font-size: 8px;
  line-height: 1.5;
}

.tour-book {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.tour-slots {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.tour-slots button {
  height: 24px;
  padding: 0 8px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 6px;
  color: rgba(246, 242, 230, 0.72);
  font-size: 8px;
}

.tour-slots button.is-active {
  border-color: rgba(231, 97, 63, 0.6);
  background: rgba(231, 97, 63, 0.22);
  color: #ffd9c8;
  font-weight: 600;
}

.tour-slots button.is-full {
  opacity: 0.42;
  cursor: not-allowed;
  text-decoration: line-through;
}

.tour-slots button small {
  margin-left: 3px;
  color: rgba(246, 242, 230, 0.48);
  font-size: 6.5px;
}

.tour-book__error {
  margin: 0;
  color: #ffb6a4;
  font-size: 8px;
  line-height: 1.4;
}

.tour-name {
  display: flex;
  flex-direction: column;
  gap: 3px;
  color: rgba(246, 242, 230, 0.6);
  font-size: 8px;
}

.tour-name input {
  height: 28px;
  padding: 0 8px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.08);
  color: #fff;
  font-size: 10px;
}

.tour-book__submit {
  height: 30px;
  border-radius: 8px;
  background: var(--accent);
  color: #fff;
  font-size: 10px;
  font-weight: 600;
}

.tour-book__submit:disabled {
  background: rgba(255, 255, 255, 0.14);
  color: rgba(246, 242, 230, 0.6);
}

.tour-book__done {
  margin: 0;
  color: #bfe3c8;
  font-size: 8px;
  line-height: 1.5;
}

.tour-pill__booking {
  color: #9fb9d0;
  font-size: 7px;
  letter-spacing: 0.02em;
}
.tour-pill__booking.is-confirmed { color: #9fe0b0; }
.tour-pill__booking.is-cancelled { color: #e7a8a0; }

.tour-book__status {
  display: grid;
  gap: 3px;
  padding: 7px 8px;
  border-radius: 6px;
  border: 1px solid rgba(156, 196, 255, 0.22);
  background: rgba(24, 34, 48, 0.8);
}
.tour-book__status.is-confirmed {
  border-color: rgba(120, 220, 150, 0.4);
  background: rgba(24, 46, 34, 0.8);
}
.tour-book__status.is-cancelled {
  border-color: rgba(230, 140, 130, 0.4);
  background: rgba(52, 32, 32, 0.8);
}
.tour-book__status-chip {
  width: fit-content;
  padding: 1px 6px;
  border-radius: 99px;
  background: rgba(255, 255, 255, 0.12);
  color: #dfe9f4;
  font-size: 7px;
  letter-spacing: 0.08em;
}
.tour-book__status.is-confirmed .tour-book__status-chip { background: rgba(120, 220, 150, 0.22); color: #bdf0c8; }
.tour-book__status.is-cancelled .tour-book__status-chip { background: rgba(230, 140, 130, 0.2); color: #f2c0b8; }
.tour-book__status p {
  margin: 0;
  color: #d7e3ef;
  font-size: 8px;
  line-height: 1.55;
}
.tour-book__status small { color: #7f93a8; font-size: 7px; }

@media (max-width: 900px) {
  .tour-panel {
    right: 12px;
    bottom: 132px;
    left: 12px;
    width: auto;
    max-height: 46vh;
  }

  .tour-panel.is-collapsed {
    top: auto;
    right: 12px;
    bottom: 132px;
    left: 12px;
    width: auto;
  }
}

.scene-top-right {
  position: absolute;
  top: 17px;
  right: 17px;
  display: flex;
  align-items: center;
  gap: 7px;
}

.wall-modes {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px 5px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 9px;
  background: rgba(24, 38, 31, 0.68);
  box-shadow: 0 8px 20px rgba(23, 35, 28, 0.1);
  backdrop-filter: blur(10px);
}

.wall-modes__label {
  padding: 0 4px 0 2px;
  color: rgba(255, 250, 239, 0.34);
  font-size: 5.6px;
  letter-spacing: 0.08em;
}

.wall-mode {
  min-height: 25px;
  padding: 0 7px;
  border-radius: 6px;
  color: rgba(255, 250, 239, 0.58);
  font-size: 7px;
  transition:
    background-color 150ms ease,
    color 150ms ease;
}

.wall-mode:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
}

.wall-mode.is-active {
  background: rgba(255, 250, 239, 0.92);
  color: #26372d;
  font-weight: 600;
}

.gesture-hint,
.scene-tool-button {
  display: flex;
  min-height: 32px;
  align-items: center;
  gap: 7px;
  padding: 0 10px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 9px;
  background: rgba(24, 38, 31, 0.68);
  color: rgba(255, 250, 239, 0.75);
  font-size: 7.5px;
  box-shadow: 0 8px 20px rgba(23, 35, 28, 0.1);
  backdrop-filter: blur(10px);
}

.gesture-hint__icon {
  color: rgba(255, 250, 239, 0.48);
}

.scene-tool-button {
  transition:
    background-color 160ms ease,
    color 160ms ease;
}

.scene-tool-button:hover {
  background: rgba(24, 38, 31, 0.9);
  color: #fff;
}

.scene-tool-button--snapshot {
  border-color: rgba(231, 97, 63, 0.42);
  background: rgba(102, 50, 35, 0.72);
  color: #ffe8dc;
}

.scene-tool-button--snapshot:disabled {
  opacity: 0.5;
}

.scene-bottom {
  position: absolute;
  right: 17px;
  bottom: 17px;
  left: 17px;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
}

.unit-legend {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 10px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 10px;
  background: rgba(24, 38, 31, 0.7);
  color: rgba(255, 250, 239, 0.72);
  box-shadow: 0 12px 30px rgba(23, 35, 28, 0.1);
  backdrop-filter: blur(12px);
}

.unit-legend__label {
  color: rgba(255, 250, 239, 0.35);
  font-size: 6px;
  letter-spacing: 0.08em;
}

.unit-legend__items {
  display: flex;
  gap: 11px;
}

.unit {
  display: flex;
  align-items: center;
  gap: 5px;
}

.unit__dot {
  width: 7px;
  height: 7px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 2px;
}

.unit strong {
  color: rgba(255, 250, 239, 0.88);
  font-size: 7.5px;
  font-weight: 500;
}

.unit span:last-child {
  color: rgba(255, 250, 239, 0.34);
  font-size: 6px;
}

.render-spec {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(24, 38, 31, 0.52);
  color: rgba(255, 250, 239, 0.38);
  font-size: 5.8px;
  letter-spacing: 0.03em;
  backdrop-filter: blur(10px);
}

.render-spec i {
  width: 2px;
  height: 2px;
  border-radius: 50%;
  background: rgba(255, 250, 239, 0.2);
}

@media (max-width: 1280px) {
  .gesture-hint {
    display: none;
  }

  .unit span:last-child {
    display: none;
  }
}

@media (max-width: 980px) {
  .viewer-view {
    padding: 16px;
  }

  .unit-legend {
    display: none;
  }
}

@media (max-width: 760px) {
  .scene-overlay {
    padding: 10px;
  }

  .scene-top-left {
    max-width: 224px;
  }

  .light-card {
    width: 206px;
    max-height: none;
    padding: 10px;
  }

  .range-track-block,
  .sun-metrics,
  .floor-control,
  .follow-row,
  .angle-controls,
  .light-card__foot {
    display: none;
  }

  .time-display {
    margin-top: 2px;
  }

  .scene-top-right {
    flex-direction: column;
    align-items: flex-end;
    gap: 5px;
  }

  .scene-tool-button {
    min-height: 27px;
    padding: 0 8px;
    font-size: 7px;
  }

  .wall-modes {
    padding: 3px;
  }

  .wall-modes__label {
    display: none;
  }

  .wall-mode {
    min-height: 23px;
    padding: 0 6px;
    font-size: 6.5px;
  }

  .camera-dock {
    right: 10px;
    bottom: 10px;
    left: 10px;
    max-width: none;
    justify-content: center;
    overflow-x: auto;
    transform: none;
  }

  .camera-dock__label,
  .camera-nudge {
    display: none;
  }

  .camera-preset {
    min-height: 25px;
    padding: 0 6px;
    font-size: 6.5px;
    white-space: nowrap;
  }

  .scene-bottom {
    display: none;
  }

  .walk-card {
    padding: 14px 16px;
  }
}

@media (max-height: 760px) {
  .viewer-view {
    padding: 14px 18px 13px;
    gap: 12px;
  }

  .light-card {
    max-height: calc(100vh - 280px);
    overflow-y: auto;
  }

  .angle-controls {
    display: none;
  }
}
</style>
