import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import starterJson from '@/data/floorplan.starter.json'
import { useViewerStore, VIEWER_SCHEMA_VERSION } from '@/stores/viewer'
import type { Floorplan, WalkPose } from '@/types'

const PREFIX = 'landlord-sandbox:viewer:'

function cloneStarter(id = 'layout-test', version = 1): Floorplan {
  const plan = JSON.parse(JSON.stringify(starterJson)) as Floorplan
  plan.id = id
  plan.version = version
  return plan
}

function emptyInteractions() {
  return { doors: {}, windows: {}, tvs: {}, lights: {}, stoves: {}, faucets: {} }
}

function installStorage(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed))
  const localStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
    clear: () => data.clear(),
  }
  vi.stubGlobal('localStorage', localStorage)
  return { data, localStorage }
}

describe('viewer persistence gate', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.unstubAllGlobals()
  })

  it('restores state only when schema and layout version both match', () => {
    const plan = cloneStarter('layout-valid', 7)
    const key = `${PREFIX}${plan.id}`
    installStorage({
      [key]: JSON.stringify({
        schemaVersion: VIEWER_SCHEMA_VERSION,
        layoutVersion: 7,
        floorLevel: 'top',
        roofVisible: true,
        wallMode: 'down',
        cameraPreset: 'walkthrough',
        interactionState: emptyInteractions(),
        walkPose: { x: 1, y: 1.62, z: 2, yaw: 0.4, pitch: 0.1 },
      }),
    })

    const store = useViewerStore()
    store.syncWithPlan(plan)

    expect(store.layoutVersion).toBe(7)
    expect(store.floorLevel).toBe('top')
    expect(store.roofVisible).toBe(true)
    expect(store.wallMode).toBe('down')
    expect(store.cameraPreset).toBe('walkthrough')
    expect(store.walkPose).toEqual({ x: 1, y: 1.62, z: 2, yaw: 0.4, pitch: 0.1 })
  })

  it('drops a cache written by an older storage schema', () => {
    const plan = cloneStarter('layout-old-schema', 1)
    const key = `${PREFIX}${plan.id}`
    const storage = installStorage({
      [key]: JSON.stringify({
        schemaVersion: 1,
        layoutVersion: 1,
        floorLevel: 'top',
        roofVisible: true,
        cameraPreset: 'bedroom',
        interactionState: emptyInteractions(),
      }),
    })

    const store = useViewerStore()
    store.syncWithPlan(plan)

    expect(store.floorLevel).toBe('middle')
    expect(store.roofVisible).toBe(false)
    expect(store.cameraPreset).toBe('birdseye')
    expect(storage.data.has(key)).toBe(false)
  })

  it('drops a cache from another layout version and survives corrupt JSON', () => {
    const plan = cloneStarter('layout-stale', 9)
    const key = `${PREFIX}${plan.id}`
    const storage = installStorage({
      [key]: JSON.stringify({
        schemaVersion: VIEWER_SCHEMA_VERSION,
        layoutVersion: 8,
        floorLevel: 'ground',
        roofVisible: true,
        cameraPreset: 'entry',
        interactionState: emptyInteractions(),
      }),
    })

    const store = useViewerStore()
    store.syncWithPlan(plan)
    expect(store.floorLevel).toBe('middle')
    expect(storage.data.has(key)).toBe(false)

    storage.data.set(key, '{not-json')
    store.syncWithPlan({ ...plan, id: 'layout-corrupt' })
    expect(storage.data.has(`${PREFIX}layout-corrupt`)).toBe(false)
  })

  it('filters interaction ids that no longer exist after a layout version bump', () => {
    const plan = cloneStarter('layout-live', 1)
    installStorage()
    const store = useViewerStore()
    store.syncWithPlan(plan)
    store.interactionState.doors['ghost-door'] = 90
    store.interactionState.lights['light-ghost-room'] = false

    store.syncWithPlan({ ...plan, version: 2 })

    expect(store.interactionState.doors['ghost-door']).toBeUndefined()
    expect(store.interactionState.lights['light-ghost-room']).toBeUndefined()
    expect(Object.keys(store.interactionState.doors)).toHaveLength(plan.doors.length)
  })

  it('writes the current schema and version and rejects malformed walk poses', async () => {
    const plan = cloneStarter('layout-write', 4)
    const storage = installStorage()
    const store = useViewerStore()
    store.syncWithPlan(plan)
    store.setWalkPose({ x: 1, y: 1.62, z: 2, yaw: 0, pitch: 0 })
    await nextTick()

    const saved = JSON.parse(storage.data.get(`${PREFIX}${plan.id}`) ?? '{}')
    expect(saved.schemaVersion).toBe(VIEWER_SCHEMA_VERSION)
    expect(saved.layoutVersion).toBe(4)
    expect(saved.walkPose).toMatchObject({ x: 1, z: 2 })

    store.setWalkPose({ x: Number.NaN, y: 1.62, z: 2, yaw: 0, pitch: 0 } as WalkPose)
    expect(store.walkPose).toMatchObject({ x: 1, z: 2 })
  })
})
