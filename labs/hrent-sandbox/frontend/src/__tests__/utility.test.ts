import { describe, expect, it } from 'vitest'
import type { Door, Floorplan, Room, UtilityNetwork, Wall } from '@/types'
import {
  computeUtilityComponents,
  computeUtilityCoverage,
  orthoToolRoute,
  placeUtilityPoint,
  pointInWallBody,
  snapUtilityPoint,
  updateUtilityRouteStatus,
} from '@/engine/floorplan/utility'
import { migrateFloorplan, migrateFloorplanCache } from '@/engine/floorplan/migrate'
import { computeListingCompleteness } from '@/engine/floorplan/completeness'

function room(id: string, x: number, y: number, width = 600, height = 300): Room {
  return { id, name: id, x, y, width, height, color: '#E8D9BF', wallIds: [] }
}

function basePlan(utility: UtilityNetwork = { points: [], routes: [] }): Floorplan {
  return {
    schemaVersion: 5,
    id: 'utility-test',
    name: '管网测试',
    version: 1,
    canvas: { width: 2000, height: 1200, snap: 50 },
    rooms: [room('room-a', 0, 0), room('room-b', 700, 0)],
    walls: [],
    doors: [],
    windows: [],
    furniture: [],
    comments: [],
    utility,
    smart: { nodes: [], edges: [] },
    updatedAt: '2026-12-09T00:00:00.000Z',
  }
}

function wall(id: string, start: { x: number; y: number }, end: { x: number; y: number }, thickness = 20): Wall {
  return { id, start, end, thickness }
}

describe('orthoToolRoute', () => {
  it('returns only axis-aligned segments for a diagonal pair', () => {
    const path = orthoToolRoute({ x: 100, y: 100 }, { x: 550, y: 400 }, [], [])
    expect(path.length).toBe(3)
    expect(path[0]).toEqual({ x: 100, y: 100 })
    expect(path.at(-1)).toEqual({ x: 550, y: 400 })
    for (let index = 1; index < path.length; index += 1) {
      const dx = Math.abs(path[index].x - path[index - 1].x)
      const dy = Math.abs(path[index].y - path[index - 1].y)
      expect(dx === 0 || dy === 0).toBe(true)
    }
  })

  it('chooses the leg that avoids a door opening', () => {
    const doorWall = wall('wall-door', { x: 0, y: 100 }, { x: 600, y: 100 })
    const door: Door = {
      id: 'door-1',
      type: 'door',
      wallId: doorWall.id,
      offset: 300,
      width: 200,
      swing: 'left',
    }
    const path = orthoToolRoute({ x: 50, y: 120 }, { x: 550, y: 220 }, [doorWall], [door])
    expect(path[1]).toEqual({ x: 50, y: 220 })
    expect(path).toHaveLength(3)
  })

  it('chooses a 4-point Z template when both L legs hit door clearance', () => {
    const upperWall = wall('wall-upper', { x: 0, y: 100 }, { x: 600, y: 100 })
    const lowerWall = wall('wall-lower', { x: 0, y: 220 }, { x: 600, y: 220 })
    const doors: Door[] = [
      { id: 'door-upper', type: 'door', wallId: upperWall.id, offset: 300, width: 200, swing: 'left' },
      { id: 'door-lower', type: 'door', wallId: lowerWall.id, offset: 100, width: 200, swing: 'left' },
    ]
    const path = orthoToolRoute({ x: 100, y: 120 }, { x: 550, y: 220 }, [upperWall, lowerWall], doors)
    expect(path).toHaveLength(4)
    expect(path[0]).toEqual({ x: 100, y: 120 })
    expect(path.at(-1)).toEqual({ x: 550, y: 220 })
    expect(path[1]).toEqual({ x: 100, y: 145 })
    for (let index = 1; index < path.length; index += 1) {
      const dx = Math.abs(path[index].x - path[index - 1].x)
      const dy = Math.abs(path[index].y - path[index - 1].y)
      expect(dx === 0 || dy === 0).toBe(true)
    }
  })

  it('snaps points to the 50 cm utility grid', () => {
    expect(snapUtilityPoint({ x: 123, y: 78 })).toEqual({ x: 100, y: 100 })
  })
})

describe('utility placement', () => {
  it('rejects a point inside a wall body', () => {
    const plan = basePlan()
    const blockingWall = wall('wall-a', { x: 0, y: 100 }, { x: 600, y: 100 })
    plan.walls = [blockingWall]
    expect(pointInWallBody({ x: 100, y: 100 }, blockingWall)).toBe(true)
    const result = placeUtilityPoint(plan, {
      kind: 'water_in',
      point: { x: 100, y: 100 },
      id: 'p1',
    })
    expect(result.createdRouteId).toBeNull()
    expect(result.plan).toBe(plan)
    expect(result.reason).toContain('墙体')
  })

  it('connects the nearest same-kind point with an orthogonal route', () => {
    const first = placeUtilityPoint(basePlan(), {
      kind: 'water_in',
      point: { x: 100, y: 100 },
      id: 'p1',
    })
    expect(first.createdRouteId).toBeNull()
    const second = placeUtilityPoint(first.plan, {
      kind: 'water_in',
      point: { x: 450, y: 250 },
      id: 'p2',
      routeId: 'r1',
    })
    expect(second.createdRouteId).toBe('r1')
    expect(second.plan.utility.points).toHaveLength(2)
    expect(second.plan.utility.routes).toHaveLength(1)
    expect(second.plan.utility.routes[0].status).toBe('OK')
    expect(second.plan.utility.routes[0].path.at(-1)).toEqual({ x: 450, y: 250 })
  })

  it('does not connect different utility kinds', () => {
    const first = placeUtilityPoint(basePlan(), {
      kind: 'water_in',
      point: { x: 100, y: 100 },
      id: 'p1',
    })
    const second = placeUtilityPoint(first.plan, {
      kind: 'electric',
      point: { x: 450, y: 250 },
      id: 'p2',
    })
    expect(second.createdRouteId).toBeNull()
    expect(second.plan.utility.routes).toHaveLength(0)
  })
})

describe('utility connectivity and coverage', () => {
  const utility: UtilityNetwork = {
    points: [
      { id: 'e1', kind: 'electric', roomId: 'room-a', x: 100, y: 100, rotation: 0, label: '电' },
      { id: 'e2', kind: 'electric', roomId: 'room-b', x: 800, y: 100, rotation: 0, label: '电' },
      { id: 'g1', kind: 'gas', roomId: 'room-a', x: 200, y: 150, rotation: 0, label: '燃气' },
      { id: 'g2', kind: 'gas', roomId: 'room-b', x: 900, y: 150, rotation: 0, label: '燃气' },
    ],
    routes: [
      {
        id: 're',
        kind: 'electric',
        fromPointId: 'e1',
        toPointId: 'e2',
        path: [{ x: 100, y: 100 }, { x: 100, y: 20 }, { x: 800, y: 20 }, { x: 800, y: 100 }],
        status: 'OK',
      },
      {
        id: 'rg',
        kind: 'gas',
        fromPointId: 'g1',
        toPointId: 'g2',
        path: [{ x: 200, y: 150 }, { x: 200, y: 20 }, { x: 900, y: 20 }, { x: 900, y: 150 }],
        status: 'LEAK',
      },
    ],
  }

  it('builds one connected component per utility kind', () => {
    const electric = computeUtilityComponents(utility, ['electric'], ['electric'])
    expect(electric).toHaveLength(1)
    expect(electric[0].pointIds).toEqual(['e1', 'e2'])
    expect(electric[0].roomIds).toEqual(['room-a', 'room-b'])
    const all = computeUtilityComponents(utility, ['electric', 'gas'], ['electric', 'gas'])
    expect(all).toHaveLength(2)
  })

  it('counts rooms covered by usable routes and flags leaks', () => {
    const coverage = computeUtilityCoverage(basePlan(utility))
    const electric = coverage.find((item) => item.kind === 'electric')
    const gas = coverage.find((item) => item.kind === 'gas')
    const water = coverage.find((item) => item.kind === 'water')
    expect(electric?.ratio).toBe(1)
    expect(electric?.hasIssue).toBe(false)
    expect(gas?.ratio).toBe(1)
    expect(gas?.hasIssue).toBe(true)
    expect(water?.ratio).toBe(0)
    expect(water?.missingRoomId).toBe('room-a')
  })

  it('drops coverage when a route is marked broken', () => {
    const broken = updateUtilityRouteStatus(basePlan(utility), 're', 'BROKEN')
    const electric = computeUtilityCoverage(broken).find((item) => item.kind === 'electric')
    expect(electric?.ratio).toBe(0)
    expect(electric?.hasIssue).toBe(true)
  })

  it('feeds the listing completeness utilities item', () => {
    const report = computeListingCompleteness(basePlan(utility), null)
    const utilities = report.items.find((item) => item.key === 'utilities')
    expect(utilities?.label).toBe('管线覆盖')
    expect(utilities?.earned).toBeGreaterThan(0)
    expect(utilities?.detail).toContain('供电')
  })
})

describe('schema migration', () => {
  it('migrates v4 to v5 with an empty utility network', () => {
    const legacy = basePlan() as unknown as Record<string, unknown>
    legacy.schemaVersion = 4
    delete legacy.utility
    const migrated = migrateFloorplan(legacy)
    expect(migrated.schemaVersion).toBe(5)
    expect(migrated.utility).toEqual({ points: [], routes: [] })
    expect(migrated.rooms).toHaveLength(2)
  })

  it('also accepts the prototype legacy v1 payload', () => {
    const legacy = basePlan() as unknown as Record<string, unknown>
    legacy.schemaVersion = 1
    delete legacy.utility
    expect(migrateFloorplan(legacy).schemaVersion).toBe(5)
  })

  it('discards an unknown future cache instead of guessing', () => {
    const future = basePlan() as unknown as Record<string, unknown>
    future.schemaVersion = 8
    expect(migrateFloorplanCache(future)).toBeNull()
  })
})
