import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { ApiError, api } from '@/api/client'
import { useLabStore } from '@/stores/lab'
import type { DecisionState, ListingProfile } from '@/types'

export const useDecisionStore = defineStore('decisions', () => {
  const state = ref<DecisionState | null>(null)
  const loading = ref(false)
  const busy = ref(false)
  const error = ref('')

  const cashYuan = computed(() => (state.value ? state.value.cashCents / 100 : 0))
  const hasAccepted = computed(() => Boolean(state.value?.acceptedTenantId))
  const openApplicants = computed(
    () => state.value?.applicants.filter((applicant) => applicant.status === 'OPEN') ?? [],
  )
  const hasOpenEvent = computed(() => state.value?.currentEvent?.status === 'OPEN')

  async function load(layoutId?: string): Promise<void> {
    loading.value = true
    error.value = ''
    try {
      state.value = await api.getDecisionState(layoutId)
    } catch (cause) {
      error.value = cause instanceof ApiError ? cause.message : '经营决策加载失败'
    } finally {
      loading.value = false
    }
  }

  async function refreshApplicants(): Promise<boolean> {
    if (!state.value) return false
    busy.value = true
    error.value = ''
    try {
      state.value = await api.refreshApplicants(state.value.layoutId)
      useLabStore().action('decision.pricing', {
        rentCents: state.value.pricing.monthlyRentCents,
        applicants: state.value.applicants.length,
        demand: state.value.pricing.demandScore,
      })
      return true
    } catch (cause) {
      error.value = cause instanceof ApiError ? cause.message : '候选名单刷新失败'
      return false
    } finally {
      busy.value = false
    }
  }

  async function applyRent(rentCents: number): Promise<boolean> {
    if (!state.value) return false
    busy.value = true
    error.value = ''
    try {
      const profile: ListingProfile = await api.getListingProfile(state.value.layoutId)
      await api.saveListingProfile(state.value.layoutId, {
        title: profile.title,
        address: profile.address,
        monthlyRentCents: Math.max(0, Math.round(rentCents)),
        depositMonths: profile.depositMonths,
        utilityWaterRate: profile.utilityWaterRate,
        utilityElectricRate: profile.utilityElectricRate,
        utilityGasRate: profile.utilityGasRate,
        orientation: profile.orientation,
        floor: profile.floor,
        note: profile.note,
        coverSnapshotId: profile.coverSnapshotId,
      })
      state.value = await api.refreshApplicants(state.value.layoutId)
      useLabStore().action('decision.repriced', {
        rentCents: state.value.pricing.monthlyRentCents,
        marketCents: state.value.pricing.marketRentCents,
        applicants: state.value.applicants.length,
      })
      return true
    } catch (cause) {
      error.value = cause instanceof ApiError ? cause.message : '定价保存失败'
      return false
    } finally {
      busy.value = false
    }
  }

  async function accept(applicantId: string, roomLabel = 'B-202'): Promise<boolean> {
    if (!state.value) return false
    busy.value = true
    error.value = ''
    try {
      state.value = await api.acceptApplicant(applicantId, roomLabel)
      useLabStore().action('decision.accepted', {
        applicantId,
        roomLabel,
        cashCents: state.value.cashCents,
        acceptedTenantId: state.value.acceptedTenantId,
      })
      return true
    } catch (cause) {
      error.value = cause instanceof ApiError ? cause.message : '接受申请失败'
      return false
    } finally {
      busy.value = false
    }
  }

  async function resolveEvent(choice: 'A' | 'B'): Promise<boolean> {
    if (!state.value?.currentEvent) return false
    busy.value = true
    error.value = ''
    try {
      state.value = await api.resolveDecisionEvent(state.value.currentEvent.id, choice)
      useLabStore().action('decision.event-resolved', { choice, cashCents: state.value.cashCents })
      return true
    } catch (cause) {
      error.value = cause instanceof ApiError ? cause.message : '事件处理失败'
      return false
    } finally {
      busy.value = false
    }
  }

  function clearError(): void {
    error.value = ''
  }

  return {
    state,
    loading,
    busy,
    error,
    cashYuan,
    hasAccepted,
    openApplicants,
    hasOpenEvent,
    load,
    refreshApplicants,
    applyRent,
    accept,
    resolveEvent,
    clearError,
  }
})
