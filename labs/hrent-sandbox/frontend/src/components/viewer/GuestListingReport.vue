<script setup lang="ts">
import { computed } from 'vue'
import type { ListingProfile, TourBooking, TourSlotSummary } from '@/types'
import type { GuestPreference, ListingReport, PreferenceMatch } from '@/engine/listing/report'
import AppIcon from '@/components/ui/AppIcon.vue'

const props = defineProps<{
  report: ListingReport
  profile: ListingProfile | null
  preference: GuestPreference
  match: PreferenceMatch
  slots: TourSlotSummary[]
  booking: TourBooking | null
  bookingLabel: string
  bookingMessage: string
  selectedSlot: string
  guestName: string
  submitted: boolean
  saving: boolean
}>()

const emit = defineEmits<{
  close: []
  locate: [roomId: string]
  book: []
  'update:selectedSlot': [slot: string]
  'update:guestName': [name: string]
  'update:preference': [value: GuestPreference]
}>()

const slots = computed(() => props.slots)

function updatePreference(patch: Partial<GuestPreference>): void {
  emit('update:preference', { ...props.preference, ...patch })
}

const budgetMin = computed({
  get: () => props.preference.budgetMinYuan,
  set: (value: number) => updatePreference({ budgetMinYuan: Number(value) || 0 }),
})
const budgetMax = computed({
  get: () => props.preference.budgetMaxYuan,
  set: (value: number) => updatePreference({ budgetMaxYuan: Number(value) || 0 }),
})

function yuan(cents: number): string {
  return cents > 0 ? `¥${(cents / 100).toLocaleString('zh-CN')}` : '待填'
}

function rate(cents: number, unit: string): string {
  return cents > 0 ? `¥${(cents / 100).toFixed(2)}/${unit}` : '待填'
}

function slotTaken(slot: string): number {
  return slots.value.find((item) => item.slot === slot)?.taken ?? 0
}

function slotCapacity(slot: string): number {
  return slots.value.find((item) => item.slot === slot)?.capacity ?? 2
}

function slotFull(slot: string): boolean {
  const summary = slots.value.find((item) => item.slot === slot)
  return summary ? !summary.available : false
}

function toneColor(tone: PreferenceMatch['tone']): string {
  if (tone === 'good') return 'var(--score-good)'
  if (tone === 'warn') return 'var(--score-warn)'
  return 'var(--score-bad)'
}

const ringStyle = computed(() => ({
  stroke: toneColor(props.match.tone),
  '--ring-color': toneColor(props.match.tone),
}))
</script>

<template>
  <div class="report-shell" data-testid="guest-listing-report">
    <div class="report-scroll">
      <header class="report-hero">
        <div class="report-hero__copy">
          <span class="report-kicker mono">LISTING REPORT / 看房前报告</span>
          <h2>{{ report.listingTitle }}</h2>
          <p v-if="report.listingAddress">{{ report.listingAddress }}</p>
          <p v-else class="report-placeholder">房源档案未填地址，可先看向户型、采光与管线。</p>
          <div class="report-hero__chips">
            <span><AppIcon name="floorplan" :size="13" />{{ report.layoutHeading }}</span>
            <span><AppIcon name="ruler" :size="13" />{{ report.totalAreaM2 }} ㎡</span>
            <span><AppIcon name="compass" :size="13" />{{ report.orientation || '朝向待填' }}</span>
            <span><AppIcon name="window" :size="13" />{{ report.windowCount }} 扇窗</span>
          </div>
        </div>
        <div class="report-hero__side">
          <div class="match-ring" :class="`is-${match.tone}`">
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle class="match-ring__track" cx="50" cy="50" r="42" />
              <circle
                class="match-ring__value"
                cx="50"
                cy="50"
                r="42"
                pathLength="100"
                :style="{ ...ringStyle, strokeDasharray: `${match.score} 100` }"
              />
            </svg>
            <strong class="mono">{{ match.score }}<small>%</small></strong>
            <span>匹配度</span>
          </div>
          <button type="button" class="report-close" @click="emit('close')">
            <AppIcon name="cube" :size="14" />
            进入 3D
          </button>
        </div>
      </header>

      <section class="report-booking" aria-label="预约看房">
        <div class="report-booking__head">
          <div>
            <span class="report-kicker mono">BOOK A VISIT</span>
            <strong>先选时段，房东确认后会收到站内消息</strong>
          </div>
          <span class="report-booking__hint mono">每时段 2 组 · 实时余量</span>
        </div>
        <div class="report-slots">
          <button
            v-for="slot in slots"
            :key="slot.slot"
            type="button"
            :class="{ 'is-active': selectedSlot === slot.slot, 'is-full': slotFull(slot.slot) }"
            :disabled="slotFull(slot.slot) || submitted"
            @click="emit('update:selectedSlot', slot.slot)"
          >
            <span>{{ slot.slot }}</span>
            <small class="mono">{{ slotTaken(slot.slot) }}/{{ slotCapacity(slot.slot) }}</small>
          </button>
        </div>
        <div class="report-booking__form">
          <label>
            <span>称呼 / 站内联系</span>
            <input
              :value="guestName"
              type="text"
              maxlength="24"
              placeholder="例如：王先生（只留站内称呼）"
              :disabled="submitted"
              @input="emit('update:guestName', ($event.target as HTMLInputElement).value)"
            />
          </label>
          <button
            type="button"
            class="report-book-cta"
            :disabled="submitted || saving"
            @click="emit('book')"
          >
            <AppIcon name="clock" :size="15" />
            {{ bookingLabel }}
          </button>
        </div>
        <div v-if="booking" class="report-booking__status" :class="`is-${booking.status.toLowerCase()}`">
          <span class="report-status-chip">{{ booking.status === 'CONFIRMED' ? '房东已确认' : booking.status === 'CANCELLED' ? '已取消' : '待房东确认' }}</span>
          <p>{{ bookingMessage }}</p>
          <small class="mono">预约号 {{ booking.id }} · {{ booking.slot }}</small>
        </div>
        <p v-else-if="submitted" class="report-booking__pending">
          意向已记录：{{ selectedSlot }}。等待房东确认，15 秒内会自动刷新状态。
        </p>
      </section>

      <div class="report-grid">
        <section class="report-card" style="animation-delay: 0ms">
          <header>
            <span class="report-card__icon"><AppIcon name="floorplan" :size="17" /></span>
            <h3>户型</h3>
            <small class="mono">ROOM MIX</small>
          </header>
          <div class="report-counts">
            <div><strong class="mono">{{ report.roomCounts.bedroom }}</strong><span>卧室</span></div>
            <div><strong class="mono">{{ report.roomCounts.living }}</strong><span>客厅</span></div>
            <div><strong class="mono">{{ report.roomCounts.kitchen }}</strong><span>厨房</span></div>
            <div><strong class="mono">{{ report.roomCounts.bathroom + report.roomCounts.toilet }}</strong><span>卫生间</span></div>
          </div>
          <p class="report-caption">{{ report.layoutHeading }}，共 {{ report.rooms.length }} 个空间；按 functionType 与当前 2D 图纸实时统计。</p>
        </section>

        <section class="report-card" style="animation-delay: 30ms">
          <header>
            <span class="report-card__icon"><AppIcon name="ruler" :size="17" /></span>
            <h3>面积</h3>
            <small class="mono">AREA</small>
          </header>
          <div class="report-total"><strong class="mono">{{ report.totalAreaM2 }}</strong><span>㎡ 建筑面积</span></div>
          <ul class="report-rooms">
            <li v-for="room in report.rooms" :key="room.id">
              <button type="button" class="report-room" @click="emit('locate', room.id)">
                <span class="report-room__dot" :style="{ background: room.functionType === 'other' ? 'var(--line-strong)' : 'var(--sage)' }"></span>
                <span class="report-room__name">{{ room.displayName }}</span>
                <small>{{ room.functionLabel }} · {{ room.doorCount }} 门 {{ room.windowCount }} 窗</small>
                <strong class="mono">{{ room.areaM2 }}</strong>
                <AppIcon name="cube" :size="12" />
              </button>
            </li>
          </ul>
        </section>

        <section class="report-card" style="animation-delay: 60ms">
          <header>
            <span class="report-card__icon"><AppIcon name="sun" :size="17" /></span>
            <h3>朝向与采光</h3>
            <small class="mono">SUNLIGHT</small>
          </header>
          <div class="report-orientation">
            <span class="report-compass">{{ report.orientation || '—' }}</span>
            <p>{{ report.orientationDetail }}</p>
          </div>
          <p class="report-caption">{{ report.sunlightSummary }}</p>
          <ul class="report-sun-list">
            <li v-for="room in report.rooms.filter((item) => item.windowCount > 0).slice(0, 4)" :key="room.id">
              <span>{{ room.displayName }}</span>
              <small>{{ room.windowCount }} 窗 · {{ room.sunlight }}</small>
            </li>
          </ul>
          <p v-if="!report.rooms.some((item) => item.windowCount > 0)" class="report-placeholder">图纸还没有窗，采光结论只能按朝向估算。</p>
        </section>

        <section class="report-card" style="animation-delay: 90ms">
          <header>
            <span class="report-card__icon"><AppIcon name="sofa" :size="17" /></span>
            <h3>家具清单</h3>
            <small class="mono">FURNITURE</small>
          </header>
          <div class="report-furniture">
            <div v-for="group in report.furnitureGroups.filter((item) => item.items.length)" :key="group.roomId">
              <span>{{ group.roomName }}</span>
              <p>{{ group.items.map((item) => item.label).join('、') }}</p>
            </div>
          </div>
          <p v-if="!report.furnitureGroups.some((item) => item.items.length)" class="report-placeholder">尚未布置家具，可先进 3D 看空房尺寸。</p>
        </section>

        <section class="report-card" style="animation-delay: 120ms">
          <header>
            <span class="report-card__icon"><AppIcon name="utility" :size="17" /></span>
            <h3>水电燃气</h3>
            <small class="mono">UTILITY</small>
          </header>
          <div class="report-utility">
            <div v-for="item in report.utility" :key="item.kind" :class="{ 'is-bad': item.hasIssue, 'is-good': item.complete }">
              <strong>{{ item.label }}</strong>
              <span class="mono">{{ item.coveredRooms }}/{{ item.totalRooms }}</span>
              <small>{{ item.detail }}</small>
            </div>
          </div>
          <p class="report-caption">{{ report.utilitySummary }}</p>
        </section>

        <section class="report-card" style="animation-delay: 150ms">
          <header>
            <span class="report-card__icon"><AppIcon name="sensor" :size="17" /></span>
            <h3>智能设备</h3>
            <small class="mono">SMART</small>
          </header>
          <div class="report-smart-summary">
            <span><strong class="mono">{{ report.smart.sensors }}</strong> 传感器</span>
            <span><strong class="mono">{{ report.smart.logic }}</strong> 逻辑</span>
            <span><strong class="mono">{{ report.smart.actuators }}</strong> 执行器</span>
          </div>
          <ul v-if="report.smart.items.length" class="report-smart-list">
            <li v-for="item in report.smart.items" :key="item.id">
              <span>{{ item.label }}</span>
              <small>{{ item.roomName }} · {{ item.kind }}</small>
            </li>
          </ul>
          <p v-else class="report-placeholder">这套房还没有配置智能设备。</p>
        </section>

        <section class="report-card" style="animation-delay: 180ms">
          <header>
            <span class="report-card__icon"><AppIcon name="wallet" :size="17" /></span>
            <h3>租金与费率</h3>
            <small class="mono">RENT</small>
          </header>
          <div class="report-rent">
            <div class="report-rent__main">
              <strong class="mono">{{ yuan(report.rent.monthlyRentCents) }}</strong>
              <span>月租</span>
            </div>
            <div class="report-rent__line"><span>押金</span><strong>{{ report.rent.depositMonths ? `${report.rent.depositMonths} 个月 · ${yuan(report.rent.depositCents)}` : '待填' }}</strong></div>
            <div class="report-rent__line"><span>水费</span><strong>{{ rate(report.rent.waterRate, '吨') }}</strong></div>
            <div class="report-rent__line"><span>电费</span><strong>{{ rate(report.rent.electricRate, '度') }}</strong></div>
            <div class="report-rent__line"><span>燃气</span><strong>{{ rate(report.rent.gasRate, 'm³') }}</strong></div>
          </div>
          <p v-if="report.profileMissing.length" class="report-caption">档案待补：{{ report.profileMissing.join('、') }}。金额为空不报错，按“待填”展示。</p>
        </section>

        <section class="report-card report-card--match" style="animation-delay: 210ms">
          <header>
            <span class="report-card__icon"><AppIcon name="spark" :size="17" /></span>
            <h3>偏好匹配</h3>
            <small class="mono">FIT</small>
          </header>
          <p class="report-match-reason">{{ match.reason }}</p>
          <div class="report-pref">
            <div class="report-pref__budget">
              <label>预算下限<input v-model.number="budgetMin" type="number" min="0" step="100" /></label>
              <label>预算上限<input v-model.number="budgetMax" type="number" min="0" step="100" /></label>
            </div>
            <div class="report-pref__radios">
              <span>安静</span>
              <label><input type="radio" :checked="preference.quiet === 'quiet'" @change="updatePreference({ quiet: 'quiet' })" />要安静</label>
              <label><input type="radio" :checked="preference.quiet === 'any'" @change="updatePreference({ quiet: 'any' })" />都可以</label>
              <label><input type="radio" :checked="preference.quiet === 'lively'" @change="updatePreference({ quiet: 'lively' })" />临街热闹</label>
            </div>
            <div class="report-pref__radios">
              <span>养宠</span>
              <label><input type="radio" :checked="preference.pets === 'yes'" @change="updatePreference({ pets: 'yes' })" />要养宠</label>
              <label><input type="radio" :checked="preference.pets === 'no'" @change="updatePreference({ pets: 'no' })" />不养宠</label>
              <label><input type="radio" :checked="preference.pets === 'any'" @change="updatePreference({ pets: 'any' })" />未定</label>
            </div>
          </div>
          <p class="report-caption">偏好只保存在本机 localStorage，不上传后端，不收集手机号。</p>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.report-shell {
  position: absolute;
  inset: 0;
  z-index: 12;
  padding: 16px;
  background: color-mix(in srgb, var(--surface) 84%, transparent);
  backdrop-filter: blur(6px);
  overflow: hidden;
}
.report-scroll {
  height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 4px 6px 28px;
}
.report-hero {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 18px;
  padding: 20px;
  margin-bottom: 12px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--surface-raised);
  box-shadow: var(--shadow-card);
}
.report-hero__copy { min-width: 0; }
.report-kicker { display: block; color: var(--accent); font-size: 9px; letter-spacing: 0.14em; }
.report-hero h2 { margin: 5px 0 3px; font-size: 22px; line-height: 1.25; letter-spacing: -0.02em; }
.report-hero p { margin: 0; color: var(--text-muted); font-size: 11px; }
.report-placeholder { color: var(--text-muted); font-size: 11px; font-style: normal; }
.report-hero__chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
.report-hero__chips span {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 4px 8px; border: 1px solid var(--line); border-radius: 999px;
  color: var(--text-soft); font-size: 10px;
}
.report-hero__side { display: flex; align-items: center; gap: 12px; flex: none; }
.match-ring { position: relative; display: grid; place-items: center; width: 86px; height: 86px; flex: none; }
.match-ring svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.match-ring__track { fill: none; stroke: var(--line); stroke-width: 6; }
.match-ring__value { fill: none; stroke-width: 6; stroke-linecap: round; transform: rotate(-90deg); transform-origin: 50% 50%; }
.match-ring strong { font-size: 20px; line-height: 1; margin-top: 4px; }
.match-ring strong small { font-size: 10px; margin-left: 1px; }
.match-ring span { font-size: 8px; color: var(--text-muted); margin-top: 2px; }
.report-close {
  display: inline-flex; align-items: center; gap: 6px; min-height: 38px;
  padding: 0 13px; border: 1px solid var(--line-strong); border-radius: 999px;
  background: var(--surface); color: var(--text); font-size: 11px;
}
.report-close:hover { border-color: var(--accent); color: var(--accent); }
.report-booking {
  padding: 20px; margin-bottom: 12px; border-radius: 14px;
  border: 1px solid var(--line); background: var(--surface-raised); box-shadow: var(--shadow-card);
}
.report-booking__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.report-booking__head strong { display: block; margin-top: 3px; font-size: 14px; }
.report-booking__hint { color: var(--text-muted); font-size: 9px; white-space: nowrap; }
.report-slots { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 14px; }
.report-slots button {
  display: flex; align-items: center; justify-content: space-between; gap: 6px;
  min-height: 42px; padding: 7px 10px; border: 1px solid var(--line); border-radius: 10px;
  background: var(--surface); color: var(--text); font-size: 10px; text-align: left;
}
.report-slots button small { color: var(--text-muted); font-size: 9px; flex: none; }
.report-slots button.is-active { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 9%, var(--surface)); }
.report-slots button.is-full { opacity: 0.42; text-decoration: line-through; }
.report-booking__form { display: flex; align-items: flex-end; gap: 10px; margin-top: 10px; }
.report-booking__form label { flex: 1; min-width: 0; display: grid; gap: 4px; }
.report-booking__form label span { color: var(--text-muted); font-size: 9px; }
.report-booking__form input {
  width: 100%; height: 40px; padding: 0 11px; border: 1px solid var(--line);
  border-radius: 9px; background: var(--surface); color: var(--text); font: inherit; font-size: 11px;
}
.report-book-cta {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  min-width: 168px; height: 44px; padding: 0 18px; border-radius: 999px; border: 0;
  background: var(--accent); color: #fffdf7; font-size: 12px; font-weight: 600;
}
.report-book-cta:disabled { opacity: 0.5; }
.report-booking__status { margin-top: 10px; padding: 10px 12px; border-radius: 10px; background: var(--sage-soft); color: var(--sage-deep); }
.report-booking__status p { margin: 5px 0 3px; font-size: 11px; color: var(--text); }
.report-booking__status small { font-size: 9px; }
.report-status-chip { font-size: 9px; font-weight: 700; letter-spacing: 0.06em; }
.report-booking__status.is-pending { background: color-mix(in srgb, var(--score-warn) 12%, var(--surface)); }
.report-booking__status.is-cancelled { background: color-mix(in srgb, var(--score-bad) 12%, var(--surface)); }
.report-booking__pending { margin: 9px 0 0; color: var(--sage-deep); font-size: 11px; }
.report-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.report-card {
  padding: 20px; border-radius: 14px; border: 1px solid var(--line);
  background: var(--surface-raised); box-shadow: var(--shadow-card);
  min-width: 0; animation: report-in 240ms ease both;
  transition: transform 140ms ease, box-shadow 140ms ease;
}
.report-card:hover { transform: translateY(-2px); box-shadow: var(--shadow-soft); }
.report-card header { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
.report-card__icon {
  display: grid; place-items: center; width: 30px; height: 30px; border-radius: 9px;
  background: var(--sage-soft); color: var(--sage-deep);
}
.report-card h3 { margin: 0; font-size: 15px; font-weight: 600; }
.report-card header small { margin-left: auto; color: var(--text-muted); font-size: 8px; letter-spacing: 0.1em; }
.report-counts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.report-counts div { display: grid; gap: 2px; padding: 9px 8px; border-radius: 9px; background: var(--surface-sunken); }
.report-counts strong { font-size: 20px; line-height: 1; }
.report-counts span { color: var(--text-muted); font-size: 9px; }
.report-caption { margin: 10px 0 0; color: var(--text-muted); font-size: 11px; line-height: 1.6; }
.report-total { display: flex; align-items: baseline; gap: 8px; margin-bottom: 8px; }
.report-total strong { font-size: 20px; line-height: 1; }
.report-total span { color: var(--text-muted); font-size: 10px; }
.report-rooms { display: grid; gap: 3px; margin: 0; padding: 0; list-style: none; }
.report-room {
  display: grid; grid-template-columns: 8px minmax(0, 1fr) auto auto 12px; align-items: center; gap: 6px;
  width: 100%; padding: 6px 5px; border: 0; border-bottom: 1px dashed var(--line); border-radius: 8px;
  background: transparent; color: var(--text); text-align: left; font-size: 10px;
  transition: transform 140ms ease, box-shadow 140ms ease, background 140ms ease;
}
.report-room:hover {
  background: var(--surface-raised);
  box-shadow: var(--shadow-soft);
  transform: translateY(-2px);
}
.report-room__dot { width: 6px; height: 6px; border-radius: 50%; }
.report-room__name { font-weight: 600; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.report-room small { color: var(--text-muted); font-size: 9px; white-space: nowrap; }
.report-room strong { font-size: 12px; }
.report-orientation { display: flex; align-items: center; gap: 10px; }
.report-compass { display: grid; place-items: center; width: 48px; height: 48px; border-radius: 50%; border: 1px solid var(--sage); color: var(--sage-deep); font-size: 18px; font-weight: 700; flex: none; }
.report-orientation p { margin: 0; font-size: 11px; line-height: 1.5; }
.report-sun-list { margin: 8px 0 0; padding: 0; display: grid; gap: 5px; list-style: none; }
.report-sun-list li { display: flex; justify-content: space-between; gap: 8px; font-size: 10px; }
.report-sun-list small { color: var(--text-muted); font-size: 9px; text-align: right; }
.report-furniture { display: grid; gap: 7px; }
.report-furniture > div { padding-bottom: 5px; border-bottom: 1px dashed var(--line); }
.report-furniture span { color: var(--text-muted); font-size: 9px; }
.report-furniture p { margin: 2px 0 0; font-size: 10px; line-height: 1.5; }
.report-utility { display: grid; gap: 6px; }
.report-utility > div { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 5px; padding: 8px 9px; border-radius: 8px; background: var(--surface-sunken); }
.report-utility strong { font-size: 11px; }
.report-utility span { font-size: 11px; }
.report-utility small { grid-column: 1 / -1; color: var(--text-muted); font-size: 9px; }
.report-utility .is-good strong, .report-utility .is-good span { color: var(--score-good); }
.report-utility .is-bad strong, .report-utility .is-bad span { color: var(--score-bad); }
.report-smart-summary { display: flex; gap: 10px; flex-wrap: wrap; font-size: 10px; }
.report-smart-summary strong { font-size: 14px; }
.report-smart-list { margin: 8px 0 0; padding: 0; list-style: none; display: grid; gap: 4px; }
.report-smart-list li { display: flex; justify-content: space-between; gap: 8px; font-size: 10px; }
.report-smart-list small { color: var(--text-muted); font-size: 9px; }
.report-rent__main { display: flex; align-items: baseline; gap: 7px; }
.report-rent__main strong { font-size: 20px; line-height: 1; }
.report-rent__main span { color: var(--text-muted); font-size: 9px; }
.report-rent__line { display: flex; justify-content: space-between; gap: 8px; padding-top: 6px; margin-top: 6px; border-top: 1px dashed var(--line); font-size: 10px; }
.report-rent__line span { color: var(--text-muted); }
.report-rent__line strong { font-weight: 500; }
.report-card--match .report-match-reason { margin: 0 0 10px; padding: 10px; border-radius: 9px; background: var(--sage-soft); color: var(--sage-deep); font-size: 11px; line-height: 1.6; }
.report-pref { display: grid; gap: 8px; }
.report-pref__budget { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
.report-pref__budget label { display: grid; gap: 4px; color: var(--text-muted); font-size: 9px; }
.report-pref__budget input { height: 34px; padding: 0 8px; border: 1px solid var(--line); border-radius: 7px; background: var(--surface); color: var(--text); font: inherit; font-size: 11px; }
.report-pref__radios { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; font-size: 9px; color: var(--text-muted); }
.report-pref__radios > span { min-width: 34px; }
.report-pref__radios label { display: inline-flex; align-items: center; gap: 3px; color: var(--text); font-size: 9px; }
.report-pref__radios input { width: 13px; height: 13px; accent-color: var(--sage-deep); }
@keyframes report-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@media (max-width: 760px) {
  .report-shell { padding: 10px; }
  .report-hero { flex-direction: column; padding: 16px; }
  .report-hero__side { width: 100%; justify-content: space-between; }
  .report-grid { grid-template-columns: minmax(0, 1fr); }
  .report-booking { padding: 16px; }
  .report-booking__head { flex-direction: column; }
  .report-booking__hint { white-space: normal; }
  .report-slots { grid-template-columns: 1fr; }
  .report-booking__form { flex-direction: column; align-items: stretch; }
  .report-book-cta { width: 100%; }
  .report-counts { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .report-room small { display: none; }
}
</style>
