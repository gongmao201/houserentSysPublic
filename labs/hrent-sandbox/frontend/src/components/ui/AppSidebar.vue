<script setup lang="ts">
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import AppIcon from './AppIcon.vue'
import type { ViewId } from '@/types'
import { useGameplayStore } from '@/stores/gameplay'
import { useFloorplanStore } from '@/stores/floorplan'

defineProps<{ active: ViewId }>()
const emit = defineEmits<{ navigate: [view: ViewId] }>()

const gameplay = useGameplayStore()
const floorplan = useFloorplanStore()
const { tenants, openRepairs, loadingRoster } = storeToRefs(gameplay)
const { backendOnline } = storeToRefs(floorplan)

const navItems: Array<{ id: ViewId; index: string; label: string; english: string; icon: string }> = [
  { id: 'floorplan', index: '01', label: '户型工坊', english: 'FLOORPLAN', icon: 'floorplan' },
  { id: 'viewer', index: '02', label: '空间漫游', english: 'SPACE VIEW', icon: 'cube' },
  { id: 'gameplay', index: '03', label: '租客事务所', english: 'TENANCY', icon: 'chat' },
]

const occupied = computed(() => tenants.value.filter((tenant) => tenant.role === 'tenant').length)
const totalUnits = 4
const overdue = computed(() => tenants.value.filter((tenant) => tenant.rentStatus === 'OVERDUE').length)
const repairCount = computed(() => openRepairs.value.length)
const apiOnline = computed(() => backendOnline.value && gameplay.backendOnline)

const today = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
}).format(new Date())

const landlordInitial = '房'
</script>

<template>
  <aside class="sidebar">
    <div class="brand">
      <div class="brand__mark" aria-hidden="true">
        <span></span><span></span><span></span><span></span>
      </div>
      <div class="brand__copy">
        <strong>ROOMCRAFT</strong>
        <span>房东模拟器</span>
      </div>
      <span class="brand__beta">β</span>
    </div>

    <div class="portfolio">
      <span class="portfolio__label">MANAGED ASSET</span>
      <div class="portfolio__name">梧桐里 · 合租公寓</div>
      <div class="portfolio__meta">
        <span>NO. 02</span>
        <i></i>
        <span>广州 · 天河</span>
      </div>
    </div>

    <nav class="nav" aria-label="工作台导航">
      <button
        v-for="item in navItems"
        :key="item.id"
        class="nav-item"
        :class="{ 'is-active': active === item.id }"
        type="button"
        @click="emit('navigate', item.id)"
      >
        <span class="nav-item__index">{{ item.index }}</span>
        <span class="nav-item__icon"><AppIcon :name="item.icon" :size="19" /></span>
        <span class="nav-item__copy">
          <strong>{{ item.label }}</strong>
          <small>{{ item.english }}</small>
        </span>
        <AppIcon class="nav-item__arrow" name="arrowRight" :size="13" />
      </button>
    </nav>

    <div class="sidebar__spacer"></div>

    <section class="snapshot">
      <div class="snapshot__head">
        <span>今日经营</span>
        <span class="mono">{{ today }}</span>
      </div>
      <div class="snapshot__grid">
        <div>
          <strong class="mono">{{ loadingRoster ? '—' : `${occupied}/${totalUnits}` }}</strong>
          <span>在租房间</span>
        </div>
        <div>
          <strong class="mono" :class="{ 'is-alert': overdue > 0 }">{{ loadingRoster ? '—' : overdue }}</strong>
          <span>逾期账单</span>
        </div>
        <div>
          <strong class="mono">{{ loadingRoster ? '—' : repairCount }}</strong>
          <span>待办工单</span>
        </div>
      </div>
      <div class="snapshot__note">
        <span class="snapshot__pulse"></span>
        <span v-if="overdue">A-102 租金需要跟进</span>
        <span v-else>今日暂无租金风险</span>
        <button type="button" aria-label="前往租客事务所" @click="emit('navigate', 'gameplay')">
          <AppIcon name="arrowRight" :size="13" />
        </button>
      </div>
    </section>

    <footer class="sidebar__footer">
      <div class="api-state">
        <span class="api-state__dot" :class="{ 'is-off': !apiOnline }"></span>
        <span>{{ apiOnline ? 'FASTAPI / SQLITE ONLINE' : 'LOCAL MODE / API OFFLINE' }}</span>
      </div>
      <button class="profile" type="button" @click="emit('navigate', 'gameplay')">
        <span class="profile__avatar">{{ landlordInitial }}</span>
        <span class="profile__copy">
          <strong>房东工作台</strong>
          <small>本地演示空间</small>
        </span>
        <AppIcon name="arrowRight" :size="14" />
      </button>
    </footer>
  </aside>
</template>

<style scoped>
.sidebar {
  position: relative;
  display: flex;
  min-height: 0;
  flex-direction: column;
  padding: 28px 20px 22px;
  background:
    radial-gradient(circle at 18% 12%, rgba(75, 104, 84, 0.3), transparent 28%),
    linear-gradient(168deg, #1b2a22 0%, #15211c 63%, #121b17 100%);
  color: #f8f4e9;
}

.sidebar::after {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image: url("data:image/svg+xml,%3Csvg width='100' height='100' viewBox='0 0 100 100' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100' height='100' filter='url(%23n)' opacity='.045'/%3E%3C/svg%3E");
  content: "";
  mix-blend-mode: soft-light;
}

.brand,
.portfolio,
.nav,
.snapshot,
.sidebar__footer {
  position: relative;
  z-index: 1;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
}

.brand__mark {
  display: grid;
  width: 31px;
  height: 31px;
  flex: none;
  grid-template-columns: 1fr 1fr;
  gap: 3px;
  padding: 4px;
  border: 1px solid rgba(248, 244, 233, 0.24);
  border-radius: 8px;
}

.brand__mark span {
  border-radius: 1.5px;
  background: #f3ede0;
}

.brand__mark span:nth-child(2) {
  opacity: 0.44;
}

.brand__mark span:nth-child(3) {
  opacity: 0.7;
}

.brand__copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 1px;
}

.brand__copy strong {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.16em;
}

.brand__copy span {
  color: var(--sidebar-muted);
  font-size: 10px;
  letter-spacing: 0.08em;
}

.brand__beta {
  margin-left: auto;
  color: var(--sidebar-muted);
  font-family: var(--font-serif);
  font-size: 14px;
  font-style: italic;
}

.portfolio {
  margin: 38px 3px 28px;
}

.portfolio__label {
  color: rgba(248, 244, 233, 0.35);
  font-family: var(--font-mono);
  font-size: 7.5px;
  font-weight: 600;
  letter-spacing: 0.17em;
}

.portfolio__name {
  margin-top: 8px;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.portfolio__meta {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 7px;
  color: var(--sidebar-muted);
  font-family: var(--font-mono);
  font-size: 8px;
  letter-spacing: 0.06em;
}

.portfolio__meta i {
  width: 2px;
  height: 2px;
  border-radius: 50%;
  background: rgba(248, 244, 233, 0.3);
}

.nav {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.nav-item {
  display: flex;
  width: 100%;
  min-height: 57px;
  align-items: center;
  gap: 11px;
  padding: 9px 10px;
  border: 1px solid transparent;
  border-radius: 12px;
  color: rgba(248, 244, 233, 0.56);
  text-align: left;
  transition:
    background-color 180ms ease,
    color 180ms ease,
    border-color 180ms ease,
    transform 180ms ease;
}

.nav-item:hover {
  border-color: rgba(248, 244, 233, 0.1);
  background: rgba(248, 244, 233, 0.045);
  color: rgba(248, 244, 233, 0.9);
}

.nav-item.is-active {
  border-color: rgba(255, 255, 255, 0.1);
  background: #f4efe3;
  color: var(--ink);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.18);
}

.nav-item__index {
  align-self: flex-start;
  padding-top: 3px;
  color: rgba(248, 244, 233, 0.3);
  font-family: var(--font-mono);
  font-size: 7.5px;
}

.nav-item.is-active .nav-item__index {
  color: var(--accent);
}

.nav-item__icon {
  display: flex;
  width: 26px;
  height: 26px;
  flex: none;
  align-items: center;
  justify-content: center;
}

.nav-item__copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 1px;
}

.nav-item__copy strong {
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: 0.03em;
}

.nav-item__copy small {
  color: inherit;
  font-family: var(--font-mono);
  font-size: 7px;
  letter-spacing: 0.14em;
  opacity: 0.45;
}

.nav-item.is-active .nav-item__copy small {
  color: var(--ink-40);
  opacity: 1;
}

.nav-item__arrow {
  opacity: 0;
  transform: translateX(-4px);
  transition:
    opacity 180ms ease,
    transform 180ms ease;
}

.nav-item.is-active .nav-item__arrow,
.nav-item:hover .nav-item__arrow {
  opacity: 1;
  transform: translateX(0);
}

.sidebar__spacer {
  flex: 1;
}

.snapshot {
  padding: 15px;
  border: 1px solid var(--sidebar-line);
  border-radius: 14px;
  background: rgba(248, 244, 233, 0.045);
  backdrop-filter: blur(6px);
}

.snapshot__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: rgba(248, 244, 233, 0.8);
  font-size: 10px;
  font-weight: 600;
}

.snapshot__head .mono {
  color: rgba(248, 244, 233, 0.35);
  font-size: 8px;
}

.snapshot__grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-top: 15px;
}

.snapshot__grid div {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}

.snapshot__grid strong {
  color: #fbf7ec;
  font-size: 19px;
  font-weight: 500;
  letter-spacing: -0.05em;
  line-height: 1;
}

.snapshot__grid strong.is-alert {
  color: #ef916d;
}

.snapshot__grid span {
  color: var(--sidebar-muted);
  font-size: 8px;
}

.snapshot__note {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 14px;
  padding-top: 11px;
  border-top: 1px solid rgba(248, 244, 233, 0.1);
  color: rgba(248, 244, 233, 0.62);
  font-size: 8.5px;
}

.snapshot__pulse {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #e78c66;
  box-shadow: 0 0 0 4px rgba(231, 140, 102, 0.1);
}

.snapshot__note button {
  display: flex;
  margin-left: auto;
  color: rgba(248, 244, 233, 0.55);
}

.sidebar__footer {
  margin-top: 17px;
}

.api-state {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 4px 11px;
  color: rgba(248, 244, 233, 0.27);
  font-family: var(--font-mono);
  font-size: 6.8px;
  letter-spacing: 0.08em;
}

.api-state__dot {
  width: 5px;
  height: 5px;
  flex: none;
  border-radius: 50%;
  background: #8bab86;
  box-shadow: 0 0 0 3px rgba(139, 171, 134, 0.08);
}

.api-state__dot.is-off {
  background: #d37957;
  box-shadow: 0 0 0 3px rgba(211, 121, 87, 0.08);
}

.profile {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 10px;
  padding: 10px 9px;
  border-top: 1px solid var(--sidebar-line);
  color: rgba(248, 244, 233, 0.74);
  text-align: left;
}

.profile:hover {
  color: #fff;
}

.profile__avatar {
  display: flex;
  width: 29px;
  height: 29px;
  flex: none;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(248, 244, 233, 0.15);
  border-radius: 50%;
  background: rgba(248, 244, 233, 0.08);
  font-family: var(--font-serif);
  font-size: 13px;
}

.profile__copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 1px;
}

.profile__copy strong {
  font-size: 10.5px;
  font-weight: 500;
}

.profile__copy small {
  color: rgba(248, 244, 233, 0.34);
  font-size: 8px;
}

@media (max-height: 760px) {
  .portfolio {
    margin: 24px 3px 18px;
  }

  .nav-item {
    min-height: 50px;
  }

  .snapshot {
    padding: 12px;
  }
}

@media (max-width: 980px) {
  .sidebar {
    padding: 22px 14px;
  }

  .portfolio,
  .snapshot,
  .brand__copy,
  .nav-item__copy,
  .nav-item__index,
  .nav-item__arrow,
  .profile__copy,
  .api-state span:last-child {
    display: none;
  }

  .nav-item {
    justify-content: center;
    padding: 8px;
  }

  .nav-item.is-active {
    background: #f4efe3;
  }

  .sidebar__spacer {
    flex: 1;
  }

  .brand {
    justify-content: center;
  }

  .brand__beta {
    display: none;
  }

  .profile {
    justify-content: center;
    padding: 12px 0;
  }
}
</style>
