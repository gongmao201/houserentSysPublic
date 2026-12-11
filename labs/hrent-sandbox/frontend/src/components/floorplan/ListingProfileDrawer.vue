<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useFloorplanStore } from '@/stores/floorplan'
import type { ListingOrientation, ListingProfileInput } from '@/types'
import AppIcon from '../ui/AppIcon.vue'

const props = defineProps<{ open: boolean; focusField?: string | null }>()
const emit = defineEmits<{ close: [] }>()
const store = useFloorplanStore()
const { listingProfile, listingLoading, listingSaving, layout } = storeToRefs(store)
const rootRef = ref<HTMLElement | null>(null)
const form = ref<ListingProfileInput>(blank())
const rentInput = ref('')

const orientationOptions: Array<{ value: ListingOrientation; label: string }> = [
  { value: 'N', label: '北' },
  { value: 'S', label: '南' },
  { value: 'E', label: '东' },
  { value: 'W', label: '西' },
  { value: 'NE', label: '东北' },
  { value: 'NW', label: '西北' },
  { value: 'SE', label: '东南' },
  { value: 'SW', label: '西南' },
]

function blank(): ListingProfileInput {
  return {
    title: '',
    address: '',
    monthlyRentCents: 0,
    depositMonths: 0,
    utilityWaterRate: 0,
    utilityElectricRate: 0,
    utilityGasRate: 0,
    orientation: null,
    floor: '',
    note: '',
    coverSnapshotId: '',
  }
}

function syncForm(): void {
  const profile = listingProfile.value
  if (!profile) {
    form.value = blank()
    rentInput.value = ''
    return
  }
  form.value = {
    title: profile.title,
    address: profile.address,
    monthlyRentCents: profile.monthlyRentCents,
    depositMonths: profile.depositMonths,
    utilityWaterRate: profile.utilityWaterRate,
    utilityElectricRate: profile.utilityElectricRate,
    utilityGasRate: profile.utilityGasRate,
    orientation: profile.orientation,
    floor: profile.floor,
    note: profile.note,
    coverSnapshotId: profile.coverSnapshotId,
  }
  rentInput.value = profile.monthlyRentCents ? String(Math.round(profile.monthlyRentCents / 100)) : ''
}

watch([() => props.open, listingProfile], () => {
  if (props.open) syncForm()
}, { immediate: true })

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    await nextTick()
    const target = props.focusField
      ? rootRef.value?.querySelector<HTMLElement>(`[data-field="${props.focusField}"]`)
      : null
    target?.focus()
    target?.scrollIntoView({ block: 'center' })
  },
)

function close(): void {
  if (listingSaving.value) return
  emit('close')
}

function onKeyDown(event: KeyboardEvent): void {
  if (!props.open) return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    close()
  }
}

async function save(): Promise<void> {
  const rent = Number(rentInput.value)
  form.value.monthlyRentCents = Number.isFinite(rent) && rent > 0 ? Math.round(rent * 100) : 0
  const saved = await store.saveListingProfile({ ...form.value })
  if (saved) emit('close')
}

const completenessHint = computed(() =>
  listingProfile.value?.updatedAt
    ? `上次保存 ${listingProfile.value.updatedAt.slice(0, 10)}`
    : '新档案 · 留空字段会计入完整度缺口',
)

onMounted(() => globalThis.addEventListener('keydown', onKeyDown, true))
onBeforeUnmount(() => globalThis.removeEventListener('keydown', onKeyDown, true))
</script>

<template>
  <div v-if="open" class="listing-drawer-layer">
    <button type="button" class="listing-drawer-scrim" aria-label="关闭房源档案" @click="close"></button>
    <aside ref="rootRef" class="listing-drawer" role="dialog" aria-modal="true" aria-label="房源档案">
      <header class="listing-drawer__head">
        <div class="listing-drawer__title">
          <span class="listing-drawer__icon"><AppIcon name="listing" :size="18" /></span>
          <div>
            <span class="section-label">Listing Profile</span>
            <h2>房源档案</h2>
            <p>{{ layout.name }} · {{ completenessHint }}</p>
          </div>
        </div>
        <button type="button" class="icon-btn" aria-label="关闭房源档案" @click="close">
          <AppIcon name="close" :size="15" />
        </button>
      </header>

      <div class="listing-drawer__body">
        <div v-if="listingLoading" class="listing-drawer__state">正在读取档案…</div>
        <template v-else>
          <label class="listing-field">
            <span>房源标题</span>
            <input v-model="form.title" data-field="title" maxlength="80" placeholder="例：梧桐里 · 南向两房" />
          </label>
          <label class="listing-field">
            <span>地址</span>
            <input v-model="form.address" data-field="address" maxlength="160" placeholder="例：广州 · 天河 · 五山路" />
          </label>

          <div class="listing-row">
            <label class="listing-field">
              <span>月租（元）</span>
              <input v-model="rentInput" data-field="monthlyRentCents" type="number" min="0" step="100" placeholder="6600" />
            </label>
            <label class="listing-field">
              <span>押金（月）</span>
              <input v-model.number="form.depositMonths" data-field="depositMonths" type="number" min="0" max="12" step="1" placeholder="2" />
            </label>
          </div>

          <div class="listing-row listing-row--three">
            <label class="listing-field">
              <span>水费（分/单位）</span>
              <input v-model.number="form.utilityWaterRate" data-field="utilityWaterRate" type="number" min="0" step="1" placeholder="350" />
            </label>
            <label class="listing-field">
              <span>电费（分/度）</span>
              <input v-model.number="form.utilityElectricRate" data-field="utilityElectricRate" type="number" min="0" step="1" placeholder="80" />
            </label>
            <label class="listing-field">
              <span>燃气费（分/单位）</span>
              <input v-model.number="form.utilityGasRate" data-field="utilityGasRate" type="number" min="0" step="1" placeholder="320" />
            </label>
          </div>

          <div class="listing-row">
            <label class="listing-field">
              <span>朝向</span>
              <select v-model="form.orientation" data-field="orientation">
                <option :value="null">未填</option>
                <option v-for="option in orientationOptions" :key="option.value" :value="option.value">
                  {{ option.label }} · {{ option.value }}
                </option>
              </select>
            </label>
            <label class="listing-field">
              <span>楼层</span>
              <input v-model="form.floor" data-field="floor" maxlength="20" placeholder="例：3/4 层" />
            </label>
          </div>

          <label class="listing-field">
            <span>封面快照 ID</span>
            <input v-model="form.coverSnapshotId" data-field="coverSnapshotId" maxlength="80" placeholder="可留空；后续从 3D 快照绑定" />
          </label>
          <label class="listing-field">
            <span>备注</span>
            <textarea
              v-model="form.note"
              data-field="note"
              rows="3"
              maxlength="600"
              placeholder="采光、家具、看房时间等；留空不报错"
            ></textarea>
          </label>

          <div class="listing-drawer__tip">
            <AppIcon name="compass" :size="14" />
            <span>朝向和窗户共同决定“采光与朝向”的 15 分；档案字段按 10 项均分 15 分。</span>
          </div>
        </template>
      </div>

      <footer class="listing-drawer__foot">
        <span class="listing-drawer__hint">金额按分存储，月租输入元后自动换算。</span>
        <div class="listing-drawer__actions">
          <button type="button" class="btn btn--small" :disabled="listingSaving" @click="close">取消</button>
          <button type="button" class="btn btn--small btn--primary" :disabled="listingSaving || listingLoading" @click="save">
            <AppIcon :name="listingSaving ? 'refresh' : 'save'" :size="14" />
            {{ listingSaving ? '保存中' : '保存档案' }}
          </button>
        </div>
      </footer>
    </aside>
  </div>
</template>

<style scoped>
.listing-drawer-layer {
  position: fixed;
  z-index: 60;
  inset: 0;
  display: flex;
  justify-content: flex-end;
  padding: 16px;
}

.listing-drawer-scrim {
  position: absolute;
  inset: 0;
  background: rgba(24, 35, 30, 0.18);
}

.listing-drawer {
  position: relative;
  display: flex;
  width: min(430px, calc(100vw - 24px));
  max-height: calc(100vh - 32px);
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--surface-raised);
  box-shadow: var(--shadow-card);
  animation: drawer-in 220ms cubic-bezier(.2,.7,.2,1);
}

@keyframes drawer-in {
  from { opacity: 0; transform: translateX(14px); }
  to { opacity: 1; transform: translateX(0); }
}

.listing-drawer__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px 16px;
  border-bottom: 1px solid var(--line);
}

.listing-drawer__title {
  display: flex;
  gap: 11px;
}

.listing-drawer__icon {
  display: grid;
  width: 34px;
  height: 34px;
  flex: none;
  place-items: center;
  border-radius: var(--radius-xs);
  background: var(--sage-soft);
  color: var(--sage-deep);
}

.listing-drawer__title h2 {
  margin: 2px 0 0;
  color: var(--ink);
  font-family: var(--font-display);
  font-size: 18px;
  font-weight: 650;
  line-height: 1.3;
}

.listing-drawer__title p {
  margin: 4px 0 0;
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.4;
}

.listing-drawer__body {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  gap: 12px;
  padding: 16px 20px;
  overflow-y: auto;
}

.listing-drawer__state {
  display: grid;
  min-height: 180px;
  place-items: center;
  color: var(--text-muted);
  font-size: 12px;
}

.listing-field {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 5px;
}

.listing-field > span {
  color: var(--ink-55);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.4;
}

.listing-field input,
.listing-field select,
.listing-field textarea {
  width: 100%;
  min-height: 36px;
  padding: 7px 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-xs);
  background: var(--panel);
  color: var(--ink);
  font: 400 13px/1.55 var(--font-sans);
  outline: none;
  transition: border-color 140ms cubic-bezier(.2,.8,.2,1), background-color 140ms cubic-bezier(.2,.8,.2,1);
}

.listing-field input:focus,
.listing-field select:focus,
.listing-field textarea:focus {
  border-color: var(--sage);
  background: var(--surface-raised);
}

.listing-field input::placeholder,
.listing-field textarea::placeholder {
  color: var(--text-faint);
}

.listing-field textarea {
  min-height: 74px;
  resize: vertical;
}

.listing-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.listing-row--three {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.listing-drawer__tip {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 10px 12px;
  border-radius: var(--radius-xs);
  background: var(--sage-soft);
  color: var(--sage-deep);
  font-size: 11px;
  line-height: 1.5;
}

.listing-drawer__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 20px 16px;
  border-top: 1px solid var(--line);
}

.listing-drawer__hint {
  color: var(--text-muted);
  font-size: 10px;
  line-height: 1.4;
}

.listing-drawer__actions {
  display: flex;
  flex: none;
  gap: 8px;
}

@media (max-width: 720px) {
  .listing-drawer-layer {
    padding: 8px;
  }

  .listing-drawer {
    width: calc(100vw - 16px);
    max-height: calc(100vh - 16px);
  }

  .listing-row,
  .listing-row--three {
    grid-template-columns: minmax(0, 1fr);
  }

  .listing-drawer__head,
  .listing-drawer__body,
  .listing-drawer__foot {
    padding-right: 16px;
    padding-left: 16px;
  }

  .listing-drawer__foot {
    flex-direction: column;
    align-items: stretch;
  }

  .listing-drawer__actions {
    justify-content: flex-end;
  }
}

@media (prefers-reduced-motion: reduce) {
  .listing-drawer {
    animation: none;
  }
}
</style>
