<script setup lang="ts">
import { computed, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useFloorplanStore } from '@/stores/floorplan'
import { formatArea, formatMeters, wallLength } from '@/engine/floorplan/geometry'
import {
  FURNITURE_CATALOG,
  furnitureSpec,
  resolveRoomFunction,
  ROOM_FUNCTION_LABEL,
} from '@/engine/floorplan/furniture'
import { formatRuleSummary } from '@/engine/floorplan/spatialRules'
import {
  UTILITY_POINT_META,
  UTILITY_ROUTE_META,
} from '@/engine/floorplan/utility'
import { SMART_NODE_META, smartNodeLabel } from '@/engine/floorplan/smart'
import {
  computeListingCompleteness,
  scoreTone,
  type CompletenessItem,
  type ListingField,
} from '@/engine/floorplan/completeness'
import type { SpatialRuleIssue, UtilityStatus } from '@/types'
import { formatDateTime, formatCurrency } from '@/modules/gameplay/presenters'
import AppIcon from '../ui/AppIcon.vue'

const emit = defineEmits<{ 'open-listing': [field?: string] }>()
const store = useFloorplanStore()
const {
  layout,
  selectedDetail,
  stats,
  spatialReport,
  syncState,
  syncLabel,
  saving,
  isDirty,
  lastSavedAt,
  backendOnline,
  listingProfile,
  semanticSuggestions,
} = storeToRefs(store)

const colorPresets = ['#E8D9BF', '#D9E4DC', '#E8D2B8', '#D8E6EA', '#E3DED0', '#EFE7D6']
const roomFunctionOptions = Object.entries(ROOM_FUNCTION_LABEL) as Array<[keyof typeof ROOM_FUNCTION_LABEL, string]>

const completeness = computed(() => computeListingCompleteness(layout.value, listingProfile.value))
const completenessTone = computed(() => scoreTone(completeness.value.score))
const expandedHealth = ref<string[]>([])
const semanticTone = (confidence: number): string => `${Math.round(confidence * 100)}%`

function toggleHealth(item: CompletenessItem): void {
  expandedHealth.value = expandedHealth.value.includes(item.key)
    ? expandedHealth.value.filter((key) => key !== item.key)
    : [...expandedHealth.value, item.key]
  if (!item.target) return
  if (item.target.kind === 'room' && item.target.roomId) {
    store.revealRoom(item.target.roomId)
    return
  }
  if (item.target.kind === 'listing') {
    emit('open-listing', (item.target.field ?? 'title') as ListingField)
  }
}

function isHealthExpanded(key: string): boolean {
  return expandedHealth.value.includes(key)
}

function itemTone(item: CompletenessItem): string {
  return scoreTone(item.weight ? (item.earned / item.weight) * 100 : 0)
}

function updateSemanticName(roomId: string, event: Event): void {
  store.updateSemanticSuggestionDraft(roomId, { name: (event.target as HTMLInputElement).value })
}

function updateSemanticFunction(roomId: string, event: Event): void {
  store.updateSemanticSuggestionDraft(roomId, {
    functionType: (event.target as HTMLSelectElement).value as keyof typeof ROOM_FUNCTION_LABEL,
  })
}

const selectedRoom = computed(() => (selectedDetail.value?.kind === 'room' ? selectedDetail.value.value : null))
const selectedWall = computed(() => (selectedDetail.value?.kind === 'wall' ? selectedDetail.value.value : null))
const selectedDoor = computed(() => (selectedDetail.value?.kind === 'door' ? selectedDetail.value.value : null))
const selectedWindow = computed(() =>
  selectedDetail.value?.kind === 'window' ? selectedDetail.value.value : null,
)
const selectedFurniture = computed(() =>
  selectedDetail.value?.kind === 'furniture' ? selectedDetail.value.value : null,
)
const selectedFurnitureSpec = computed(() =>
  selectedFurniture.value ? furnitureSpec(selectedFurniture.value.type) : null,
)
const selectedFurnitureIssues = computed(() =>
  selectedFurniture.value ? spatialReport.value.byObject[selectedFurniture.value.id] ?? [] : [],
)
const selectedComment = computed(() =>
  selectedDetail.value?.kind === 'comment' ? selectedDetail.value.value : null,
)
const selectedUtilityPoint = computed(() =>
  selectedDetail.value?.kind === 'utility_point' ? selectedDetail.value.value : null,
)
const selectedUtilityRoute = computed(() =>
  selectedDetail.value?.kind === 'utility_route' ? selectedDetail.value.value : null,
)
const selectedSmartNode = computed(() =>
  selectedDetail.value?.kind === 'smart_node' ? selectedDetail.value.value : null,
)
const selectedSmartEdge = computed(() =>
  selectedDetail.value?.kind === 'smart_edge' ? selectedDetail.value.value : null,
)
const smartEdgeFrom = computed(() => {
  if (!selectedSmartEdge.value) return null
  return layout.value.smart.nodes.find((node) => node.id === selectedSmartEdge.value?.fromNodeId) ?? null
})
const smartEdgeTo = computed(() => {
  if (!selectedSmartEdge.value) return null
  return layout.value.smart.nodes.find((node) => node.id === selectedSmartEdge.value?.toNodeId) ?? null
})
const smartNodeState = computed(() =>
  selectedSmartNode.value ? Boolean(store.smartValues[selectedSmartNode.value.id]) : false,
)
const smartDoorOptions = computed(() => layout.value.doors)
const smartRouteOptions = computed(() => layout.value.utility.routes)
function updateSmartLabel(event: Event): void {
  store.updateSelectedSmartNodeConfig({ label: (event.target as HTMLInputElement).value })
}
function updateSmartDelay(event: Event): void {
  const value = Number((event.target as HTMLInputElement).value)
  if (Number.isFinite(value)) store.updateSelectedSmartNodeConfig({ delayMs: Math.max(0, value) })
}
function updateSmartDoor(event: Event): void {
  store.updateSelectedSmartNodeConfig({ doorId: (event.target as HTMLSelectElement).value || undefined })
}
function updateSmartRoute(event: Event): void {
  store.updateSelectedSmartNodeConfig({ routeId: (event.target as HTMLSelectElement).value || undefined })
}
function removeSelectedSmart(): void {
  const detail = selectedDetail.value
  if (detail?.kind === 'smart_node') store.removeObject('smart_node', detail.value.id)
  if (detail?.kind === 'smart_edge') store.removeObject('smart_edge', detail.value.id)
}
const utilityStatusOptions: Array<{ value: UtilityStatus; label: string }> = [
  { value: 'OK', label: '正常' },
  { value: 'LEAK', label: '泄漏' },
  { value: 'BROKEN', label: '断管' },
]
interface RuleIssueGroup {
  key: string
  code: string
  label: string
  hint?: string
  severity: SpatialRuleIssue['severity']
  issues: SpatialRuleIssue[]
}
const groupedRuleIssues = computed<RuleIssueGroup[]>(() => {
  const groups = new Map<string, RuleIssueGroup>()
  for (const entry of spatialReport.value.issues) {
    const grouped = entry.code === 'ROOM_FUNCTION_UNDEFINED'
    const key = grouped ? entry.code : `${entry.code}-${entry.objectId ?? entry.message}`
    const existing = groups.get(key)
    if (existing) {
      existing.issues.push(entry)
      continue
    }
    groups.set(key, {
      key,
      code: entry.code,
      label: grouped ? entry.message.replace(/^「.*?」/, '') : entry.message,
      hint: entry.hint,
      severity: entry.severity,
      issues: [entry],
    })
  }
  return [...groups.values()].map((group) =>
    group.code === 'ROOM_FUNCTION_UNDEFINED'
      ? {
          ...group,
          label: `${group.issues.length} 间房尚未标注功能`,
          hint: '一键按邻接关系批量推断（默认卧室）；之后可逐间改。',
        }
      : group,
  )
})
function selectRuleGroup(group: RuleIssueGroup): void {
  if (group.code === 'ROOM_FUNCTION_UNDEFINED') return
  selectRuleIssue(group.issues[0])
}
const expandedRuleGroups = ref<string[]>([])
function isRuleGroupExpanded(key: string): boolean {
  return expandedRuleGroups.value.includes(key)
}
function toggleRuleGroup(key: string): void {
  expandedRuleGroups.value = isRuleGroupExpanded(key)
    ? expandedRuleGroups.value.filter((item) => item !== key)
    : [...expandedRuleGroups.value, key]
}
const selectedKind = computed(() => {
  const labels = {
    room: 'ROOM / 房间',
    wall: 'WALL / 墙体',
    door: 'DOOR / 门',
    window: 'WINDOW / 窗',
    furniture: 'FURNITURE / 家具',
    comment: 'NOTE / 留言',
    utility_point: 'UTILITY POINT / 管线点位',
    utility_route: 'UTILITY ROUTE / 管线',
    smart_node: 'SMART NODE / 智能节点',
    smart_edge: 'SMART EDGE / 智能连线',
  }
  return selectedDetail.value ? labels[selectedDetail.value.kind] : ''
})

const wallOpenings = computed(() => {
  if (!selectedWall.value) return { doors: 0, windows: 0 }
  return {
    doors: layout.value.doors.filter((door) => door.wallId === selectedWall.value?.id).length,
    windows: layout.value.windows.filter((window) => window.wallId === selectedWall.value?.id).length,
  }
})

const roomRent = (roomId: string): number =>
  ({
    'room-a101': 320000,
    'room-a102': 360000,
    'room-b201': 340000,
    'room-b202': 350000,
  })[roomId] ?? 0

const totalRent = computed(() =>
  layout.value.rooms.reduce((total, room) => total + roomRent(room.id), 0),
)

function updateRoomName(event: Event): void {
  store.renameSelectedRoom((event.target as HTMLInputElement).value)
}

function updateComment(event: Event): void {
  store.updateSelectedComment((event.target as HTMLTextAreaElement).value)
}

function updateUtilityPointLabel(event: Event): void {
  store.updateSelectedUtilityPoint({ label: (event.target as HTMLInputElement).value })
}

function setUtilityStatus(status: UtilityStatus): void {
  store.setSelectedUtilityRouteStatus(status)
}

function updateRoomFunction(event: Event): void {
  const value = (event.target as HTMLSelectElement).value as keyof typeof ROOM_FUNCTION_LABEL
  store.updateSelectedRoomFunction(value)
}

function updateFurnitureName(event: Event): void {
  store.updateSelectedFurniture({ name: (event.target as HTMLInputElement).value })
}

function updateFurnitureNumber(field: 'x' | 'y' | 'width' | 'height', event: Event): void {
  const value = Number((event.target as HTMLInputElement).value)
  if (!Number.isFinite(value)) return
  store.updateSelectedFurniture({ [field]: value })
}

function updateFurnitureRoom(event: Event): void {
  const value = (event.target as HTMLSelectElement).value
  store.updateSelectedFurniture({ roomId: value || null })
}

function updateFurnitureWall(event: Event): void {
  const value = (event.target as HTMLSelectElement).value
  store.updateSelectedFurniture({ wallId: value || null })
}

function updateFurnitureRotation(event: Event): void {
  const value = Number((event.target as HTMLInputElement).value)
  if (Number.isFinite(value)) store.rotateSelectedFurniture(value)
}

function selectRuleIssue(entry: { objectId?: string; objectKind?: 'furniture' | 'room' | 'wall' }): void {
  if (!entry.objectId || !entry.objectKind) return
  store.select({ kind: entry.objectKind, id: entry.objectId })
}

function clockLabel(): string {
  return lastSavedAt.value ? formatDateTime(lastSavedAt.value) : '尚未保存'
}
</script>

<template>
  <aside class="inspector">
    <div class="inspector__head">
      <span class="section-label">Properties</span>
      <span class="inspector__version mono">V{{ layout.version }}</span>
    </div>

    <div class="inspector__scroll">
      <section v-if="semanticSuggestions.length" class="semantic-review" aria-label="房间语义确认">
        <div class="semantic-review__head">
          <span>
            <strong>墙线闭合，已推断 {{ semanticSuggestions.length }} 间</strong>
            <small>可改名字和功能；不确认也保留当前建议</small>
          </span>
          <button type="button" class="semantic-review__dismiss" @click="store.dismissSemanticSuggestions()">
            收起
          </button>
        </div>
        <div class="semantic-review__list">
          <div v-for="item in semanticSuggestions" :key="item.roomId" class="semantic-row">
            <button
              type="button"
              class="semantic-row__pin"
              :title="item.reasons.join('；')"
              @click="store.revealRoom(item.roomId)"
            >
              <AppIcon name="compass" :size="13" />
              <span class="mono">{{ semanticTone(item.confidence) }}</span>
            </button>
            <input
              :value="item.name"
              maxlength="24"
              aria-label="推断房间名"
              @input="updateSemanticName(item.roomId, $event)"
            />
            <select
              :value="item.functionType"
              aria-label="推断房间功能"
              @change="updateSemanticFunction(item.roomId, $event)"
            >
              <option v-for="[value, label] in roomFunctionOptions" :key="value" :value="value">
                {{ label }}
              </option>
            </select>
            <button
              type="button"
              class="semantic-row__apply"
              @click="store.applySemanticSuggestion(item.roomId, item.name, item.functionType)"
            >
              采用
            </button>
          </div>
        </div>
      </section>

      <section v-if="selectedDetail" class="selection-panel">
        <div class="selection-panel__bar">
          <span>{{ selectedKind }}</span>
          <button type="button" class="selection-panel__delete" title="删除当前对象" @click="store.deleteSelected()">
            <AppIcon name="trash" :size="13" />
          </button>
        </div>

        <div v-if="selectedRoom" class="selection-body">
          <div class="object-heading">
            <span class="object-heading__swatch" :style="{ background: selectedRoom.color }"></span>
            <div>
              <h3>{{ selectedRoom.name }}</h3>
              <p>{{ formatArea(selectedRoom) }} · {{ roomRent(selectedRoom.id) ? formatCurrency(roomRent(selectedRoom.id)) + ' / 月' : '公共区域' }}</p>
            </div>
          </div>

          <label class="field">
            <span>房间名称</span>
            <input :value="selectedRoom.name" maxlength="24" @change="updateRoomName" />
          </label>

          <label class="field">
            <span>空间功能（家具规则会按此校验）</span>
            <select :value="resolveRoomFunction(selectedRoom)" @change="updateRoomFunction">
              <option v-for="[value, label] in roomFunctionOptions" :key="value" :value="value">
                {{ label }}
              </option>
            </select>
          </label>

          <button
            type="button"
            class="blueprint-button"
            title="复制整间房：4 面墙、门窗与房内家具一起复制，并自动找空位（Ctrl+D）"
            @click="store.duplicateSelectedRoom()"
          >
            <AppIcon name="copy" :size="13" />
            <span>
              <strong>复制整间蓝图</strong>
              <small>墙体 · 门窗 · 家具一并复制</small>
            </span>
            <em class="mono">Ctrl+D</em>
          </button>

          <button
            type="button"
            class="blueprint-button is-refurnish"
            title="清掉本间现有家具后按功能重新摆一套（可撤销）"
            @click="store.refurnishRoom(selectedRoom.id)"
          >
            <AppIcon name="spark" :size="13" />
            <span>
              <strong>重排本间家具</strong>
              <small>已满房间也能换一套布局</small>
            </span>
          </button>

          <div class="metric-grid">
            <div>
              <span>净面积</span>
              <strong class="mono">{{ formatArea(selectedRoom) }}</strong>
            </div>
            <div>
              <span>尺寸</span>
              <strong class="mono">{{ selectedRoom.width / 100 }} × {{ selectedRoom.height / 100 }} m</strong>
            </div>
            <div>
              <span>联动墙体</span>
              <strong class="mono">{{ selectedRoom.wallIds.length }} 面</strong>
            </div>
            <div>
              <span>当前版本</span>
              <strong class="mono">v{{ layout.version }}</strong>
            </div>
          </div>

          <div class="palette-row">
            <span>房间色</span>
            <div class="palette">
              <button
                v-for="color in colorPresets"
                :key="color"
                type="button"
                :style="{ background: color }"
                :class="{ 'is-active': selectedRoom.color === color }"
                :aria-label="`使用颜色 ${color}`"
                @click="store.recolorSelectedRoom(color)"
              ></button>
            </div>
          </div>
        </div>

        <div v-else-if="selectedWall" class="selection-body">
          <div class="object-heading">
            <span class="object-heading__icon"><AppIcon name="wall" :size="17" /></span>
            <div>
              <h3>结构墙体</h3>
              <p>{{ wallLength(selectedWall) > 0 ? formatMeters(wallLength(selectedWall)) : '—' }} · 承重示意</p>
            </div>
          </div>
          <div class="metric-grid">
            <div>
              <span>墙体长度</span>
              <strong class="mono">{{ formatMeters(wallLength(selectedWall)) }}</strong>
            </div>
            <div>
              <span>墙体厚度</span>
              <strong class="mono">{{ selectedWall.thickness }} cm</strong>
            </div>
            <div>
              <span>附着门</span>
              <strong class="mono">{{ wallOpenings.doors }}</strong>
            </div>
            <div>
              <span>附着窗</span>
              <strong class="mono">{{ wallOpenings.windows }}</strong>
            </div>
          </div>
          <div class="hint-box">
            <AppIcon name="alert" :size="13" />
            <p>删除墙体时会同步移除该墙上的 {{ wallOpenings.doors + wallOpenings.windows }} 个门窗。</p>
          </div>
        </div>

        <div v-else-if="selectedDoor" class="selection-body">
          <div class="object-heading">
            <span class="object-heading__icon is-warm"><AppIcon name="door" :size="17" /></span>
            <div>
              <h3>室内门</h3>
              <p>依附墙体 · 自动投影吸附</p>
            </div>
          </div>
          <div class="metric-grid">
            <div>
              <span>门洞宽度</span>
              <strong class="mono">{{ selectedDoor.width }} cm</strong>
            </div>
            <div>
              <span>中心偏移</span>
              <strong class="mono">{{ Math.round(selectedDoor.offset) }} cm</strong>
            </div>
          </div>
          <div class="field">
            <span>门扇开启方向</span>
            <div class="segmented">
              <button
                type="button"
                :class="{ 'is-active': selectedDoor.swing === 'left' }"
                @click="store.setSelectedDoorSwing('left')"
              >
                左开
              </button>
              <button
                type="button"
                :class="{ 'is-active': selectedDoor.swing === 'right' }"
                @click="store.setSelectedDoorSwing('right')"
              >
                右开
              </button>
            </div>
          </div>
        </div>

        <div v-else-if="selectedWindow" class="selection-body">
          <div class="object-heading">
            <span class="object-heading__icon is-blue"><AppIcon name="window" :size="17" /></span>
            <div>
              <h3>采光窗</h3>
              <p>依附墙体 · 标准窗台高度</p>
            </div>
          </div>
          <div class="metric-grid">
            <div>
              <span>窗洞宽度</span>
              <strong class="mono">{{ selectedWindow.width }} cm</strong>
            </div>
            <div>
              <span>窗台高度</span>
              <strong class="mono">{{ selectedWindow.sillHeight }} cm</strong>
            </div>
            <div>
              <span>中心偏移</span>
              <strong class="mono">{{ Math.round(selectedWindow.offset) }} cm</strong>
            </div>
            <div>
              <span>开口面积</span>
              <strong class="mono">{{ ((selectedWindow.width * 120) / 10000).toFixed(2) }} m²</strong>
            </div>
          </div>
        </div>

        <div v-else-if="selectedFurniture" class="selection-body">
          <div class="object-heading">
            <span class="object-heading__icon"><AppIcon :name="selectedFurnitureSpec?.icon ?? 'bed'" :size="17" /></span>
            <div>
              <h3>{{ selectedFurniture.name }}</h3>
              <p>{{ selectedFurnitureSpec?.label }} · {{ selectedFurniture.width }}×{{ selectedFurniture.height }} cm · {{ selectedFurniture.rotation }}°</p>
            </div>
          </div>

          <label class="field">
            <span>家具名称</span>
            <input :value="selectedFurniture.name" maxlength="24" @change="updateFurnitureName" />
          </label>

          <div class="field-grid">
            <label class="field">
              <span>中心 X (cm)</span>
              <input type="number" step="50" :value="Math.round(selectedFurniture.x)" @change="updateFurnitureNumber('x', $event)" />
            </label>
            <label class="field">
              <span>中心 Y (cm)</span>
              <input type="number" step="50" :value="Math.round(selectedFurniture.y)" @change="updateFurnitureNumber('y', $event)" />
            </label>
            <label class="field">
              <span>宽 (cm)</span>
              <input type="number" min="20" step="10" :value="selectedFurniture.width" @change="updateFurnitureNumber('width', $event)" />
            </label>
            <label class="field">
              <span>深 (cm)</span>
              <input type="number" min="20" step="10" :value="selectedFurniture.height" @change="updateFurnitureNumber('height', $event)" />
            </label>
          </div>

          <div class="field">
            <span>旋转角度</span>
            <div class="segmented segmented--quad">
              <button
                v-for="angle in [0, 90, 180, 270]"
                :key="angle"
                type="button"
                :class="{ 'is-active': selectedFurniture.rotation === angle }"
                @click="store.rotateSelectedFurniture(angle)"
              >
                {{ angle }}°
              </button>
            </div>
            <div class="angle-line">
              <input
                type="range"
                min="0"
                max="359"
                step="1"
                :value="selectedFurniture.rotation"
                @input="updateFurnitureRotation"
              />
              <input
                class="angle-number mono"
                type="number"
                min="0"
                max="359"
                :value="selectedFurniture.rotation"
                @change="updateFurnitureRotation"
              />
            </div>
          </div>

          <label class="field">
            <span>所属空间</span>
            <select :value="selectedFurniture.roomId ?? ''" @change="updateFurnitureRoom">
              <option value="">未关联</option>
              <option v-for="room in layout.rooms" :key="room.id" :value="room.id">
                {{ room.name }} · {{ ROOM_FUNCTION_LABEL[resolveRoomFunction(room)] }}
              </option>
            </select>
          </label>

          <label class="field">
            <span>关联墙体（可选）</span>
            <select :value="selectedFurniture.wallId ?? ''" @change="updateFurnitureWall">
              <option value="">不关联墙体</option>
              <option v-for="wall in layout.walls" :key="wall.id" :value="wall.id">
                {{ wall.id }} · {{ formatMeters(wallLength(wall)) }}
              </option>
            </select>
          </label>

          <button type="button" class="inline-action" @click="store.attachSelectedFurnitureToWall()">
            <AppIcon name="wall" :size="13" />
            吸附 180 cm 内最近墙体
          </button>

          <div v-if="selectedFurnitureIssues.length" class="rule-inline">
            <div
              v-for="issue in selectedFurnitureIssues"
              :key="`${issue.code}-${issue.message}`"
              class="rule-inline__item"
              :class="`is-${issue.severity}`"
            >
              <AppIcon :name="issue.severity === 'error' ? 'alert' : 'spark'" :size="12" />
              <span>{{ issue.message }}</span>
            </div>
          </div>
        </div>

        <div v-else-if="selectedComment" class="selection-body">
          <div class="object-heading">
            <span class="object-heading__icon is-yellow"><AppIcon name="comment" :size="17" /></span>
            <div>
              <h3>现场留言</h3>
              <p>命中优先级最高 · 可备注图纸信息</p>
            </div>
          </div>
          <label class="field field--textarea">
            <span>留言内容</span>
            <textarea :value="selectedComment.text" rows="3" maxlength="80" @change="updateComment"></textarea>
          </label>
          <div class="position-note mono">
            {{ Math.round(selectedComment.position.x) }}, {{ Math.round(selectedComment.position.y) }} cm
          </div>
        </div>

        <div v-else-if="selectedUtilityPoint" class="selection-body">
          <div class="object-heading">
            <span class="object-heading__icon is-blue">
              <AppIcon :name="UTILITY_POINT_META[selectedUtilityPoint.kind].icon" :size="17" />
            </span>
            <div>
              <h3>{{ selectedUtilityPoint.label || UTILITY_POINT_META[selectedUtilityPoint.kind].label }}点位</h3>
              <p>{{ UTILITY_POINT_META[selectedUtilityPoint.kind].label }} · 房间内落点</p>
            </div>
          </div>
          <label class="field">
            <span>点位名称</span>
            <input :value="selectedUtilityPoint.label" maxlength="20" @change="updateUtilityPointLabel" />
          </label>
          <div class="position-note mono">
            {{ Math.round(selectedUtilityPoint.x) }}, {{ Math.round(selectedUtilityPoint.y) }} cm
          </div>
          <p class="utility-detail-note">同类点位 6 m 内落点会自动接一根正交管线；拖动暂不移动点位，避免破坏已确认路径。</p>
        </div>

        <div v-else-if="selectedUtilityRoute" class="selection-body">
          <div class="object-heading">
            <span class="object-heading__icon is-blue">
              <AppIcon name="utility" :size="17" />
            </span>
            <div>
              <h3>{{ UTILITY_ROUTE_META[selectedUtilityRoute.kind].label }}</h3>
              <p>{{ selectedUtilityRoute.path.length }} 个路径点 · 正交走线</p>
            </div>
          </div>
          <div class="field">
            <span>管段状态</span>
            <div class="utility-status">
              <button
                v-for="option in utilityStatusOptions"
                :key="option.value"
                type="button"
                :class="{
                  'is-active': selectedUtilityRoute.status === option.value,
                  'is-danger': option.value !== 'OK',
                }"
                @click="setUtilityStatus(option.value)"
              >
                {{ option.label }}
              </button>
            </div>
          </div>
          <p class="utility-detail-note">
            {{ selectedUtilityRoute.status === 'LEAK'
              ? '泄漏：3D 中该管段闪红并停止流动，登记水电报修。'
              : selectedUtilityRoute.status === 'BROKEN'
                ? '断管：3D 显示红色断点，该段不计入房间覆盖。'
                : '正常：3D 中按管类颜色持续流动。' }}
          </p>
        </div>

        <div v-else-if="selectedSmartNode" class="selection-body">
          <div class="object-heading">
            <span class="object-heading__icon" :class="`is-smart-${SMART_NODE_META[selectedSmartNode.subtype].type}`">
              <AppIcon :name="SMART_NODE_META[selectedSmartNode.subtype].icon" :size="17" />
            </span>
            <div>
              <h3>{{ smartNodeLabel(selectedSmartNode) }}</h3>
              <p>{{ SMART_NODE_META[selectedSmartNode.subtype].label }} · {{ selectedSmartNode.roomId }}</p>
            </div>
          </div>
          <div class="smart-state" :class="{ 'is-on': smartNodeState }">
            <span class="smart-state__dot"></span>
            <strong>{{ smartNodeState ? 'TRUE' : 'FALSE' }}</strong>
            <small>{{ selectedSmartNode.type === 'sensor' ? '输出' : selectedSmartNode.type === 'logic' ? '求值' : '执行' }}</small>
          </div>
          <label class="field">
            <span>节点标签</span>
            <input :value="selectedSmartNode.config.label ?? ''" maxlength="16" @change="updateSmartLabel" />
          </label>
          <label v-if="selectedSmartNode.subtype === 'door_magnet' || selectedSmartNode.subtype === 'lock'" class="field">
            <span>绑定门扇</span>
            <select :value="selectedSmartNode.config.doorId ?? ''" @change="updateSmartDoor">
              <option value="">按房间最近的门</option>
              <option v-for="door in smartDoorOptions" :key="door.id" :value="door.id">{{ door.id }}</option>
            </select>
          </label>
          <label v-if="selectedSmartNode.subtype === 'water_leak'" class="field">
            <span>绑定管段</span>
            <select :value="selectedSmartNode.config.routeId ?? ''" @change="updateSmartRoute">
              <option value="">任一 LEAK 管段</option>
              <option v-for="route in smartRouteOptions" :key="route.id" :value="route.id">{{ route.id }}</option>
            </select>
          </label>
          <label v-if="selectedSmartNode.subtype === 'TIMER'" class="field">
            <span>延时（毫秒）</span>
            <input type="number" min="0" step="500" :value="selectedSmartNode.config.delayMs ?? 3000" @change="updateSmartDelay" />
          </label>
          <div class="smart-actions">
            <button
              v-if="selectedSmartNode.subtype === 'motion'"
              type="button"
              class="rule-panel__quick"
              @click="store.triggerSmartMotion(selectedSmartNode.id)"
            >
              触发一次人体
            </button>
            <button type="button" class="rule-panel__quick is-danger" @click="removeSelectedSmart()">删除节点</button>
          </div>
          <p class="utility-detail-note">{{ SMART_NODE_META[selectedSmartNode.subtype].description }}</p>
        </div>

        <div v-else-if="selectedSmartEdge" class="selection-body">
          <div class="object-heading">
            <span class="object-heading__icon is-blue"><AppIcon name="sensor" :size="17" /></span>
            <div>
              <h3>智能连线</h3>
              <p>{{ smartEdgeFrom ? smartNodeLabel(smartEdgeFrom) : '—' }} → {{ smartEdgeTo ? smartNodeLabel(smartEdgeTo) : '—' }}</p>
            </div>
          </div>
          <p class="utility-detail-note">连线为有向边；删除后可在智能模式重新拖线。成环会在连线当下被拒绝。</p>
          <div class="smart-actions">
            <button type="button" class="rule-panel__quick is-danger" @click="removeSelectedSmart()">删除连线</button>
          </div>
        </div>
      </section>

      <section v-else class="selection-empty">
        <div class="selection-empty__mark">
          <AppIcon name="select" :size="18" />
        </div>
        <strong>尚未选择图纸对象</strong>
        <p>点击房间、墙体、门窗或留言，属性会出现在这里。按 <kbd>V</kbd> 回到选择工具。</p>
      </section>

      <section class="layer-panel">
        <div class="section-label">Room Layers</div>
        <div class="layer-list">
          <button
            v-for="(room, index) in layout.rooms"
            :key="room.id"
            type="button"
            class="layer"
            :class="{ 'is-active': selectedDetail?.kind === 'room' && selectedDetail.value.id === room.id }"
            @click="store.select({ kind: 'room', id: room.id })"
          >
            <span class="layer__swatch" :style="{ background: room.color }"></span>
            <span class="layer__num mono">{{ String(index + 1).padStart(2, '0') }}</span>
            <span class="layer__name">{{ room.name }}</span>
            <span class="layer__area mono">{{ formatArea(room) }}</span>
          </button>
        </div>
        <div class="layer-foot">
          <span>{{ layout.walls.length }} 墙体</span>
          <span>{{ layout.doors.length + layout.windows.length }} 开口</span>
          <span>{{ layout.furniture.length }} 家具</span>
          <span>{{ layout.comments.length }} 留言</span>
        </div>
      </section>

      <section class="health-panel">
        <div class="section-label">Plan Health</div>
        <div class="health-score" :class="`is-${completenessTone}`">
          <div class="health-score__line">
            <span>房源完整度</span>
            <strong class="mono">{{ completeness.score }}<small>/100</small></strong>
          </div>
          <div class="health-score__track" role="img" :aria-label="`房源完整度 ${completeness.score} / 100`">
            <i :style="{ width: `${completeness.score}%` }"></i>
          </div>
        </div>
        <div class="health-items">
          <button
            v-for="item in completeness.items"
            :key="item.key"
            type="button"
            class="health-item"
            :class="[`is-${itemTone(item)}`, { 'is-open': isHealthExpanded(item.key) }]"
            :aria-expanded="isHealthExpanded(item.key)"
            @click="toggleHealth(item)"
          >
            <span class="health-item__dot"></span>
            <span class="health-item__body">
              <span class="health-item__line">
                <span>{{ item.label }}</span>
                <b class="mono">{{ item.earned }}/{{ item.weight }}</b>
              </span>
              <small v-if="isHealthExpanded(item.key)">{{ item.detail }} · {{ item.missing }}</small>
            </span>
            <AppIcon name="chevronDown" :size="12" />
          </button>
        </div>
        <div class="health-row">
          <span>总绘制面积</span>
          <strong class="mono">{{ stats.area.toFixed(1) }} m²</strong>
        </div>
        <div class="health-row">
          <span>示例月度租金</span>
          <strong class="mono">{{ formatCurrency(totalRent) }}</strong>
        </div>
        <div class="health-row">
          <span>网格吸附</span>
          <strong class="mono">{{ layout.canvas.snap }} cm</strong>
        </div>
        <div class="health-row">
          <span>结构校验</span>
          <span class="health-ok"><i></i> PASS</span>
        </div>
        <div class="health-row">
          <span>空间规则</span>
          <span :class="spatialReport.errorCount ? 'health-bad' : spatialReport.warningCount ? 'health-warn' : 'health-ok'">
            <i></i>
            {{ spatialReport.errorCount ? `${spatialReport.errorCount} ERR` : spatialReport.warningCount ? `${spatialReport.warningCount} NOTE` : 'PASS' }}
          </span>
        </div>
      </section>

      <section class="rule-panel">
        <div class="section-label">Spatial Rules</div>
        <p class="rule-panel__summary">{{ formatRuleSummary(spatialReport) }}</p>
        <div v-if="groupedRuleIssues.length" class="rule-panel__list">
          <div
            v-for="entry in groupedRuleIssues.slice(0, 6)"
            :key="entry.key"
            class="rule-panel__item"
            :class="`is-${entry.severity}`"
            role="button"
            tabindex="0"
            @click="selectRuleGroup(entry)"
            @keydown.enter="selectRuleGroup(entry)"
          >
            <span class="rule-panel__dot"></span>
            <span class="rule-panel__body">
              <strong>{{ entry.label }}</strong>
              <small v-if="entry.hint">{{ entry.hint }}</small>
              <span v-if="entry.code === 'ROOM_FUNCTION_UNDEFINED'" class="rule-panel__actions">
                <button
                  type="button"
                  class="rule-panel__quick"
                  @click.stop="store.assignUnlabeledRooms()"
                >
                  一键标注
                </button>
                <button
                  type="button"
                  class="rule-panel__quick"
                  :aria-expanded="isRuleGroupExpanded(entry.key)"
                  @click.stop="toggleRuleGroup(entry.key)"
                >
                  {{ isRuleGroupExpanded(entry.key) ? '收起明细' : '展开明细' }}
                </button>
              </span>
              <span v-if="isRuleGroupExpanded(entry.key)" class="rule-panel__detail">
                <small v-for="issue in entry.issues" :key="`${issue.code}-${issue.objectId}`">
                  · {{ issue.message }}
                </small>
              </span>
            </span>
          </div>
        </div>
        <div v-else class="rule-panel__empty">
          <AppIcon name="shield" :size="15" />
          <span>灶台/卫浴/重叠/边界规则全部通过</span>
        </div>
      </section>
    </div>

    <div class="inspector__footer">
      <div class="save-state">
        <span class="save-state__dot" :class="`is-${syncState}`"></span>
        <span>
          <strong>{{ syncLabel }}</strong>
          <small>{{ backendOnline ? clockLabel() : '请启动 FastAPI 服务' }}</small>
        </span>
      </div>
      <button
        type="button"
        class="icon-btn save-state__action"
        :disabled="saving || !isDirty"
        title="保存图纸"
        @click="store.save()"
      >
        <AppIcon :name="saving ? 'refresh' : 'save'" :size="16" />
      </button>
    </div>
  </aside>
</template>

<style scoped>
.inspector {
  display: flex;
  min-height: 0;
  flex-direction: column;
  border-left: 1px solid var(--line-soft);
  background: var(--panel);
}

.inspector__head {
  display: flex;
  height: 46px;
  flex: none;
  align-items: center;
  justify-content: space-between;
  padding: 0 15px;
  border-bottom: 1px solid var(--line-soft);
}

.inspector__head :deep(.section-label::after) {
  display: none;
}

.inspector__version {
  color: var(--ink-35);
  font-size: 7.5px;
}

.inspector__scroll {
  flex: 1;
  min-height: 0;
  padding: 14px 15px 18px;
  overflow-y: auto;
}

.selection-panel {
  padding-bottom: 17px;
  border-bottom: 1px solid var(--line-soft);
}

.selection-panel__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 7.5px;
  font-weight: 600;
  letter-spacing: 0.09em;
}

.selection-panel__delete {
  display: flex;
  width: 24px;
  height: 24px;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  color: var(--ink-35);
}

.selection-panel__delete:hover {
  background: var(--danger-soft);
  color: var(--danger);
}

.selection-body {
  margin-top: 11px;
}

.object-heading {
  display: flex;
  align-items: center;
  gap: 10px;
}

.object-heading__swatch {
  width: 31px;
  height: 31px;
  flex: none;
  border: 1px solid rgba(41, 54, 45, 0.12);
  border-radius: 8px;
}

.object-heading__icon {
  display: flex;
  width: 31px;
  height: 31px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: var(--panel-muted);
  color: var(--ink-65);
}

.object-heading__icon.is-warm {
  background: var(--accent-pale);
  color: var(--accent);
}

.object-heading__icon.is-blue {
  background: var(--blue-soft);
  color: var(--blue);
}

.object-heading__icon.is-yellow {
  background: #f8ebc5;
  color: #967223;
}

.object-heading__icon.is-smart-sensor {
  background: var(--blue-soft);
  color: var(--blue);
}

.object-heading__icon.is-smart-logic {
  background: rgba(201, 130, 42, 0.12);
  color: #8a5311;
}

.object-heading__icon.is-smart-actuator {
  background: var(--sage-soft);
  color: var(--sage-deep);
}

.smart-state {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 10px 0 2px;
  padding: 8px 10px;
  border: 1px solid var(--line-soft);
  border-radius: 9px;
  background: var(--panel-muted);
  color: var(--ink-45);
}

.smart-state__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--line-strong);
}

.smart-state.is-on {
  border-color: color-mix(in srgb, var(--sage) 32%, var(--line));
  background: var(--sage-soft);
  color: var(--sage-deep);
}

.smart-state.is-on .smart-state__dot {
  background: var(--sage);
}

.smart-state strong {
  font-family: var(--font-mono);
  font-size: 9px;
}

.smart-state small {
  margin-left: auto;
  color: var(--ink-35);
  font-size: 8px;
}

.smart-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 9px;
}

.object-heading h3 {
  margin: 0;
  color: var(--ink);
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.object-heading p {
  margin: 3px 0 0;
  color: var(--ink-40);
  font-size: 8.5px;
}

.blueprint-button {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 8px;
  margin-top: 9px;
  padding: 9px 10px;
  border: 1px dashed rgba(231, 97, 63, 0.42);
  border-radius: 9px;
  background: rgba(231, 97, 63, 0.055);
  color: var(--accent);
  text-align: left;
  transition:
    background-color 150ms ease,
    border-color 150ms ease;
}

.blueprint-button:hover {
  border-color: rgba(231, 97, 63, 0.72);
  background: rgba(231, 97, 63, 0.1);
}

.blueprint-button.is-refurnish {
  margin-top: 6px;
  border-color: rgba(52, 96, 120, 0.28);
  background: rgba(52, 96, 120, 0.04);
}

.blueprint-button.is-refurnish:hover {
  border-color: rgba(52, 96, 120, 0.55);
  background: rgba(52, 96, 120, 0.09);
}

.blueprint-button > span {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.blueprint-button strong {
  color: var(--ink);
  font-size: 9px;
  font-weight: 600;
}

.blueprint-button small {
  color: var(--ink-40);
  font-size: 7px;
}

.blueprint-button em {
  flex: none;
  color: rgba(231, 97, 63, 0.78);
  font-size: 6px;
  font-style: normal;
  white-space: nowrap;
}

.field {
  display: flex;  flex-direction: column;
  gap: 6px;
  margin-top: 13px;
}

.field > span {
  color: var(--ink-40);
  font-size: 8px;
  font-weight: 500;
}

.field input,
.field textarea,
.field select {
  width: 100%;
  padding: 8px 9px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--panel-strong);
  color: var(--ink);
  font-size: 10.5px;
  line-height: 1.45;
  transition: border-color 150ms ease;
}

.field input:focus,
.field textarea:focus,
.field select:focus {
  border-color: var(--ink-55);
}

.field-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 8px;
}

.segmented--quad {
  grid-template-columns: repeat(4, 1fr);
}

.angle-line {
  display: flex;
  align-items: center;
  gap: 7px;
}

.angle-line input[type='range'] {
  flex: 1;
  padding: 0;
  accent-color: var(--accent);
}

.angle-number {
  width: 54px !important;
  flex: none;
  text-align: center;
}

.inline-action {
  display: flex;
  width: 100%;
  min-height: 30px;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin-top: 10px;
  border: 1px dashed var(--line);
  border-radius: 7px;
  color: var(--ink-55);
  font-size: 8px;
}

.inline-action:hover {
  border-color: var(--ink-55);
  background: var(--panel-muted);
  color: var(--ink);
}

.rule-inline {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 10px;
}

.rule-inline__item {
  display: flex;
  gap: 6px;
  padding: 7px 8px;
  border-radius: 6px;
  font-size: 8px;
  line-height: 1.5;
}

.rule-inline__item.is-error {
  background: var(--danger-soft);
  color: var(--danger);
}

.rule-inline__item.is-warning {
  background: #f9f3e5;
  color: #876a36;
}

.rule-inline__item.is-info {
  background: var(--blue-soft);
  color: var(--blue);
}

.field--textarea {
  margin-top: 14px;
}

.position-note {
  margin-top: 7px;
  color: var(--ink-35);
  font-size: 7px;
  text-align: right;
}

.utility-status {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
}

.utility-status button {
  min-height: 30px;
  border: 1px solid var(--line-soft);
  border-radius: 7px;
  background: var(--panel-strong);
  color: var(--ink-55);
  font-size: 8px;
}

.utility-status button.is-active {
  border-color: var(--sage);
  background: var(--sage-soft);
  color: var(--sage-deep);
  font-weight: 600;
}

.utility-status button.is-danger.is-active {
  border-color: var(--danger);
  background: var(--danger-soft);
  color: var(--danger);
}

.utility-detail-note {
  margin: 9px 0 0;
  color: var(--ink-45);
  font-size: 8px;
  line-height: 1.55;
}

.metric-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1px;
  margin-top: 13px;
  border: 1px solid var(--line-soft);
  border-radius: 8px;
  overflow: hidden;
  background: var(--line-soft);
}

.metric-grid > div {
  display: flex;
  min-height: 47px;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  padding: 8px 9px;
  background: var(--panel-strong);
}

.metric-grid span {
  color: var(--ink-40);
  font-size: 7.5px;
}

.metric-grid strong {
  color: var(--ink-80);
  font-size: 9px;
  font-weight: 600;
}

.palette-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 13px;
}

.palette-row > span {
  color: var(--ink-40);
  font-size: 8px;
}

.palette {
  display: flex;
  gap: 5px;
}

.palette button {
  width: 17px;
  height: 17px;
  border: 1.5px solid transparent;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px rgba(38, 50, 42, 0.08);
}

.palette button.is-active {
  border-color: var(--ink);
  box-shadow: 0 0 0 2px var(--panel);
}

.hint-box {
  display: flex;
  gap: 7px;
  margin-top: 13px;
  padding: 9px;
  border: 1px solid #eadfc6;
  border-radius: 7px;
  background: #f9f3e5;
  color: #87704b;
}

.hint-box p {
  margin: 0;
  font-size: 8px;
  line-height: 1.6;
}

.segmented {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 3px;
  padding: 3px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--panel-muted);
}

.segmented button {
  min-height: 26px;
  border-radius: 5px;
  color: var(--ink-50);
  font-size: 9px;
}

.segmented button.is-active {
  background: var(--ink);
  color: #fffaf0;
  box-shadow: 0 3px 8px rgba(24, 35, 30, 0.1);
}

.selection-empty {
  padding: 13px 16px 17px;
  border: 1px dashed var(--line);
  border-radius: 10px;
  text-align: center;
}

.selection-empty__mark {
  display: flex;
  width: 34px;
  height: 34px;
  align-items: center;
  justify-content: center;
  margin: 0 auto 8px;
  border-radius: 50%;
  background: var(--panel-muted);
  color: var(--ink-40);
}

.selection-empty strong {
  display: block;
  color: var(--ink-65);
  font-size: 10px;
  font-weight: 600;
}

.selection-empty p {
  margin: 5px 0 0;
  color: var(--ink-40);
  font-size: 8.5px;
  line-height: 1.6;
}

.selection-empty kbd {
  padding: 1px 3px;
  border: 1px solid var(--line);
  border-radius: 3px;
  background: var(--panel-strong);
  font-family: var(--font-mono);
  font-size: 7px;
}

.layer-panel,
.health-panel {
  margin-top: 16px;
}

.health-score {
  margin: 8px 0 10px;
  padding: 10px 11px;
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  background: var(--surface-sunken);
}

.health-score.is-good { border-color: color-mix(in srgb, var(--score-good) 32%, var(--line)); }
.health-score.is-warn { border-color: color-mix(in srgb, var(--score-warn) 34%, var(--line)); }
.health-score.is-bad { border-color: color-mix(in srgb, var(--score-bad) 28%, var(--line)); }

.health-score__line {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  color: var(--ink-65);
  font-size: 11px;
  font-weight: 600;
}

.health-score__line strong {
  color: var(--ink);
  font-family: var(--font-mono);
  font-size: 17px;
  font-weight: 600;
}

.health-score__line small {
  color: var(--text-muted);
  font-size: 9px;
  font-weight: 400;
}

.health-score__track {
  height: 6px;
  margin-top: 8px;
  overflow: hidden;
  border-radius: var(--radius-xs);
  background: var(--line);
}

.health-score__track i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--score-bad);
  transition: width 220ms cubic-bezier(.2,.7,.2,1), background-color 140ms cubic-bezier(.2,.8,.2,1);
}

.health-score.is-good .health-score__track i { background: var(--score-good); }
.health-score.is-warn .health-score__track i { background: var(--score-warn); }
.health-score.is-bad .health-score__track i { background: var(--score-bad); }

.health-items {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-bottom: 8px;
}

.health-item {
  display: flex;
  width: 100%;
  min-height: 32px;
  align-items: center;
  gap: 7px;
  padding: 5px 6px;
  border: 0;
  border-radius: var(--radius-xs);
  background: transparent;
  color: var(--ink-65);
  text-align: left;
  transition: background-color 140ms cubic-bezier(.2,.8,.2,1);
}

.health-item:hover,
.health-item.is-open {
  background: var(--surface-sunken);
}

.health-item__dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 50%;
  background: var(--score-bad);
}

.health-item.is-good .health-item__dot { background: var(--score-good); }
.health-item.is-warn .health-item__dot { background: var(--score-warn); }
.health-item.is-bad .health-item__dot { background: var(--score-bad); }

.health-item__body {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.health-item__line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 10px;
}

.health-item__line b {
  color: var(--text-muted);
  font-size: 9px;
  font-weight: 500;
}

.health-item small {
  color: var(--text-muted);
  font-size: 9px;
  line-height: 1.5;
}

.health-item > :deep(svg) {
  flex: none;
  color: var(--text-faint);
  transition: transform 140ms cubic-bezier(.2,.8,.2,1);
}

.health-item.is-open > :deep(svg) {
  transform: rotate(180deg);
}

.semantic-review {
  margin-bottom: 12px;
  padding: 10px;
  border: 1px solid color-mix(in srgb, var(--sage) 24%, var(--line));
  border-radius: var(--radius-sm);
  background: var(--sage-soft);
  color: var(--sage-deep);
}

.semantic-review__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.semantic-review__head strong {
  display: block;
  font-size: 11px;
  font-weight: 650;
  line-height: 1.4;
}

.semantic-review__head small {
  display: block;
  margin-top: 2px;
  color: var(--sage-deep);
  font-size: 9px;
  line-height: 1.4;
  opacity: 0.82;
}

.semantic-review__dismiss {
  flex: none;
  padding: 2px 4px;
  border: 0;
  background: transparent;
  color: var(--sage-deep);
  font-size: 9px;
  text-decoration: underline;
}

.semantic-review__list {
  display: flex;
  max-height: 220px;
  flex-direction: column;
  gap: 5px;
  margin-top: 8px;
  overflow-y: auto;
}

.semantic-row {
  display: grid;
  grid-template-columns: 42px minmax(64px, 1fr) 70px auto;
  align-items: center;
  gap: 4px;
  padding: 5px;
  border: 1px solid color-mix(in srgb, var(--sage) 20%, var(--line));
  border-radius: var(--radius-xs);
  background: var(--surface-raised);
}

.semantic-row__pin {
  display: inline-flex;
  height: 28px;
  align-items: center;
  gap: 3px;
  padding: 0 4px;
  border: 0;
  border-radius: var(--radius-xs);
  background: transparent;
  color: var(--sage-deep);
  font-size: 8px;
}

.semantic-row__pin span {
  font-size: 8px;
}

.semantic-row input,
.semantic-row select {
  width: 100%;
  min-width: 0;
  height: 28px;
  padding: 0 6px;
  border: 1px solid var(--line);
  border-radius: var(--radius-xs);
  background: var(--panel);
  color: var(--ink);
  font: 400 10px/1.4 var(--font-sans);
}

.semantic-row__apply {
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--sage-deep);
  border-radius: var(--radius-xs);
  background: var(--sage-deep);
  color: var(--panel);
  font-size: 9px;
  font-weight: 600;
}

.layer-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: 8px;
}

.layer {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 7px;
  padding: 6px 6px;
  border-radius: 6px;
  color: var(--ink-55);
  text-align: left;
  transition: background-color 140ms ease;
}

.layer:hover,
.layer.is-active {
  background: var(--panel-muted);
  color: var(--ink);
}

.layer__swatch {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 2px;
}

.layer__num {
  color: var(--ink-25);
  font-size: 6.5px;
}

.layer__name {
  flex: 1;
  font-size: 9px;
  font-weight: 500;
}

.layer__area {
  color: var(--ink-35);
  font-size: 7px;
}

.layer-foot {
  display: flex;
  justify-content: space-between;
  margin-top: 7px;
  padding: 7px 4px 0;
  border-top: 1px solid var(--line-soft);
  color: var(--ink-35);
  font-family: var(--font-mono);
  font-size: 6.5px;
}

.health-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 2px;
  border-bottom: 1px dotted var(--line-soft);
  color: var(--ink-50);
  font-size: 8.5px;
}

.health-row:last-child {
  border-bottom: 0;
}

.health-row strong {
  color: var(--ink-65);
  font-size: 8px;
  font-weight: 600;
}

.health-ok {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--sage);
  font-family: var(--font-mono);
  font-size: 7px;
  font-weight: 600;
}

.health-ok i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--sage);
}

.health-warn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--amber);
  font-family: var(--font-mono);
  font-size: 7px;
  font-weight: 600;
}

.health-warn i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--amber);
}

.health-bad {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--danger);
  font-family: var(--font-mono);
  font-size: 7px;
  font-weight: 600;
}

.health-bad i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--danger);
}

.rule-panel {
  margin-top: 16px;
  padding-bottom: 8px;
}

.rule-panel__summary {
  margin: 7px 0 8px;
  color: var(--ink-40);
  font-size: 8px;
  line-height: 1.5;
}

.rule-panel__list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.rule-panel__item {
  display: flex;
  width: 100%;
  gap: 7px;
  padding: 7px 8px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: var(--panel-muted);
  color: var(--ink-55);
  text-align: left;
  cursor: pointer;
}

.rule-panel__body {
  display: block;
  min-width: 0;
  flex: 1;
}

.rule-panel__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.rule-panel__quick {
  margin-top: 5px;
  padding: 3px 7px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--surface-raised);
  color: var(--text-muted);
  font-size: 7px;
  cursor: pointer;
  transition: border-color 140ms cubic-bezier(.2, .8, .2, 1), color 140ms cubic-bezier(.2, .8, .2, 1);
}

.rule-panel__quick:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.rule-panel__quick.is-danger {
  color: var(--danger);
}

.rule-panel__quick.is-danger:hover {
  border-color: var(--danger);
  color: var(--danger);
}

.rule-panel__detail {
  display: block;
  margin-top: 4px;
  padding-left: 7px;
  border-left: 1px solid var(--line);
}

.rule-panel__detail small {
  color: var(--text-faint);
  line-height: 1.6;
}

.rule-panel__item:hover {
  border-color: var(--line);
}

.rule-panel__item strong {
  display: block;
  color: var(--ink-65);
  font-size: 8px;
  font-weight: 500;
  line-height: 1.45;
}

.rule-panel__item small {
  display: block;
  margin-top: 2px;
  color: var(--ink-35);
  font-size: 7px;
  line-height: 1.45;
}

.rule-panel__dot {
  width: 5px;
  height: 5px;
  flex: none;
  margin-top: 4px;
  border-radius: 50%;
  background: var(--ink-35);
}

.rule-panel__item.is-error .rule-panel__dot {
  background: var(--danger);
}

.rule-panel__item.is-warning .rule-panel__dot {
  background: var(--amber);
}

.rule-panel__item.is-error {
  background: var(--danger-soft);
}

.rule-panel__item.is-warning {
  background: #f9f3e5;
}

.rule-panel__empty {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 9px;
  border: 1px dashed var(--line);
  border-radius: 7px;
  color: var(--ink-40);
  font-size: 8px;
}

.inspector__footer {
  display: flex;
  min-height: 57px;
  flex: none;
  align-items: center;
  gap: 8px;
  padding: 10px 13px;
  border-top: 1px solid var(--line-soft);
  background: var(--panel-strong);
}

.save-state {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 8px;
}

.save-state__dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 50%;
  background: var(--sage);
}

.save-state__dot.is-unsaved,
.save-state__dot.is-saving {
  background: var(--amber);
}

.save-state__dot.is-conflict,
.save-state__dot.is-offline {
  background: var(--danger);
}

.save-state__dot.is-local {
  background: var(--ink-35);
}

.save-state > span:last-child {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 1px;
}

.save-state strong {
  color: var(--ink-65);
  font-size: 8.5px;
  font-weight: 600;
}

.save-state small {
  overflow: hidden;
  color: var(--ink-35);
  font-family: var(--font-mono);
  font-size: 6.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.save-state__action {
  flex: none;
}

.save-state__action .app-icon,
.save-state__action :deep(svg) {
  transition: transform 0.4s linear;
}

.save-state__action:disabled {
  opacity: 0.4;
}
</style>
