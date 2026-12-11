import { ref } from 'vue'
import { defineStore } from 'pinia'
import { ApiError, api } from '@/api/client'
import type { TourBooking, TourBookingInput, TourBookingStatus, TourSlotSummary } from '@/types'

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error) return error.message
  return '看房预约服务暂时不可用'
}

export const useTourStore = defineStore('tours', () => {
  const bookings = ref<TourBooking[]>([])
  const myBooking = ref<TourBooking | null>(null)
  const slots = ref<TourSlotSummary[]>([])
  const loading = ref(false)
  const saving = ref(false)
  const error = ref('')

  async function load(params: { layoutId?: string; status?: TourBookingStatus } = {}): Promise<void> {
    loading.value = true
    error.value = ''
    try {
      bookings.value = await api.listTourBookings(params)
    } catch (cause) {
      error.value = errorMessage(cause)
    } finally {
      loading.value = false
    }
  }

  async function loadSlots(layoutId: string): Promise<void> {
    try {
      slots.value = await api.listTourSlots(layoutId)
    } catch {
      slots.value = []
    }
  }

  async function create(payload: TourBookingInput): Promise<TourBooking | null> {
    saving.value = true
    error.value = ''
    try {
      const booking = await api.createTourBooking(payload)
      bookings.value = [booking, ...bookings.value]
      myBooking.value = booking
      await loadSlots(payload.layoutId)
      return booking
    } catch (cause) {
      error.value = errorMessage(cause)
      return null
    } finally {
      saving.value = false
    }
  }

  async function refreshMine(id: string): Promise<TourBooking | null> {
    if (!id) {
      myBooking.value = null
      return null
    }
    try {
      const booking = await api.getTourBooking(id)
      myBooking.value = booking
      return booking
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) {
        myBooking.value = null
        return null
      }
      return myBooking.value
    }
  }

  async function updateStatus(id: string, status: TourBookingStatus): Promise<boolean> {
    saving.value = true
    error.value = ''
    try {
      const updated = await api.updateTourBooking(id, status)
      const index = bookings.value.findIndex((item) => item.id === id)
      if (index >= 0) bookings.value[index] = updated
      return true
    } catch (cause) {
      error.value = errorMessage(cause)
      return false
    } finally {
      saving.value = false
    }
  }

  function pendingCount(): number {
    return bookings.value.filter((item) => item.status === 'PENDING').length
  }

  return { bookings, myBooking, slots, loading, saving, error, load, loadSlots, create, refreshMine, updateStatus, pendingCount }
})
