import { describe, expect, it } from 'vitest'
import type { Floorplan, Furniture, ListingProfile, Room } from '@/types'
import { inferRoomSemantics, uniqueSemanticName } from '@/engine/floorplan/semantics'
import { computeListingCompleteness, scoreTone } from '@/engine/floorplan/completeness'
import { candidatesToWorld, detectWallLines } from '@/engine/floorplan/wallDetection'

function room(id: string, x: number, y: number, width: number, height: number): Room {
  return { id, name: id, x, y, width, height, color: '#E8D9BF', wallIds: [], functionType: 'other' }
}

function item(type: Furniture['type'], x: number, y: number, roomId?: string): Furniture {
  return {
    id: `f-${type}-${x}-${y}`,
    type,
    name: type,
    x,
    y,
    width: 100,
    height: 80,
    rotation: 0,
    roomId,
  }
}

function plan(rooms: Room[], furniture: Furniture[] = [], windows = 0): Floorplan {
  return {
    schemaVersion: 5,
    id: 'semantics-test',
    name: '语义测试',
    version: 1,
    canvas: { width: 2000, height: 2000, snap: 10 },
    rooms,
    walls: [],
    doors: [],
    windows: Array.from({ length: windows }, (_, index) => ({
      id: `w-${index}`,
      type: 'window' as const,
      name: '窗',
      wallId: 'wall-1',
      offset: 100,
      width: 120,
      sillHeight: 90,
    })),
    furniture,
    comments: [],
    utility: { points: [], routes: [] },
    smart: { nodes: [], edges: [] },
    updatedAt: '2026-12-08T00:00:00.000Z',
  }
}

function profile(overrides: Partial<ListingProfile> = {}): ListingProfile {
  return {
    id: 'listing-semantics-test',
    layoutId: 'semantics-test',
    title: '梧桐里',
    address: '广州天河',
    monthlyRentCents: 660000,
    depositMonths: 2,
    utilityWaterRate: 350,
    utilityElectricRate: 80,
    utilityGasRate: 320,
    orientation: 'S',
    floor: '3/4',
    note: '',
    coverSnapshotId: 'snapshot-1',
    createdAt: '',
    updatedAt: '',
    ...overrides,
  }
}

describe('inferRoomSemantics', () => {
  it('detects a large bedroom from existing bed furniture', () => {
    const target = room('r1', 100, 100, 400, 380)
    const bed = item('bed', 200, 200, 'r1')
    const result = inferRoomSemantics(target, [], [bed])
    expect(result.functionType).toBe('bedroom')
    expect(result.name).toBe('主卧')
    expect(result.confidence).toBeGreaterThan(0.9)
    expect(result.reasons.length).toBeGreaterThan(0)
  })

  it('follows a nearby bathroom into a toilet for a small room', () => {
    const target = room('r1', 100, 100, 180, 180)
    const bath = { ...room('r2', 280, 100, 220, 220), functionType: 'bathroom' as const, name: '卫生间' }
    const result = inferRoomSemantics(target, [target, bath], [])
    expect(result.functionType).toBe('toilet')
    expect(result.name).toBe('卫生间')
    expect(result.reasons.join('')).toContain('卫生间')
  })

  it('detects kitchen from stove and living from a large empty room', () => {
    const kitchenRoom = room('r1', 100, 100, 300, 280)
    const stove = item('stove', 150, 150, 'r1')
    expect(inferRoomSemantics(kitchenRoom, [], [stove]).functionType).toBe('kitchen')
    const large = room('r2', 500, 500, 500, 420)
    expect(inferRoomSemantics(large, [], []).functionType).toBe('living')
  })

  it('adds a suffix when the inferred name already exists', () => {
    const rooms = [{ ...room('r1', 0, 0, 300, 300), name: '主卧' }]
    expect(uniqueSemanticName('主卧', rooms, 'r2')).toBe('主卧 2')
    expect(uniqueSemanticName('次卧', rooms, 'r2')).toBe('次卧')
  })
})

describe('computeListingCompleteness', () => {
  const rooms = [
    { ...room('r1', 100, 100, 400, 300), name: '客厅', functionType: 'living' as const },
    { ...room('r2', 500, 100, 240, 220), name: '厨房', functionType: 'kitchen' as const },
  ]
  const furniture = [
    item('sofa', 150, 150, 'r1'),
    item('table', 300, 200, 'r1'),
    item('lamp', 200, 150, 'r1'),
    item('stove', 550, 150, 'r2'),
    item('sink', 600, 150, 'r2'),
    item('fridge', 680, 150, 'r2'),
  ]

  it('weights sum to 100 and reacts to orientation/profile fields', () => {
    const layout = plan(rooms, furniture, 1)
    const emptyProfile = profile({
      title: '',
      address: '',
      monthlyRentCents: 0,
      depositMonths: 0,
      utilityWaterRate: 0,
      utilityElectricRate: 0,
      utilityGasRate: 0,
      orientation: null,
      floor: '',
      coverSnapshotId: '',
    })
    const withoutOrientation = computeListingCompleteness(layout, emptyProfile)
    const withOrientation = computeListingCompleteness(layout, { ...emptyProfile, orientation: 'S' })
    expect(withoutOrientation.items.reduce((sum, item) => sum + item.weight, 0)).toBe(100)
    expect(withOrientation.score).toBeGreaterThan(withoutOrientation.score)
    expect(withOrientation.items.find((item) => item.key === 'orientation')?.earned).toBe(15)
    expect(withOrientation.items.find((item) => item.key === 'labels')?.earned).toBe(20)
    expect(withOrientation.items.find((item) => item.key === 'furniture')?.earned).toBe(25)
  })

  it('returns zero for an empty plan and exposes locatable targets', () => {
    const empty = computeListingCompleteness(plan([]), null)
    expect(empty.score).toBe(0)
    expect(empty.items.find((item) => item.key === 'profile')?.target).toEqual({
      kind: 'listing',
      field: 'title',
    })
    expect(scoreTone(90)).toBe('good')
    expect(scoreTone(60)).toBe('warn')
    expect(scoreTone(30)).toBe('bad')
  })
})

describe('detectWallLines', () => {
  it('finds four wall candidates from a synthetic floorplan image', () => {
    const width = 160
    const height = 120
    const data = new Uint8ClampedArray(width * height * 4)
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 255
      data[i + 1] = 255
      data[i + 2] = 255
      data[i + 3] = 255
    }
    const paint = (x1: number, y1: number, x2: number, y2: number): void => {
      const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1))
      for (let i = 0; i <= steps; i += 1) {
        const x = Math.round(x1 + ((x2 - x1) * i) / Math.max(1, steps))
        const y = Math.round(y1 + ((y2 - y1) * i) / Math.max(1, steps))
        for (let dy = 0; dy < 3; dy += 1) {
          for (let dx = 0; dx < 3; dx += 1) {
            const p = ((y + dy) * width + (x + dx)) * 4
            data[p] = 28
            data[p + 1] = 32
            data[p + 2] = 30
          }
        }
      }
    }
    paint(10, 10, 150, 10)
    paint(150, 10, 150, 110)
    paint(150, 110, 10, 110)
    paint(10, 110, 10, 10)
    const lines = detectWallLines(width, height, data)
    expect(lines.filter((line) => line.axis === 'h').length).toBeGreaterThanOrEqual(2)
    expect(lines.filter((line) => line.axis === 'v').length).toBeGreaterThanOrEqual(2)
    const world = candidatesToWorld(lines, {
      x: 0,
      y: 0,
      width: 1600,
      height: 1200,
      imageWidth: width,
      imageHeight: height,
    })
    expect(world.length).toBeGreaterThanOrEqual(4)
    expect(world.every((candidate) => candidate.length >= 100)).toBe(true)
  })
})
