<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useFloorplanStore } from '@/stores/floorplan'
import type { Floorplan, ViewId } from '@/types'
import PageHeader from '@/components/ui/PageHeader.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import ToolRail from '@/components/floorplan/ToolRail.vue'
import FloorplanCanvas from '@/components/floorplan/FloorplanCanvas.vue'
import InspectorPanel from '@/components/floorplan/InspectorPanel.vue'
import ListingProfileDrawer from '@/components/floorplan/ListingProfileDrawer.vue'

const emit = defineEmits<{ navigate: [view: ViewId] }>()
const store = useFloorplanStore()
const {
  layout,
  conflict,
  saving,
  isDirty,
  loadState,
  canSave,
  syncState,
  syncLabel,
  canUndo,
  canRedo,
  undoLabel,
  redoLabel,
  lastSavedAt,
  notices,
  spatialReport,
  underlay,
  underlayTool,
  underlayCalibrationPoints,
  wallDetectionBusy,
  listingProfile,
} = storeToRefs(store)

const showInspector = ref(false)
const underlayOpen = ref(false)
const underlayInput = ref<HTMLInputElement | null>(null)
const underlayBusy = ref(false)
const underlayFileRef = ref('')
const calibrationMeters = ref(2)
const listingOpen = ref(false)
const listingFocusField = ref<string | null>(null)
const listingTrigger = ref<HTMLButtonElement | null>(null)

function openListing(field: string | null = null): void {
  listingFocusField.value = field
  listingOpen.value = true
}

function closeListing(): void {
  listingOpen.value = false
}

watch(
  () => listingOpen.value,
  (open) => {
    if (!open) nextTick(() => listingTrigger.value?.focus())
  },
)

onMounted(() => {
  if (!listingProfile.value) void store.loadListingProfile()
})
const calibrationReady = computed(() => underlayCalibrationPoints.value.length === 2)
const calibrationDistance = computed(() => {
  const points = underlayCalibrationPoints.value
  if (points.length !== 2) return 0
  return Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)
})

function toggleUnderlayTool(tool: 'move' | 'calibrate'): void {
  store.setUnderlayTool(underlayTool.value === tool ? 'off' : tool)
}

function applyCalibration(): void {
  if (!Number.isFinite(Number(calibrationMeters.value)) || Number(calibrationMeters.value) <= 0) {
    store.notify('先填一个大于 0 的真实长度（米）', 'warning')
    return
  }
  store.applyUnderlayCalibration(Number(calibrationMeters.value))
}

function pickUnderlay(): void {
  underlayInput.value?.click()
}

async function handleUnderlayFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (!file.type.startsWith('image/')) {
    store.notify('请选择 PNG / JPG 户型图或扫描件', 'error')
    return
  }
  underlayBusy.value = true
  try {
    const dataUrl = await readImage(file)
    const image = await loadImage(dataUrl)
    const maxSide = 1800
    const ratio = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight))
    const w = Math.max(1, Math.round(image.naturalWidth * ratio))
    const h = Math.max(1, Math.round(image.naturalHeight * ratio))
    const offscreen = document.createElement('canvas')
    offscreen.width = w
    offscreen.height = h
    const context = offscreen.getContext('2d')
    if (!context) throw new Error('无法处理这张图片')
    context.fillStyle = '#FFFFFF'
    context.fillRect(0, 0, w, h)
    context.drawImage(image, 0, 0, w, h)
    const compressed = offscreen.toDataURL('image/jpeg', 0.84)
    store.setUnderlayImage(compressed, w, h)
    underlayFileRef.value = file.name
    underlayOpen.value = true
  } catch (error) {
    store.notify(error instanceof Error ? error.message : '底图读取失败，换一张图试试', 'error')
  } finally {
    underlayBusy.value = false
  }
}

function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.readAsDataURL(file)
  })
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('图片格式无法识别'))
    image.src = src
  })
}

const summary = computed(() => ({
  rooms: layout.value.rooms.length,
  walls: layout.value.walls.length,
  openings: layout.value.doors.length + layout.value.windows.length,
  furniture: layout.value.furniture.length,
  ruleErrors: spatialReport.value.errorCount,
}))

const syncTone = computed(() => {
  if (syncState.value === 'conflict') return 'danger'
  if (syncState.value === 'offline') return 'danger'
  if (syncState.value === 'unsaved' || syncState.value === 'saving') return 'amber'
  if (syncState.value === 'synced') return 'success'
  return 'neutral'
})

const conflictLocalStats = computed(() => {
  if (!conflict.value) return null
  return countPlan(layout.value)
})

const conflictCloudStats = computed(() => {
  if (!conflict.value) return null
  return countPlan(conflict.value.latest.data)
})

function countPlan(plan: Floorplan) {
  return {
    rooms: plan.rooms.length,
    walls: plan.walls.length,
    openings: plan.doors.length + plan.windows.length,
    comments: plan.comments.length,
    version: plan.version,
  }
}

async function savePlan(): Promise<void> {
  await store.save()
}

/** 复制租客参观链接：只读 3D + 房间清单 + 预约看房入口。 */
async function shareTour(): Promise<void> {
  const url = `${globalThis.location.origin}${globalThis.location.pathname}#/viewer?guest=1`
  try {
    await globalThis.navigator.clipboard.writeText(url)
    store.notify('看房链接已复制，租客打开即可只读参观并预约看房', 'success')
  } catch {
    globalThis.prompt('复制看房链接给租客', url)
  }
}

const quickFlowDone = computed(() => ({
  rooms: layout.value.rooms.length > 0,
  furnished: layout.value.furniture.length > 0,
}))
</script>

<template>
  <section class="floorplan-view">
    <PageHeader
      index="01"
      eyebrow="Space Studio"
      title="户型工坊"
      subtitle="以 50 cm 为模数绘制可持久化的空间资产。墙体、门窗、家具与空间功能共享同一份结构化 JSON，随时进入 3D 或租客业务层。"
    >
      <template #actions>
        <div class="sync-badge" :class="`sync-badge--${syncTone}`">
          <span class="sync-badge__dot"></span>
          <span>{{ syncLabel }}</span>
        </div>
        <div class="history-actions">
          <button
            type="button"
            class="icon-btn"
            :disabled="!canUndo"
            :title="undoLabel ? `撤销：${undoLabel}` : '没有可撤销的操作'"
            @click="store.undo()"
          >
            <AppIcon name="undo" :size="15" />
          </button>
          <button
            type="button"
            class="icon-btn"
            :disabled="!canRedo"
            :title="redoLabel ? `重做：${redoLabel}` : '没有可重做的操作'"
            @click="store.redo()"
          >
            <AppIcon name="redo" :size="15" />
          </button>
        </div>
        <button
          class="btn btn--primary btn--lg save-button"
          type="button"
          :disabled="saving || !canSave || (!isDirty && syncState === 'synced')"
          :title="canSave ? '保存到服务端' : '当前未成功同步，禁止覆盖；请重新加载或导出本地副本'"
          @click="savePlan"
        >
          <AppIcon :name="saving ? 'refresh' : 'save'" :size="15" />
          <span>{{ saving ? '正在保存' : '保存图纸' }}</span>
        </button>
      </template>
    </PageHeader>

    <div v-if="loadState === 'error'" class="sync-gate" role="alert">
      <div class="sync-gate__copy">
        <strong>当前图纸未成功同步</strong>
        <span>为避免用本地草稿覆盖云端，保存已锁定。请重新加载，或导出本地副本后手动处理。</span>
      </div>
      <div class="sync-gate__actions">
        <button type="button" class="btn btn--small" @click="store.load()">重新加载</button>
        <button type="button" class="btn btn--small btn--primary" @click="store.exportLocalCopy()">导出本地副本</button>
      </div>
    </div>

    <div class="workspace">
      <header class="workspace__head">
        <div class="doc-identity">
          <span class="doc-identity__icon"><AppIcon name="floorplan" :size="19" /></span>
          <div>
            <div class="doc-identity__name">
              {{ layout.name }}
              <span class="version-chip">v{{ layout.version }}</span>
            </div>
            <div class="doc-identity__meta mono">
              <span>ID {{ layout.id }}</span>
              <i></i>
              <span>2000 × 2000 CM</span>
              <i></i>
              <span>SNAP {{ layout.canvas.snap }}</span>
            </div>
          </div>
        </div>

        <div class="workspace__center">
          <span class="workspace-mode">
            <i></i>
            平面图 / 2D
          </span>
          <span class="quick-flow mono">拖房间 → 一键布置 → 分享看房</span>
        </div>

        <div class="workspace__actions">
          <div class="plan-counts">
            <span><strong class="mono">{{ summary.rooms }}</strong> 房间</span>
            <span><strong class="mono">{{ summary.walls }}</strong> 墙体</span>
            <span><strong class="mono">{{ summary.openings }}</strong> 开口</span>
            <span><strong class="mono">{{ summary.furniture }}</strong> 家具</span>
            <span :class="{ 'is-warn': summary.ruleErrors > 0 }">
              <strong class="mono">{{ summary.ruleErrors }}</strong> 规则错误
            </span>
          </div>
          <button
            type="button"
            class="btn btn--small quick-room"
            title="在图纸空白处自动生成 3.2 × 3.0 m 房间：4 面联动墙 + 1 扇门"
            @click="store.quickRoom()"
          >
            <AppIcon name="plus" :size="12" />
            一键房间
          </button>
          <button
            type="button"
            class="btn btn--small quick-loop"
            title="把 4 段横平竖直、端点接上的未归属墙，自动闭合成房间"
            @click="store.closeWallRooms()"
          >
            闭合墙线
          </button>
          <button
            type="button"
            class="btn btn--small quick-furnish"
            :class="{ 'is-ready': quickFlowDone.rooms && !quickFlowDone.furnished }"
            title="给每间空房自动配基础家具：背面贴墙、正面朝屋内"
            @click="store.autoFurnish()"
          >
            一键布置
          </button>
          <button
            type="button"
            ref="listingTrigger"
            class="btn btn--small listing-trigger"
            title="填写租金、地址、朝向和封面；保存后计入房源完整度"
            @click="openListing()"
          >
            <AppIcon name="listing" :size="13" />
            房源档案
          </button>
          <button
            type="button"
            class="btn btn--small underlay-trigger"
            :class="{ 'is-active': underlayOpen }"
            title="上传你的户型图做半透明底图，照着墙线描"
            @click="underlayOpen = !underlayOpen"
          >
            描图
          </button>
          <button type="button" class="btn btn--small share-tour" @click="shareTour()">
            分享看房
          </button>
          <button type="button" class="btn btn--small viewer-link" @click="emit('navigate', 'viewer')">
            查看 3D
            <AppIcon name="arrowRight" :size="12" />
          </button>
          <button
            type="button"
            class="btn btn--small mobile-props"
            :aria-expanded="showInspector"
            @click="showInspector = !showInspector"
          >
            属性
          </button>
        </div>
      </header>

      <section v-if="underlayOpen" class="underlay-bar">
        <div class="underlay-bar__intro">
          <span class="underlay-bar__eyebrow mono">TRACE UNDERLAY</span>
          <strong>{{ underlay ? '底图已就位' : '把售楼处户型图垫在下面' }}</strong>
          <small v-if="underlayFileRef">{{ underlayFileRef }}</small>
          <small v-else>上传图片 → 调透明度 → 照着墙线拖房间，3–5 分钟复刻</small>
        </div>
        <input
          ref="underlayInput"
          class="underlay-file"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          @change="handleUnderlayFile"
        />
        <button type="button" class="underlay-upload" :disabled="underlayBusy" @click="pickUnderlay">
          {{ underlayBusy ? '处理中…' : underlay ? '换一张图' : '上传户型图' }}
        </button>

        <div v-if="underlay" class="underlay-controls">
          <button
            type="button"
            class="underlay-detect"
            :disabled="wallDetectionBusy"
            title="对底图做灰度与边缘检测，列出长直墙候选；橙色线需逐段点选确认"
            @click="store.detectWallCandidates()"
          >
            <AppIcon name="scan" :size="13" />
            {{ wallDetectionBusy ? '识别中…' : '识别墙线' }}
          </button>
          <div class="underlay-mode" role="group" aria-label="底图手势">
            <button
              type="button"
              :class="{ 'is-active': underlayTool === 'move' }"
              title="在图纸上直接拖动底图，滚轮缩放"
              @click="toggleUnderlayTool('move')"
            >
              画布拖动
            </button>
            <button
              type="button"
              :class="{ 'is-active': underlayTool === 'calibrate' }"
              title="点图纸上两点，再填真实距离"
              @click="toggleUnderlayTool('calibrate')"
            >
              两点校准
            </button>
          </div>
          <label class="underlay-opacity">
            <span>透明度 <em class="mono">{{ Math.round(underlay.opacity * 100) }}%</em></span>
            <input
              type="range"
              min="5"
              max="90"
              :value="Math.round(underlay.opacity * 100)"
              @input="store.setUnderlayOpacity(Number(($event.target as HTMLInputElement).value) / 100)"
            />
          </label>
          <div class="underlay-zoom">
            <button type="button" title="缩小" @click="store.scaleUnderlay(0.9)">−</button>
            <button type="button" title="放大" @click="store.scaleUnderlay(1.1)">＋</button>
            <button type="button" @click="store.fitUnderlay()">适应图纸</button>
          </div>
          <div class="underlay-nudge" role="group" aria-label="微调底图位置">
            <button type="button" @click="store.nudgeUnderlay(-10, 0)">←</button>
            <button type="button" @click="store.nudgeUnderlay(0, -10)">↑</button>
            <button type="button" @click="store.nudgeUnderlay(0, 10)">↓</button>
            <button type="button" @click="store.nudgeUnderlay(10, 0)">→</button>
          </div>
          <button type="button" class="underlay-ghost" @click="store.toggleUnderlayVisible()">
            {{ underlay.visible ? '隐藏底图' : '显示底图' }}
          </button>
          <button type="button" class="underlay-remove" @click="store.removeUnderlay()">移除</button>
        </div>
        <div v-if="underlay && underlayTool === 'calibrate'" class="underlay-calibrate">
          <span class="underlay-calibrate__state">
            {{
              underlayCalibrationPoints.length === 0
                ? '在图纸上点第一点 A'
                : underlayCalibrationPoints.length === 1
                  ? '再点第二点 B'
                  : `已选 ${calibrationDistance.toFixed(0)} cm 图纸线段`
            }}
          </span>
          <label>
            对应实际
            <input v-model.number="calibrationMeters" type="number" min="0.2" max="30" step="0.05" />
            米
          </label>
          <button type="button" :disabled="!calibrationReady" @click="applyCalibration">应用比例</button>
          <button type="button" class="is-ghost" @click="store.cancelUnderlayCalibration()">重选两点</button>
          <button type="button" class="is-ghost" @click="store.setUnderlayTool('off')">退出校准</button>
        </div>
        <p v-else class="underlay-bar__hint">底图只存本机浏览器，不进云端版本，换电脑需重新上传。</p>
      </section>

      <div class="workspace__body" :class="{ 'is-inspector-open': showInspector }">
        <ToolRail />
        <FloorplanCanvas />
        <button
          v-if="showInspector"
          type="button"
          class="inspector-scrim"
          aria-label="关闭属性面板"
          @click="showInspector = false"
        ></button>
        <button
          v-if="showInspector"
          type="button"
          class="inspector-close"
          aria-label="关闭属性面板"
          @click="showInspector = false"
        >
          <AppIcon name="close" :size="15" />
        </button>
        <InspectorPanel @open-listing="openListing" />
      </div>

      <footer class="workspace__foot">
        <span><i class="foot-dot"></i> 自动版本校验开启</span>
        <span class="mono">LAST SAVE / {{ lastSavedAt ? new Date(lastSavedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '—' }}</span>
        <span class="workspace__foot-tip">Shift 单段墙 · Ctrl/⌘ Z 撤销 · 滚轮缩放</span>
      </footer>
    </div>

    <ListingProfileDrawer
      :open="listingOpen"
      :focus-field="listingFocusField"
      @close="closeListing"
    />

    <Teleport to="body">
      <Transition name="fade">
        <div v-if="conflict" class="modal-backdrop" @click.self="store.dismissConflict()">
          <section class="conflict-modal" role="dialog" aria-modal="true" aria-labelledby="conflict-title">
            <button class="conflict-modal__close" type="button" aria-label="关闭" @click="store.dismissConflict()">
              <AppIcon name="close" :size="17" />
            </button>
            <div class="conflict-modal__icon"><AppIcon name="alert" :size="22" /></div>
            <span class="conflict-modal__eyebrow mono">VERSION CONFLICT / 409</span>
            <h2 id="conflict-title">云端图纸已经更新</h2>
            <p class="conflict-modal__lede">
              你的本地修改基于 v{{ layout.version }}，但服务端已推进到 v{{ conflict.latest.version }}。请选择载入云端，或合并新增内容后重新保存。
            </p>

            <div class="version-compare">
              <article>
                <span class="version-compare__label">LOCAL DRAFT</span>
                <strong class="mono">v{{ layout.version }}</strong>
                <p v-if="conflictLocalStats">
                  {{ conflictLocalStats.rooms }} 房间 · {{ conflictLocalStats.walls }} 墙体 ·
                  {{ conflictLocalStats.openings }} 开口 · {{ conflictLocalStats.comments }} 留言
                </p>
              </article>
              <span class="version-compare__arrow"><AppIcon name="arrowRight" :size="14" /></span>
              <article class="is-cloud">
                <span class="version-compare__label">SERVER VERSION</span>
                <strong class="mono">v{{ conflict.latest.version }}</strong>
                <p v-if="conflictCloudStats">
                  {{ conflictCloudStats.rooms }} 房间 · {{ conflictCloudStats.walls }} 墙体 ·
                  {{ conflictCloudStats.openings }} 开口 · {{ conflictCloudStats.comments }} 留言
                </p>
              </article>
            </div>

            <div class="merge-note">
              <AppIcon name="spark" :size="15" />
              <p>
                合并策略：按稳定 ID 取并集，同 ID 保留本地修改，吸收服务端新增
                <strong>{{ conflict.mergeStats.addedFromServer }}</strong> 项；本地删除
                <strong>{{ conflict.mergeStats.deletedFromLocal }}</strong> 项会用墓碑保留，不会复活。合并后会立即保存为 v{{
                  conflict.latest.version + 1
                }}。
              </p>
            </div>

            <div class="conflict-modal__actions">
              <button type="button" class="btn" @click="store.loadServerVersion()">载入云端版本</button>
              <button type="button" class="btn btn--primary" @click="store.mergeAndSave()">
                合并并保存
                <AppIcon name="arrowRight" :size="13" />
              </button>
            </div>
            <button type="button" class="conflict-modal__later" @click="store.dismissConflict()">
              稍后处理
            </button>
          </section>
        </div>
      </Transition>
    </Teleport>

    <Teleport to="body">
      <div class="toast-stack" aria-live="polite">
        <TransitionGroup name="toast">
          <div
            v-for="notice in notices"
            :key="notice.id"
            class="toast"
            :class="`toast--${notice.type}`"
          >
            <span class="toast__mark">
              <AppIcon
                :name="notice.type === 'success' ? 'check' : notice.type === 'error' ? 'alert' : 'spark'"
                :size="13"
              />
            </span>
            <span>{{ notice.message }}</span>
            <button type="button" aria-label="关闭提示" @click="store.dismissNotice(notice.id)">
              <AppIcon name="close" :size="11" />
            </button>
          </div>
        </TransitionGroup>
      </div>
    </Teleport>
  </section>
</template>

<style scoped>
.floorplan-view {
  display: flex;
  height: 100%;
  min-height: 0;
  flex-direction: column;
  gap: 17px;
  padding: 21px 25px 18px;
  overflow: hidden;
}

.sync-badge {
  display: inline-flex;
  min-height: 31px;
  align-items: center;
  gap: 7px;
  padding: 0 11px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: rgba(250, 248, 241, 0.72);
  color: var(--ink-50);
  font-size: 9px;
  font-weight: 500;
}

.sync-badge__dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--ink-35);
}

.sync-badge--success .sync-badge__dot {
  background: var(--sage);
  box-shadow: 0 0 0 3px rgba(93, 123, 104, 0.1);
}

.sync-badge--amber .sync-badge__dot {
  background: var(--amber);
  box-shadow: 0 0 0 3px rgba(195, 138, 49, 0.1);
}

.sync-badge--danger .sync-badge__dot {
  background: var(--danger);
  box-shadow: 0 0 0 3px rgba(183, 73, 53, 0.1);
}

.history-actions {
  display: flex;
  gap: 1px;
  padding: 2px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: rgba(250, 248, 241, 0.72);
}

.history-actions .icon-btn {
  width: 27px;
  height: 27px;
}

.save-button {
  min-width: 105px;
}

.save-button :deep(svg) {
  flex: none;
}

.sync-gate {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 10px;
  padding: 10px 12px;
  border: 1px solid var(--danger-soft);
  border-radius: 12px;
  background: rgba(179, 71, 59, 0.06);
  color: var(--danger);
}

.sync-gate__copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.sync-gate__copy strong {
  font-size: 11px;
}

.sync-gate__copy span {
  color: var(--ink-55);
  font-size: 9.5px;
  line-height: 1.5;
}

.sync-gate__actions {
  display: flex;
  flex: none;
  gap: 6px;
}

@media (max-width: 760px) {
  .sync-gate {
    align-items: flex-start;
    flex-direction: column;
  }

  .sync-gate__actions {
    width: 100%;
  }

  .sync-gate__actions .btn {
    flex: 1;
  }
}

.workspace {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  overflow: clip;
  border: 1px solid rgba(40, 54, 45, 0.1);
  border-radius: 19px;
  background: var(--panel);
  box-shadow: var(--shadow-card);
  animation: workspace-in 460ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
}

@keyframes workspace-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}

.workspace__head {
  display: flex;
  height: 63px;
  flex: none;
  align-items: center;
  gap: 20px;
  padding: 0 18px;
  border-bottom: 1px solid var(--line-soft);
  background:
    linear-gradient(90deg, rgba(255, 255, 255, 0.45), transparent 48%),
    var(--panel);
}

.doc-identity {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 10px;
}

.doc-identity__icon {
  display: flex;
  width: 33px;
  height: 33px;
  flex: none;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--line-soft);
  border-radius: 8px;
  background: var(--panel-strong);
  color: var(--ink-65);
}

.doc-identity__name {
  display: flex;
  align-items: center;
  gap: 8px;
  overflow: hidden;
  color: var(--ink);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.version-chip {
  padding: 2px 5px;
  border-radius: 4px;
  background: var(--panel-muted);
  color: var(--ink-40);
  font-family: var(--font-mono);
  font-size: 6.5px;
  font-weight: 500;
}

.doc-identity__meta {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 4px;
  color: var(--ink-35);
  font-size: 6.5px;
  letter-spacing: 0.02em;
}

.doc-identity__meta i {
  width: 2px;
  height: 2px;
  border-radius: 50%;
  background: var(--ink-25);
}

.workspace__center {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 12px;
}

.quick-flow {
  padding: 2px 7px;
  border: 1px dashed var(--line-soft);
  border-radius: 5px;
  color: var(--ink-40);
  font-size: 7px;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.workspace-mode {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--ink-50);
  font-family: var(--font-mono);
  font-size: 7px;
  font-weight: 500;
  letter-spacing: 0.08em;
}

.workspace-mode i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 4px var(--accent-pale);
}

.workspace__actions {
  display: flex;
  align-items: center;
  gap: 14px;
}

.plan-counts {
  display: flex;
  align-items: center;
  gap: 11px;
}

.plan-counts span {
  color: var(--ink-40);
  font-size: 7.5px;
  white-space: nowrap;
}

.plan-counts strong {
  margin-right: 2px;
  color: var(--ink-65);
  font-size: 8px;
  font-weight: 600;
}

.plan-counts span.is-warn,
.plan-counts span.is-warn strong {
  color: var(--danger);
}

.quick-room {
  border-color: color-mix(in srgb, var(--accent) 36%, var(--line));
  background: var(--accent-pale);
  color: var(--accent-deep);
}

.quick-room:hover {
  border-color: var(--accent);
}

.quick-loop {
  border-color: color-mix(in srgb, var(--sage) 44%, var(--line));
  color: var(--ink-65);
}

.quick-loop:hover {
  border-color: var(--sage);
  color: var(--accent-deep);
}

.quick-furnish {
  border-color: var(--line);
  color: var(--ink-65);
}

.quick-furnish.is-ready {
  border-color: color-mix(in srgb, var(--accent) 36%, var(--line));
  background: var(--accent-pale);
  color: var(--accent-deep);
}

.share-tour {
  border-color: var(--line);
  color: var(--ink-65);
}

.share-tour:hover,
.quick-furnish:hover {
  border-color: var(--accent);
  color: var(--accent-deep);
}

.viewer-link {
  border-color: var(--line);
  color: var(--ink-65);
}

.underlay-trigger.is-active {
  border-color: var(--accent);
  background: var(--accent-pale);
  color: var(--accent-deep);
}

.underlay-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--line-soft);
  background: color-mix(in srgb, var(--panel) 92%, #f3e7d4);
}

.underlay-bar__intro {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 190px;
}

.underlay-bar__eyebrow {
  color: var(--accent-deep);
  font-size: 7px;
  letter-spacing: 0.16em;
}

.underlay-bar__intro strong {
  font-size: 10px;
}

.underlay-bar__intro small {
  color: var(--ink-45);
  font-size: 8px;
}

.underlay-bar__hint {
  margin: 0;
  color: var(--ink-45);
  font-size: 8px;
}

.underlay-file {
  display: none;
}

.underlay-upload {
  height: 30px;
  padding: 0 12px;
  border: 1px solid rgba(231, 97, 63, 0.4);
  border-radius: 8px;
  background: rgba(231, 97, 63, 0.12);
  color: var(--accent-deep);
  font-size: 9px;
  font-weight: 600;
}

.underlay-upload:disabled {
  opacity: 0.55;
}

.underlay-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.underlay-detect {
  display: inline-flex;
  height: 28px;
  align-items: center;
  gap: 5px;
  padding: 0 10px;
  border: 1px solid rgba(228, 98, 63, 0.36);
  border-radius: 7px;
  background: var(--accent-soft);
  color: var(--accent-deep);
  font-size: 8px;
  font-weight: 600;
  transition: background-color 140ms cubic-bezier(.2,.8,.2,1);
}

.underlay-detect:hover:not(:disabled) {
  background: var(--accent-pale);
}

.underlay-detect:disabled {
  border-color: var(--line);
  background: var(--surface-sunken);
  color: var(--text-faint);
}

.underlay-mode {
  display: flex;
  overflow: hidden;
  border: 1px solid rgba(231, 97, 63, 0.32);
  border-radius: 8px;
}

.underlay-mode button {
  height: 26px;
  padding: 0 9px;
  border: 0;
  border-right: 1px solid rgba(231, 97, 63, 0.22);
  background: var(--panel-strong);
  color: var(--ink-55);
  font-size: 8px;
}

.underlay-mode button:last-child {
  border-right: 0;
}

.underlay-mode button.is-active {
  background: var(--accent);
  color: #fff8f0;
  font-weight: 600;
}

.underlay-calibrate {
  display: flex;
  flex-basis: 100%;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding-top: 3px;
}

.underlay-calibrate__state {
  color: var(--accent-deep);
  font-size: 8px;
  font-weight: 600;
}

.underlay-calibrate label {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--ink-55);
  font-size: 8px;
}

.underlay-calibrate input {
  width: 58px;
  height: 24px;
  padding: 0 6px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--panel-strong);
  color: var(--ink-70);
  font-family: var(--mono);
  font-size: 9px;
}

.underlay-calibrate button {
  height: 24px;
  padding: 0 9px;
  border: 1px solid rgba(231, 97, 63, 0.4);
  border-radius: 6px;
  background: rgba(231, 97, 63, 0.16);
  color: var(--accent-deep);
  font-size: 8px;
  font-weight: 600;
}

.underlay-calibrate button:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

.underlay-calibrate button.is-ghost {
  border-color: var(--line);
  background: transparent;
  color: var(--ink-50);
  font-weight: 400;
}

.underlay-opacity {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 128px;
}

.underlay-opacity span {
  display: flex;
  justify-content: space-between;
  color: var(--ink-55);
  font-size: 8px;
}

.underlay-opacity em {
  color: var(--ink-70);
  font-style: normal;
}

.underlay-opacity input {
  width: 128px;
  accent-color: var(--accent);
}

.underlay-zoom,
.underlay-nudge {
  display: flex;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 7px;
}

.underlay-zoom button,
.underlay-nudge button {
  height: 26px;
  min-width: 26px;
  padding: 0 7px;
  border: 0;
  border-right: 1px solid var(--line-soft);
  background: var(--panel-strong);
  color: var(--ink-65);
  font-size: 9px;
}

.underlay-nudge button {
  min-width: 24px;
  font-size: 10px;
}

.underlay-zoom button:last-child {
  border-right: 0;
  font-size: 8px;
}

.underlay-nudge button:last-child {
  border-right: 0;
}

.underlay-zoom button:hover,
.underlay-nudge button:hover {
  background: var(--accent-pale);
  color: var(--accent-deep);
}

.underlay-ghost,
.underlay-remove {
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: transparent;
  color: var(--ink-55);
  font-size: 8px;
}

.underlay-remove {
  border-color: rgba(183, 73, 53, 0.3);
  color: #a1503f;
}

.workspace__body {
  display: grid;
  min-height: 0;
  flex: 1;
  grid-template-columns: 73px minmax(0, 1fr) 292px;
}

.mobile-props,
.inspector-scrim,
.inspector-close {
  display: none;
}

.workspace__foot {
  display: flex;
  height: 32px;
  flex: none;
  align-items: center;
  gap: 16px;
  padding: 0 17px;
  border-top: 1px solid var(--line-soft);
  background: var(--panel);
  color: var(--ink-35);
  font-family: var(--font-mono);
  font-size: 6.5px;
  letter-spacing: 0.03em;
}

.workspace__foot span:first-child {
  display: flex;
  align-items: center;
  gap: 5px;
}

.foot-dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--sage);
}

.workspace__foot-tip {
  margin-left: auto;
}

.modal-backdrop {
  position: fixed;
  z-index: 1000;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(17, 28, 23, 0.45);
  backdrop-filter: blur(5px);
}

.conflict-modal {
  position: relative;
  width: min(490px, 100%);
  padding: 25px 26px 22px;
  border: 1px solid rgba(255, 255, 255, 0.55);
  border-radius: 20px;
  background: var(--panel-strong);
  box-shadow: 0 32px 100px rgba(15, 25, 19, 0.28);
}

.conflict-modal__close {
  position: absolute;
  top: 15px;
  right: 15px;
  display: flex;
  width: 27px;
  height: 27px;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  color: var(--ink-35);
}

.conflict-modal__close:hover {
  background: var(--panel-muted);
  color: var(--ink);
}

.conflict-modal__icon {
  display: flex;
  width: 42px;
  height: 42px;
  align-items: center;
  justify-content: center;
  margin-bottom: 16px;
  border-radius: 50%;
  background: var(--danger-soft);
  color: var(--danger);
}

.conflict-modal__eyebrow {
  color: var(--danger);
  font-size: 7.5px;
  font-weight: 600;
  letter-spacing: 0.1em;
}

.conflict-modal h2 {
  margin: 7px 0 0;
  font-family: var(--font-display);
  font-size: 24px;
  font-weight: 500;
  letter-spacing: -0.03em;
}

.conflict-modal__lede {
  margin: 9px 0 0;
  color: var(--ink-55);
  font-size: 10.5px;
  line-height: 1.7;
}

.version-compare {
  display: grid;
  grid-template-columns: 1fr 26px 1fr;
  gap: 9px;
  align-items: center;
  margin-top: 18px;
}

.version-compare article {
  padding: 11px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--panel);
}

.version-compare article.is-cloud {
  border-color: var(--sage-soft);
  background: #f2f6ef;
}

.version-compare__label {
  color: var(--ink-35);
  font-family: var(--font-mono);
  font-size: 6.5px;
  letter-spacing: 0.08em;
}

.version-compare strong {
  display: block;
  margin-top: 5px;
  color: var(--ink);
  font-size: 17px;
  font-weight: 500;
  line-height: 1;
}

.version-compare p {
  margin: 7px 0 0;
  color: var(--ink-50);
  font-size: 8px;
  line-height: 1.6;
}

.version-compare__arrow {
  display: flex;
  justify-content: center;
  color: var(--ink-35);
}

.merge-note {
  display: flex;
  gap: 8px;
  margin-top: 15px;
  padding: 10px;
  border: 1px solid #eadfc6;
  border-radius: 9px;
  background: #faf4e7;
  color: #816d4c;
}

.merge-note :deep(svg) {
  flex: none;
  margin-top: 1px;
}

.merge-note p {
  margin: 0;
  font-size: 8.5px;
  line-height: 1.65;
}

.merge-note strong {
  font-family: var(--font-mono);
  font-size: 8px;
}

.conflict-modal__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 19px;
}

.conflict-modal__actions .btn {
  padding: 0 13px;
}

.conflict-modal__later {
  display: block;
  margin: 11px auto 0;
  color: var(--ink-35);
  font-size: 8.5px;
}

.conflict-modal__later:hover {
  color: var(--ink-55);
}

.toast-stack {
  position: fixed;
  z-index: 1200;
  right: 24px;
  bottom: 24px;
  display: flex;
  width: min(360px, calc(100vw - 48px));
  flex-direction: column;
  gap: 7px;
  pointer-events: none;
}

.toast {
  display: flex;
  min-height: 38px;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 10px;
  background: rgba(23, 36, 30, 0.94);
  box-shadow: 0 14px 36px rgba(20, 30, 24, 0.22);
  color: rgba(255, 250, 239, 0.88);
  font-size: 9.5px;
  line-height: 1.45;
  pointer-events: auto;
  backdrop-filter: blur(12px);
}

.toast__mark {
  display: flex;
  width: 20px;
  height: 20px;
  flex: none;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.08);
}

.toast--success .toast__mark {
  color: #a2c6a7;
}

.toast--error .toast__mark {
  color: #eea18b;
}

.toast--warning .toast__mark {
  color: #e7c386;
}

.toast > span:nth-child(2) {
  flex: 1;
}

.toast button {
  display: flex;
  padding: 4px;
  color: rgba(255, 250, 239, 0.35);
}

.toast button:hover {
  color: #fff;
}

.toast-enter-active,
.toast-leave-active {
  transition:
    opacity 180ms ease,
    transform 180ms ease;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(5px);
}

@media (max-width: 1280px) {
  .workspace__body {
    grid-template-columns: 70px minmax(0, 1fr) 264px;
  }

  .plan-counts span:nth-child(2) {
    display: none;
  }
}

@media (max-height: 760px) {
  .floorplan-view {
    padding: 14px 18px 13px;
    gap: 12px;
  }

  .workspace__head {
    height: 55px;
  }
}

@media (max-width: 760px) {
  .floorplan-view {
    padding: 10px;
    gap: 9px;
  }

  .workspace__head {
    height: auto;
    flex-wrap: wrap;
    gap: 7px;
    padding: 9px 10px;
  }

  .workspace__center,
  .plan-counts {
    display: none;
  }

  .workspace__actions {
    width: 100%;
    justify-content: flex-end;
  }

  .workspace__body {
    position: relative;
    grid-template-columns: 58px minmax(0, 1fr);
  }

  .workspace__body :deep(.inspector) {
    position: absolute;
    z-index: 6;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(272px, calc(100% - 58px));
    box-shadow: -18px 0 40px rgba(23, 35, 29, 0.18);
    transform: translateX(105%);
    transition: transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }

  .workspace__body.is-inspector-open :deep(.inspector) {
    transform: none;
  }

  .inspector-scrim {
    position: absolute;
    z-index: 5;
    inset: 0;
    display: block;
    border: 0;
    background: rgba(19, 30, 24, 0.28);
    backdrop-filter: blur(1px);
  }

  .mobile-props {
    display: inline-flex;
  }

  .inspector-close {
    position: absolute;
    z-index: 7;
    top: 9px;
    right: 9px;
    display: flex;
    width: 29px;
    height: 29px;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--line-soft);
    border-radius: 8px;
    background: var(--panel);
    color: var(--ink-55);
  }

  .workspace__foot-tip {
    display: none;
  }
}
</style>
