import { describe, expect, it } from 'vitest'
import type { Floorplan, RoomBlueprint } from '@/types'
import {
  addFurniture,
  addRoom,
  attachOpening,
  duplicateRoom,
  rotateSelection,
  selectionHasRoomCollision,
  stampBlueprint,
  translateSelection,
} from '@/engine/floorplan/operations'

function emptyPlan(): Floorplan {
  return {
    schemaVersion: 5,
    id: 'selection-test',
    name: '框选测试',
    version: 1,
    canvas: { width: 2000, height: 1600, snap: 50 },
    rooms: [],
    walls: [],
    doors: [],
    windows: [],
    furniture: [],
    comments: [],
    utility: { points: [], routes: [] },
    smart: { nodes: [], edges: [] },
    updatedAt: '2026-12-06T00:00:00.000Z',
  }
}

describe('selection transforms', () => {
  it('moves a room with its walls, door and furniture as one group', () => {
    let plan = emptyPlan()
    const created = addRoom(plan, { x: 200, y: 200 }, { x: 700, y: 550 }, { name: '客厅' })
    plan = created.plan
    const wall = plan.walls.find((item) => item.id === created.room.wallIds[0])!
    plan = attachOpening(plan, wall.id, 150, 'door').plan
    plan = addFurniture(plan, 'sofa', { x: 450, y: 350 }, { roomId: created.room.id, name: '沙发' }).plan
    const furniture = plan.furniture[0]
    const doorBefore = plan.doors[0]

    const moved = translateSelection(plan, [{ kind: 'room', id: created.room.id }], 100, 50).plan
    const room = moved.rooms.find((item) => item.id === created.room.id)!
    expect(room.x).toBe(300)
    expect(room.y).toBe(250)
    expect(moved.walls.every((item) => room.wallIds.includes(item.id) ? item.start.x >= 300 : true)).toBe(true)
    expect(moved.furniture.find((item) => item.id === furniture.id)!.x).toBe(550)
    expect(moved.doors[0].offset).toBe(doorBefore.offset)
  })

  it('rotates a room 90° and keeps furniture inside the swapped footprint', () => {
    let plan = emptyPlan()
    const created = addRoom(plan, { x: 200, y: 200 }, { x: 700, y: 550 }, { name: '卧室' })
    plan = created.plan
    plan = addFurniture(plan, 'bed', { x: 450, y: 380 }, { roomId: created.room.id, rotation: 0 }).plan

    const rotated = rotateSelection(plan, [{ kind: 'room', id: created.room.id }], 1)
    const room = rotated.rooms.find((item) => item.id === created.room.id)!
    expect(room.width).toBe(350)
    expect(room.height).toBe(500)
    expect(rotated.furniture[0].rotation).toBe(90)
  })

  it('flags overlapping room selections but allows a clean move', () => {
    let plan = emptyPlan()
    const first = addRoom(plan, { x: 100, y: 100 }, { x: 500, y: 400 }, { name: 'A' })
    plan = addRoom(first.plan, { x: 800, y: 100 }, { x: 1200, y: 400 }, { name: 'B' }).plan
    const refs = [{ kind: 'room' as const, id: first.room.id }]
    expect(selectionHasRoomCollision(translateSelection(plan, refs, 500, 0).plan, refs)).toBe(true)
    expect(selectionHasRoomCollision(translateSelection(plan, refs, 0, 0).plan, refs)).toBe(false)
  })

  it('auto-opens a duplicated doorless room toward the nearest room', () => {
    let plan = emptyPlan()
    const first = addRoom(plan, { x: 100, y: 100 }, { x: 500, y: 400 }, { name: 'A' })
    plan = addRoom(first.plan, { x: 700, y: 100 }, { x: 1100, y: 400 }, { name: 'B' }).plan
    const result = duplicateRoom(plan, first.room.id, { x: 100, y: 600 })
    expect(result.openingCount).toBeGreaterThanOrEqual(1)
    expect(result.plan.doors.length).toBeGreaterThanOrEqual(1)
  })

  it('stamps a saved blueprint with fresh ids and furniture offsets', () => {
    let plan = emptyPlan()
    const created = addRoom(plan, { x: 200, y: 200 }, { x: 600, y: 500 }, { name: '书房' })
    plan = created.plan
    plan = addFurniture(plan, 'desk', { x: 400, y: 350 }, { roomId: created.room.id }).plan
    const room = plan.rooms[0]
    const blueprint: RoomBlueprint = {
      id: 'bp-1',
      name: room.name,
      width: room.width,
      height: room.height,
      room,
      walls: plan.walls.filter((wall) => room.wallIds.includes(wall.id)),
      doors: [],
      windows: [],
      furniture: plan.furniture.filter((item) => item.roomId === room.id),
      createdAt: 1,
    }
    const stamped = stampBlueprint(plan, blueprint, { x: 900, y: 600 })
    expect(stamped.room.id).not.toBe(room.id)
    expect(stamped.furnitureCount).toBe(1)
    expect(stamped.openingCount).toBe(1)
    expect(stamped.plan.doors).toHaveLength(1)
    expect(stamped.plan.furniture.find((item) => item.id === stamped.plan.furniture[1].id)!.roomId).toBe(stamped.room.id)
  })
})
