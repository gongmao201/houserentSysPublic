import { describe, expect, it } from 'vitest'
import type { Floorplan, Furniture, RoomFunction } from '@/types'
import { furnitureAABB, furnitureSpec } from '@/engine/floorplan/furniture'
import { autoFurnishRoom, autoFurnishPlan } from '@/engine/floorplan/autofurnish'
import {
  evaluateFurniturePlacement,
  frontVector,
  orientationLabel,
  rotationFacing,
  wallFaceGap,
} from '@/engine/floorplan/placement'

function makePlan(options: {
  width: number
  height: number
  fn: RoomFunction
  furniture?: Furniture[]
  x?: number
  y?: number
}): Floorplan {
  const x = options.x ?? 100
  const y = options.y ?? 100
  const { width, height, fn } = options
  const id = `room-${fn}`
  return {
    schemaVersion: 5,
    id: 'placement-test',
    name: '朝向测试',
    version: 1,
    canvas: { width: 2000, height: 2000, snap: 10 },
    rooms: [
      {
        id,
        name: '测试房',
        x,
        y,
        width,
        height,
        color: '#E8D9BF',
        functionType: fn,
        wallIds: ['w-top', 'w-right', 'w-bottom', 'w-left'],
      },
    ],
    walls: [
      { id: 'w-top', start: { x, y }, end: { x: x + width, y }, thickness: 16, roomId: id },
      { id: 'w-right', start: { x: x + width, y }, end: { x: x + width, y: y + height }, thickness: 16, roomId: id },
      { id: 'w-bottom', start: { x, y: y + height }, end: { x: x + width, y: y + height }, thickness: 16, roomId: id },
      { id: 'w-left', start: { x, y }, end: { x, y: y + height }, thickness: 16, roomId: id },
    ],
    doors: [],
    windows: [],
    furniture: options.furniture ?? [],
    comments: [],
    utility: { points: [], routes: [] },
    smart: { nodes: [], edges: [] },
    updatedAt: '2026-12-07T00:00:00.000Z',
  }
}

function item(type: Furniture['type'], x: number, y: number, rotation: number): Furniture {
  const spec = furnitureSpec(type)
  return {
    id: `f-${type}`,
    type,
    name: spec.label,
    x,
    y,
    width: spec.width,
    height: spec.depth,
    rotation,
    color: spec.color,
    roomId: null,
    wallId: null,
  }
}

describe('家具朝向', () => {
  it('maps rotation to compass bearings and facing angles', () => {
    const front = frontVector(0)
    expect(front.x).toBeCloseTo(0, 6)
    expect(front.y).toBeCloseTo(1, 6)
    expect(orientationLabel(0)).toBe('朝南')
    expect(orientationLabel(90)).toBe('朝西')
    expect(orientationLabel(180)).toBe('朝北')
    expect(orientationLabel(270)).toBe('朝东')
    expect(rotationFacing({ x: 0, y: 0 }, { x: 100, y: 0 })).toBe(270)
    expect(rotationFacing({ x: 0, y: 0 }, { x: 0, y: 100 })).toBe(0)
  })

  it('flags a bed floating in the middle of the room', () => {
    const plan = makePlan({ width: 600, height: 500, fn: 'bedroom' })
    const advice = evaluateFurniturePlacement(plan, {
      type: 'bed',
      point: { x: 400, y: 350 },
      rotation: 0,
    })
    expect(advice.tone).toBe('bad')
    expect(advice.pill).toContain('床头')
    expect(advice.suggestedRotation !== undefined || advice.detail.includes('墙边')).toBe(true)
  })

  it('accepts a bed with its headboard against the wall', () => {
    const plan = makePlan({ width: 400, height: 320, fn: 'bedroom' })
    const spec = furnitureSpec('bed')
    const advice = evaluateFurniturePlacement(plan, {
      type: 'bed',
      point: { x: 300, y: 100 + 8 + spec.depth / 2 },
      rotation: 0,
    })
    expect(advice.tone).toBe('good')
    expect(advice.pill).toContain('床头靠墙')
  })

  it('checks whether the TV actually faces the sofa', () => {
    const sofa = item('sofa', 350, 100 + 420 - 8 - furnitureSpec('sofa').depth / 2, 180)
    const plan = makePlan({ width: 500, height: 420, fn: 'living', furniture: [sofa] })
    const good = evaluateFurniturePlacement(plan, {
      type: 'tv',
      point: { x: 350, y: 100 + 8 + furnitureSpec('tv').depth / 2 },
      rotation: 0,
    })
    expect(good.tone).toBe('good')
    expect(good.pill).toContain('正对')

    const wrong = evaluateFurniturePlacement(plan, {
      type: 'tv',
      point: { x: 350, y: 100 + 8 + furnitureSpec('tv').depth / 2 },
      rotation: 180,
    })
    expect(wrong.tone).toBe('warn')
    expect(wrong.suggestedRotation).toBe(0)
  })

  it('warns when a sofa is dropped in a kitchen-sized room without walls nearby', () => {
    const plan = makePlan({ width: 520, height: 520, fn: 'kitchen' })
    const advice = evaluateFurniturePlacement(plan, {
      type: 'sofa',
      point: { x: 360, y: 360 },
      rotation: 0,
    })
    expect(advice.tone).not.toBe('good')
    expect(advice.detail.length).toBeGreaterThan(6)
  })
})

describe('一键布置', () => {
  const cases: Array<{ fn: RoomFunction; width: number; height: number; min: number }> = [
    { fn: 'bedroom', width: 380, height: 460, min: 2 },
    { fn: 'living', width: 520, height: 440, min: 3 },
    { fn: 'kitchen', width: 360, height: 300, min: 2 },
    { fn: 'toilet', width: 300, height: 300, min: 2 },
    { fn: 'study', width: 340, height: 340, min: 2 },
    { fn: 'other', width: 380, height: 420, min: 3 },
  ]

  for (const entry of cases) {
    it(`furnishes a ${entry.fn} with wall-aligned pieces`, () => {
      const plan = makePlan({ width: entry.width, height: entry.height, fn: entry.fn })
      const room = plan.rooms[0]
      const placements = autoFurnishRoom(plan, room)
      expect(placements.length).toBeGreaterThanOrEqual(entry.min)

      const built: Furniture[] = placements.map((placement, index) => ({
        ...item(placement.type, placement.x, placement.y, placement.rotation),
        id: `auto-${index}`,
        roomId: room.id,
      }))
      for (const [index, piece] of built.entries()) {
        const rect = furnitureAABB(piece)
        expect(rect.x).toBeGreaterThanOrEqual(room.x - 1.5)
        expect(rect.y).toBeGreaterThanOrEqual(room.y - 1.5)
        expect(rect.x + rect.width).toBeLessThanOrEqual(room.x + room.width + 1.5)
        expect(rect.y + rect.height).toBeLessThanOrEqual(room.y + room.height + 1.5)

        const back = frontVector(piece.rotation)
        const backPoint = {
          x: piece.x - back.x * (piece.height / 2),
          y: piece.y - back.y * (piece.height / 2),
        }
        if (!['chair', 'lamp', 'table'].includes(piece.type)) {
          expect(wallFaceGap(plan.walls, backPoint)).toBeLessThanOrEqual(42)
        }

        for (const other of built.slice(index + 1)) {
          const otherRect = furnitureAABB(other)
          const overlapWidth = Math.max(
            0,
            Math.min(rect.x + rect.width, otherRect.x + otherRect.width) - Math.max(rect.x, otherRect.x),
          )
          const overlapHeight = Math.max(
            0,
            Math.min(rect.y + rect.height, otherRect.y + otherRect.height) - Math.max(rect.y, otherRect.y),
          )
          expect(overlapWidth * overlapHeight).toBeLessThan(400)
        }
      }
    })
  }

  it('places a TV opposite the sofa in a living room', () => {
    const plan = makePlan({ width: 520, height: 440, fn: 'living' })
    const placements = autoFurnishPlan(plan)
    const sofa = placements.find((placement) => placement.type === 'sofa')
    const tv = placements.find((placement) => placement.type === 'tv')
    expect(sofa).toBeDefined()
    expect(tv).toBeDefined()
    if (!sofa || !tv) return
    const facing = frontVector(tv.rotation)
    const toward = { x: sofa.x - tv.x, y: sofa.y - tv.y }
    const length = Math.hypot(toward.x, toward.y)
    expect((facing.x * toward.x + facing.y * toward.y) / length).toBeGreaterThan(0.5)
  })

  it('gives an other room a bed + wardrobe + lamp fallback', () => {
    const plan = makePlan({ width: 380, height: 450, fn: 'other' })
    const placements = autoFurnishRoom(plan, plan.rooms[0])
    expect(placements.map((placement) => placement.type)).toEqual(
      expect.arrayContaining(['bed', 'wardrobe', 'lamp']),
    )
    expect(placements.length).toBeGreaterThanOrEqual(3)
  })

  it('skips rooms that already contain furniture', () => {
    const bed = item('bed', 300, 150, 0)
    const plan = makePlan({ width: 380, height: 460, fn: 'bedroom', furniture: [bed] })
    plan.furniture[0].roomId = plan.rooms[0].id
    expect(autoFurnishPlan(plan)).toHaveLength(0)
  })
})
