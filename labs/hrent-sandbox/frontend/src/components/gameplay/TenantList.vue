<script setup lang="ts">
import { computed, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useGameplayStore } from '@/stores/gameplay'
import { formatCurrency, formatMessageTime, RENT_STATUS_LABEL, tenantInitial } from '@/modules/gameplay/presenters'
import { moodLabel } from '@/modules/gameplay/operations'
import type { RentStatus } from '@/types'
import AppIcon from '../ui/AppIcon.vue'

const gameplay = useGameplayStore()
const { tenants, activeTenant, loadingRoster, loadingTenant, backendOnline } = storeToRefs(gameplay)

type RosterFilter = 'all' | 'tenant' | 'prospect'
const filter = ref<RosterFilter>('all')
const query = ref('')

const filtered = computed(() => {
  const needle = query.value.trim().toLowerCase()
  return tenants.value.filter((tenant) => {
    if (filter.value === 'tenant' && tenant.role !== 'tenant') return false
    if (filter.value === 'prospect' && tenant.role !== 'prospect') return false
    if (!needle) return true
    return `${tenant.name} ${tenant.roomLabel}`.toLowerCase().includes(needle)
  })
})

const counts = computed(() => ({
  all: tenants.value.length,
  tenant: tenants.value.filter((tenant) => tenant.role === 'tenant').length,
  prospect: tenants.value.filter((tenant) => tenant.role === 'prospect').length,
}))

const contracted = computed(() => tenants.value.filter((tenant) => tenant.rentStatus !== 'NONE'))
const totalRent = computed(() => contracted.value.reduce((sum, tenant) => sum + tenant.monthlyRentCents, 0))
const paidRent = computed(() =>
  contracted.value.filter((tenant) => tenant.rentStatus === 'PAID').reduce((sum, tenant) => sum + tenant.monthlyRentCents, 0),
)
const outstanding = computed(() => Math.max(0, totalRent.value - paidRent.value))
const paidPercent = computed(() => (totalRent.value ? Math.round((paidRent.value / totalRent.value) * 100) : 0))

function statusLabel(status: RentStatus, role: string): string {
  if (role === 'prospect') return '看房中'
  return RENT_STATUS_LABEL[status]
}

function statusTone(status: RentStatus, role: string): string {
  if (role === 'prospect') return 'blue'
  if (status === 'PAID') return 'sage'
  if (status === 'OVERDUE') return 'danger'
  if (status === 'DUE') return 'amber'
  return 'neutral'
}

async function chooseTenant(tenantId: string): Promise<void> {
  if (activeTenant.value?.id === tenantId) return
  await gameplay.loadTenant(tenantId)
}

async function refresh(): Promise<void> {
  await gameplay.refreshRoster()
}
</script>

<template>
  <aside class="tenant-panel">
    <div class="tenant-panel__head">
      <div>
        <span class="tenant-panel__eyebrow mono">RESIDENTS / {{ tenants.length }}</span>
        <h2>租客名录</h2>
      </div>
      <button
        type="button"
        class="icon-btn refresh-button"
        :class="{ 'is-spinning': loadingRoster }"
        aria-label="刷新租客列表"
        :disabled="loadingRoster"
        @click="refresh"
      >
        <AppIcon name="refresh" :size="14" />
      </button>
    </div>

    <div class="search-box">
      <AppIcon name="search" :size="13" />
      <input v-model="query" type="search" placeholder="搜索姓名或房号" aria-label="搜索租客" />
      <button v-if="query" type="button" aria-label="清除搜索" @click="query = ''">
        <AppIcon name="close" :size="10" />
      </button>
    </div>

    <div class="filter-tabs" role="tablist" aria-label="租客筛选">
      <button
        v-for="item in [
          { key: 'all', label: '全部', count: counts.all },
          { key: 'tenant', label: '在租', count: counts.tenant },
          { key: 'prospect', label: '看房', count: counts.prospect },
        ]"
        :key="item.key"
        type="button"
        :class="{ 'is-active': filter === item.key }"
        role="tab"
        :aria-selected="filter === item.key"
        @click="filter = item.key as RosterFilter"
      >
        {{ item.label }} <span class="mono">{{ item.count }}</span>
      </button>
    </div>

    <div class="tenant-list" :class="{ 'is-loading': loadingRoster && !tenants.length }">
      <div v-if="loadingRoster && !tenants.length" class="roster-placeholder">
        <span></span>
        <p>正在载入租客档案</p>
      </div>

      <button
        v-for="tenant in filtered"
        :key="tenant.id"
        type="button"
        class="tenant-card"
        :class="{ 'is-active': activeTenant?.id === tenant.id }"
        @click="chooseTenant(tenant.id)"
      >
        <span class="tenant-card__rail"></span>
        <span class="tenant-card__top">
          <span class="avatar" :style="{ background: tenant.avatarTone }">{{ tenantInitial(tenant) }}</span>
          <span class="tenant-card__identity">
            <strong>{{ tenant.name }}</strong>
            <span>{{ tenant.roomLabel }} · {{ tenant.role === 'prospect' ? '意向客户' : '在租租客' }}</span>
          </span>
          <span class="tenant-card__rent" :class="`tone-${statusTone(tenant.rentStatus, tenant.role)}`">
            {{ statusLabel(tenant.rentStatus, tenant.role) }}
          </span>
        </span>

        <span class="tenant-card__preview">
          {{ tenant.lastMessagePreview || '还没有新的对话记录' }}
        </span>

        <span class="tenant-card__foot">
          <span class="tenant-card__meta">
            <span v-if="tenant.openRepairCount" class="repair-count">
              <AppIcon name="wrench" :size="10" />
              {{ tenant.openRepairCount }} 个待办
            </span>
            <span v-else class="tenant-mood" :class="`tenant-mood--${tenant.mood}`">
              {{ moodLabel(tenant.mood) }} · 信任 {{ tenant.trustScore }}
            </span>
          </span>
          <span class="tenant-card__time mono">{{ tenant.lastMessageAt ? formatMessageTime(tenant.lastMessageAt) : '—' }}</span>
        </span>
      </button>

      <div v-if="!loadingRoster && !filtered.length" class="roster-empty">
        <span><AppIcon name="users" :size="18" /></span>
        <p>{{ backendOnline ? '没有匹配的租客' : '后端离线，暂无法载入名录' }}</p>
        <button v-if="!backendOnline" type="button" class="btn btn--small" @click="gameplay.initialize()">重新连接</button>
      </div>
    </div>

    <div class="portfolio">
      <div class="portfolio__head">
        <span class="mono">MONTHLY ROLL</span>
        <span class="portfolio__ratio mono">{{ paidPercent }}%</span>
      </div>
      <strong class="portfolio__amount">{{ formatCurrency(totalRent) }}</strong>
      <div class="portfolio__bar"><i :style="{ width: `${paidPercent}%` }"></i></div>
      <div class="portfolio__split">
        <span><i class="is-sage"></i> 已收 {{ formatCurrency(paidRent) }}</span>
        <span><i class="is-amber"></i> 待收 {{ formatCurrency(outstanding) }}</span>
      </div>
    </div>

    <Transition name="fade">
      <div v-if="loadingTenant" class="tenant-panel__loading">
        <span></span>
        同步档案中
      </div>
    </Transition>
  </aside>
</template>

<style scoped>
.tenant-panel {
  position: relative;
  display: flex;
  min-height: 0;
  flex-direction: column;
  border-right: 1px solid var(--line-soft);
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.28), transparent 45%),
    var(--panel);
}

.tenant-panel__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 17px 15px 0;
}

.tenant-panel__eyebrow {
  color: var(--ink-35);
  font-size: 6.5px;
  font-weight: 600;
  letter-spacing: 0.1em;
}

.tenant-panel__head h2 {
  margin: 4px 0 0;
  font-family: var(--font-display);
  font-size: 18px;
  font-weight: 500;
  letter-spacing: -0.035em;
}

.refresh-button {
  width: 26px;
  height: 26px;
  margin-top: 2px;
  border-color: var(--line-soft);
}

.refresh-button.is-spinning :deep(svg) {
  animation: rotate 0.9s linear infinite;
}

@keyframes rotate {
  to {
    transform: rotate(360deg);
  }
}

.search-box {
  display: flex;
  min-height: 33px;
  align-items: center;
  gap: 7px;
  margin: 14px 14px 0;
  padding: 0 9px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--panel-strong);
  color: var(--ink-35);
  transition:
    border-color 160ms ease,
    box-shadow 160ms ease;
}

.search-box:focus-within {
  border-color: var(--ink-35);
  box-shadow: 0 0 0 3px rgba(54, 71, 60, 0.05);
}

.search-box input {
  width: 100%;
  min-width: 0;
  background: transparent;
  color: var(--ink-65);
  font-size: 9px;
}

.search-box input::placeholder {
  color: var(--ink-30);
}

.search-box input::-webkit-search-cancel-button {
  display: none;
}

.search-box button {
  display: flex;
  padding: 2px;
  color: var(--ink-35);
}

.filter-tabs {
  display: flex;
  gap: 3px;
  margin: 10px 14px 0;
  padding: 2px;
  border-radius: 7px;
  background: var(--panel-muted);
}

.filter-tabs button {
  flex: 1;
  padding: 5px 4px;
  border-radius: 5px;
  color: var(--ink-40);
  font-size: 8px;
  transition:
    background-color 160ms ease,
    color 160ms ease,
    box-shadow 160ms ease;
}

.filter-tabs button span {
  margin-left: 2px;
  font-size: 6.5px;
}

.filter-tabs button.is-active {
  background: var(--panel-strong);
  box-shadow: 0 1px 4px rgba(47, 57, 50, 0.08);
  color: var(--ink);
  font-weight: 600;
}

.tenant-list {
  min-height: 0;
  flex: 1;
  padding: 11px 10px 10px;
  overflow-y: auto;
}

.tenant-list.is-loading {
  display: flex;
  align-items: center;
  justify-content: center;
}

.roster-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 9px;
  color: var(--ink-35);
  font-family: var(--font-mono);
  font-size: 7px;
  letter-spacing: 0.05em;
}

.roster-placeholder span,
.tenant-panel__loading span {
  width: 17px;
  height: 17px;
  border: 1.5px solid var(--line);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: rotate 0.8s linear infinite;
}

.tenant-card {
  position: relative;
  display: flex;
  width: 100%;
  flex-direction: column;
  gap: 7px;
  padding: 10px 10px 9px 12px;
  border: 1px solid transparent;
  border-radius: 10px;
  text-align: left;
  transition:
    background-color 150ms ease,
    border-color 150ms ease;
}

.tenant-card + .tenant-card {
  margin-top: 2px;
}

.tenant-card:hover {
  background: rgba(255, 255, 255, 0.6);
}

.tenant-card.is-active {
  border-color: var(--line);
  background: var(--panel-strong);
  box-shadow: 0 4px 16px rgba(41, 53, 45, 0.05);
}

.tenant-card__rail {
  position: absolute;
  top: 12px;
  bottom: 12px;
  left: 0;
  width: 2px;
  border-radius: 2px;
  background: transparent;
}

.tenant-card.is-active .tenant-card__rail {
  background: var(--accent);
}

.tenant-card__top {
  display: flex;
  align-items: center;
  gap: 8px;
}

.avatar {
  display: flex;
  width: 32px;
  height: 32px;
  flex: none;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(48, 62, 53, 0.08);
  border-radius: 9px;
  color: rgba(35, 48, 40, 0.75);
  font-family: var(--font-serif);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: -0.04em;
}

.tenant-card__identity {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.tenant-card__identity strong {
  color: var(--ink-80);
  font-size: 10.5px;
  font-weight: 600;
}

.tenant-card.is-active .tenant-card__identity strong {
  color: var(--ink);
}

.tenant-card__identity > span {
  color: var(--ink-35);
  font-size: 7.5px;
}

.tenant-card__rent {
  flex: none;
  padding: 3px 5px;
  border-radius: 4px;
  font-size: 6.5px;
  font-weight: 600;
  letter-spacing: 0.01em;
}

.tone-sage {
  background: var(--sage-soft);
  color: var(--sage-deep);
}

.tone-danger {
  background: var(--danger-soft);
  color: var(--danger);
}

.tone-amber {
  background: var(--amber-soft);
  color: #8d631d;
}

.tone-blue {
  background: var(--blue-soft);
  color: #3b6870;
}

.tone-neutral {
  background: var(--panel-muted);
  color: var(--ink-40);
}

.tenant-card__preview {
  display: -webkit-box;
  overflow: hidden;
  color: var(--ink-45, #7f8981);
  font-size: 8px;
  line-height: 1.55;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 1;
}

.tenant-card__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.tenant-card__meta {
  display: flex;
  min-width: 0;
  align-items: center;
}

.repair-count {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: #9b6920;
  font-size: 7px;
  font-weight: 500;
}

.quiet {
  color: var(--ink-30);
  font-size: 7px;
}

.tenant-mood {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--ink-35);
  font-size: 7px;
}

.tenant-mood--anxious,
.tenant-mood--upset {
  color: #a26325;
}

.tenant-mood--pleased {
  color: #4f785c;
}

.tenant-card__time {
  flex: none;
  color: var(--ink-30);
  font-size: 6.2px;
}

.roster-empty {
  display: flex;
  height: 160px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
  color: var(--ink-35);
  text-align: center;
}

.roster-empty > span {
  display: flex;
  width: 40px;
  height: 40px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--panel-muted);
}

.roster-empty p {
  margin: 0;
  font-size: 8.5px;
}

.portfolio {
  flex: none;
  margin: 0 13px 13px;
  padding: 11px;
  border: 1px solid var(--line-soft);
  border-radius: 11px;
  background:
    radial-gradient(circle at 100% 0%, rgba(228, 98, 63, 0.07), transparent 50%),
    var(--panel-strong);
}

.portfolio__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--ink-35);
  font-size: 6px;
  font-weight: 500;
  letter-spacing: 0.09em;
}

.portfolio__ratio {
  color: var(--sage-deep);
  font-size: 6.5px;
  font-weight: 600;
}

.portfolio__amount {
  display: block;
  margin-top: 5px;
  color: var(--ink);
  font-family: var(--font-serif);
  font-size: 20px;
  font-weight: 500;
  letter-spacing: -0.035em;
  line-height: 1;
}

.portfolio__bar {
  height: 3px;
  margin-top: 8px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--line-soft);
}

.portfolio__bar i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--sage), #8da58f);
  transition: width 400ms ease;
}

.portfolio__split {
  display: flex;
  justify-content: space-between;
  gap: 5px;
  margin-top: 7px;
  color: var(--ink-35);
  font-size: 6.5px;
}

.portfolio__split span {
  display: flex;
  align-items: center;
  gap: 3px;
}

.portfolio__split i {
  width: 3px;
  height: 3px;
  border-radius: 50%;
}

.portfolio__split i.is-sage {
  background: var(--sage);
}

.portfolio__split i.is-amber {
  background: var(--amber);
}

.tenant-panel__loading {
  position: absolute;
  z-index: 3;
  right: 13px;
  bottom: 86px;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px 8px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: rgba(255, 253, 247, 0.94);
  box-shadow: 0 6px 16px rgba(42, 52, 45, 0.08);
  color: var(--ink-40);
  font-size: 6.5px;
  backdrop-filter: blur(8px);
}

.tenant-panel__loading span {
  width: 10px;
  height: 10px;
  border-width: 1px;
}

@media (max-width: 1280px) {
  .tenant-panel__head {
    padding-left: 12px;
    padding-right: 12px;
  }

  .search-box,
  .filter-tabs {
    margin-right: 11px;
    margin-left: 11px;
  }

  .tenant-list {
    padding-right: 7px;
    padding-left: 7px;
  }

  .tenant-card {
    padding-right: 8px;
    padding-left: 10px;
  }

  .portfolio {
    margin-right: 10px;
    margin-left: 10px;
  }
}
</style>
