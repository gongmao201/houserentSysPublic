import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { ApiError, api } from '@/api/client'
import { useFloorplanStore } from '@/stores/floorplan'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return {
    ...actual,
    api: {
      ...actual.api,
      getLayout: vi.fn(),
      saveLayout: vi.fn(),
    },
  }
})

const getLayout = vi.mocked(api.getLayout)
const saveLayout = vi.mocked(api.saveLayout)

describe('floorplan load/save gate', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  it('blocks save after a non-404 load failure instead of overwriting the server', async () => {
    getLayout.mockRejectedValue(new ApiError(500, 'HTTP_500', '服务器错误'))

    const store = useFloorplanStore()
    await store.load('layout-offline')

    expect(store.loadState).toBe('error')
    expect(store.canSave).toBe(false)
    await expect(store.save()).resolves.toBe(false)
    expect(saveLayout).not.toHaveBeenCalled()
  })

  it('allows first save when the layout is genuinely missing (404)', async () => {
    getLayout.mockRejectedValue(new ApiError(404, 'LAYOUT_NOT_FOUND', '户型尚未保存'))

    const store = useFloorplanStore()
    await store.load('layout-new')

    expect(store.loadState).toBe('missing')
    expect(store.canSave).toBe(true)
    expect(store.layout.id).toBe('layout-new')
    expect(store.layout.version).toBe(0)
  })

  it('creates a ready-to-walk room with four walls and a door in one click', () => {
    const store = useFloorplanStore()
    const before = {
      rooms: store.layout.rooms.length,
      walls: store.layout.walls.length,
      doors: store.layout.doors.length,
    }

    store.quickRoom()

    expect(store.layout.rooms).toHaveLength(before.rooms + 1)
    expect(store.layout.walls).toHaveLength(before.walls + 4)
    expect(store.layout.doors).toHaveLength(before.doors + 1)
    expect(store.selected?.kind).toBe('room')
    expect(store.notices.at(-1)?.message).toContain('4 面墙 + 1 扇门')
    const room = store.layout.rooms.find((item) => item.id === store.selected?.id)
    expect(room?.wallIds).toHaveLength(4)
  })
})
