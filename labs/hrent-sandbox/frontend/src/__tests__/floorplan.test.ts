import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import starterJson from '@/data/floorplan.starter.json'
import type { Floorplan } from '@/types'
import {
  canAttachOpening,
  clampOpeningOffset,
  pointAtWallOffset,
  projectPointToSegment,
  snapPoint,
  wallLength,
} from '@/engine/floorplan/geometry'
import { addRoom, addFurniture, attachOpening, cloneFloorplan, closeWallLoops, deleteObject, duplicateRoom, inferRoomFunctionForRect, nextFunctionRoomName, snapRoomRect, updateFurniture } from '@/engine/floorplan/operations'
import { furnitureAABB, aabbIntersectionRatio } from '@/engine/floorplan/furniture'
import { validateFloorplan } from '@/engine/floorplan/validation'
import { hitTestFloorplan } from '@/engine/floorplan/hitTest'
import { validateSpatialRules, ruleIssuesForObject } from '@/engine/floorplan/spatialRules'
import { SnapshotHistory } from '@/engine/floorplan/history'
import { mergeFloorplans } from '@/engine/floorplan/merge'
import { findPresetSpot, stampPreset } from '@/engine/floorplan/presets'
import { findLayoutPreset, LAYOUT_PRESETS, presetNetArea } from '@/data/layoutPresets'

const STARTER = starterJson as unknown as Floorplan

function testPlan(): Floorplan {
  return {
    schemaVersion: 5,
    id: 'test-plan',
    name: '测试户型',
    version: 1,
    canvas: { width: 2000, height: 2000, snap: 50 },
    rooms: [
      {
        id: 'room-1',
        name: '测试房间',
        x: 0,
        y: 0,
        width: 500,
        height: 400,
        color: '#E8D9BF',
        wallIds: ['wall-1'],
      },
    ],
    walls: [
      { id: 'wall-1', start: { x: 0, y: 0 }, end: { x: 500, y: 0 }, thickness: 16, roomId: 'room-1' },
    ],
    doors: [
      { id: 'door-1', type: 'door', wallId: 'wall-1', offset: 100, width: 90, swing: 'left' },
    ],
    windows: [],
    furniture: [],
    comments: [],
    utility: { points: [], routes: [] },
    smart: { nodes: [], edges: [] },
    updatedAt: '2026-12-06T00:00:00.000Z',
  }
}

describe('floorplan geometry', () => {
  it('snaps points to the 50 cm grid', () => {
    expect(snapPoint({ x: 372, y: 388 }, 50)).toEqual({ x: 350, y: 400 })
    expect(snapPoint({ x: 24, y: 26 }, 50)).toEqual({ x: 0, y: 50 })
  })

  it('projects points onto a wall segment and clamps to endpoints', () => {
    const projection = projectPointToSegment({ x: 50, y: 30 }, { x: 0, y: 0 }, { x: 100, y: 0 })
    expect(projection.point).toEqual({ x: 50, y: 0 })
    expect(projection.offset).toBe(50)
    expect(projection.distance).toBe(30)
    expect(projection.t).toBe(0.5)

    const beyond = projectPointToSegment({ x: 180, y: 0 }, { x: 0, y: 0 }, { x: 100, y: 0 })
    expect(beyond.point).toEqual({ x: 100, y: 0 })
    expect(beyond.t).toBe(1)
  })

  it('clamps opening offsets so the full width stays inside the wall', () => {
    expect(clampOpeningOffset(-20, 500, 90)).toBe(45)
    expect(clampOpeningOffset(490, 500, 90)).toBe(455)
    expect(clampOpeningOffset(240, 500, 120)).toBe(240)
    expect(clampOpeningOffset(20, 80, 120)).toBe(40)
  })

  it('detects walls too short for an opening', () => {
    const wall = { id: 'w', start: { x: 0, y: 0 }, end: { x: 100, y: 0 }, thickness: 16 }
    expect(canAttachOpening(wall, 120)).toBe(false)
    expect(canAttachOpening({ ...wall, end: { x: 160, y: 0 } }, 120)).toBe(true)
  })

  it('places points along a wall using its unit vector', () => {
    const wall = { id: 'w', start: { x: 100, y: 100 }, end: { x: 400, y: 400 }, thickness: 16 }
    expect(wallLength(wall)).toBeCloseTo(424.264, 3)
    expect(pointAtWallOffset(wall, 0)).toEqual({ x: 100, y: 100 })
    const mid = pointAtWallOffset(wall, wallLength(wall) / 2)
    expect(mid.x).toBeCloseTo(250, 6)
    expect(mid.y).toBeCloseTo(250, 6)
  })
})

describe('floorplan operations', () => {
  it('creates a room with four linked walls', () => {
    const result = addRoom(STARTER, { x: 120, y: 120 }, { x: 420, y: 320 })
    expect(result.room.width).toBe(300)
    expect(result.room.height).toBe(200)
    expect(result.room.wallIds).toHaveLength(4)
    expect(result.plan.walls).toHaveLength(STARTER.walls.length + 4)
    const linked = result.plan.walls.filter((wall) => wall.roomId === result.room.id)
    expect(linked).toHaveLength(4)
  })

  it('duplicates a room as a blueprint with walls, openings and furniture', () => {
    const room = addRoom(STARTER, { x: 1200, y: 1200 }, { x: 1520, y: 1500 }, { name: '样板间' })
    const withDoor = attachOpening(room.plan, room.room.wallIds[2], 100, 'door').plan
    const withWindow = attachOpening(withDoor, room.room.wallIds[0], 120, 'window').plan
    const withTable = addFurniture(withWindow, 'table', { x: 1360, y: 1350 }, {
      roomId: room.room.id,
      width: 120,
      height: 70,
    }).plan

    const result = duplicateRoom(withTable, room.room.id, { x: 1200, y: 400 })

    expect(result.room.id).not.toBe(room.room.id)
    expect(result.room.name).toContain('副本')
    expect(result.room.wallIds).toHaveLength(4)
    expect(result.plan.walls.filter((wall) => wall.roomId === result.room.id)).toHaveLength(4)
    expect(result.openingCount).toBe(2)
    expect(result.furnitureCount).toBe(1)
    const copiedFurniture = result.plan.furniture.find((item) => item.roomId === result.room.id)
    expect(copiedFurniture).toBeTruthy()
    expect(copiedFurniture?.x).toBe(1360)
    expect(copiedFurniture?.y).toBe(550)
    expect(result.plan.doors.filter((door) => result.room.wallIds.includes(door.wallId))).toHaveLength(1)
    expect(result.plan.windows.filter((window) => result.room.wallIds.includes(window.wallId))).toHaveLength(1)
  })

  it('rejects rooms below the minimum size or outside the canvas', () => {
    expect(() => addRoom(STARTER, { x: 0, y: 0 }, { x: 80, y: 300 })).toThrow(/至少需要 100 cm/)
    expect(() => addRoom(STARTER, { x: 1900, y: 1900 }, { x: 2200, y: 2200 })).toThrow(/超出了/)
  })

  it('clamps door offsets when attaching to a wall', () => {
    const plan = testPlan()
    plan.doors = []
    const result = attachOpening(plan, 'wall-1', 5, 'door')
    expect(result.opening.offset).toBe(45)
    expect(result.opening.width).toBe(90)
  })

  it('cascades door and window deletion when their wall is deleted', () => {
    const roomResult = addRoom(STARTER, { x: 100, y: 100 }, { x: 600, y: 600 }, { name: '级联房间' })
    const wallId = roomResult.room.wallIds[0]
    const withDoor = attachOpening(roomResult.plan, wallId, 100, 'door').plan
    const withWindow = attachOpening(withDoor, wallId, 350, 'window').plan
    const wall = withWindow.walls.find((candidate) => candidate.id === wallId)!

    expect(withWindow.doors.some((door) => door.wallId === wallId)).toBe(true)
    expect(withWindow.windows.some((window) => window.wallId === wallId)).toBe(true)

    const deleted = deleteObject(withWindow, 'wall', wallId)
    expect(deleted.walls.some((candidate) => candidate.id === wallId)).toBe(false)
    expect(deleted.doors.some((door) => door.wallId === wallId)).toBe(false)
    expect(deleted.windows.some((window) => window.wallId === wallId)).toBe(false)
    expect(deleted.rooms.find((room) => room.id === roomResult.room.id)?.wallIds).not.toContain(wallId)
    expect(wallLength(wall)).toBeGreaterThan(400)
  })

  it('cascades all linked walls and openings when a room is deleted', () => {
    const result = addRoom(STARTER, { x: 100, y: 100 }, { x: 600, y: 600 }, { name: '待拆房间' })
    const wallId = result.room.wallIds[1]
    const withDoor = attachOpening(result.plan, wallId, 100, 'door').plan
    const deleted = deleteObject(withDoor, 'room', result.room.id)
    expect(deleted.rooms.some((room) => room.id === result.room.id)).toBe(false)
    expect(deleted.walls.some((wall) => result.room.wallIds.includes(wall.id))).toBe(false)
    expect(deleted.doors.some((door) => door.wallId === wallId)).toBe(false)
  })

  it('reclamps the center after resizing a furniture item', () => {
    const plan = testPlan()
    plan.canvas = { width: 500, height: 500, snap: 50 }
    const added = addFurniture(plan, 'table', { x: 480, y: 250 }, { width: 120, height: 70 })
    expect(furnitureAABB(added.furniture).x + furnitureAABB(added.furniture).width).toBeLessThanOrEqual(500)

    const resized = updateFurniture(added.plan, added.furniture.id, { width: 300 })
    const item = resized.furniture.find((candidate) => candidate.id === added.furniture.id)!
    const box = furnitureAABB(item)
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(500)
    expect(box.y + box.height).toBeLessThanOrEqual(500)
  })

  it('rejects furniture that leaves the canvas after rotation or has dangling refs', () => {
    const plan = testPlan()
    plan.canvas = { width: 500, height: 500, snap: 50 }
    plan.furniture.push({
      id: 'furn-edge',
      type: 'table',
      name: '越界桌',
      x: 490,
      y: 250,
      width: 100,
      height: 70,
      rotation: 0,
      roomId: 'room-1',
    })
    plan.furniture.push({
      id: 'furn-dangling',
      type: 'chair',
      name: '悬空椅',
      x: 250,
      y: 250,
      width: 46,
      height: 48,
      rotation: 0,
      roomId: 'room-missing',
      wallId: 'wall-missing',
    })
    const issues = validateFloorplan(plan)
    expect(issues.some((issue) => issue.code === 'FURNITURE_OUT_OF_BOUNDS')).toBe(true)
    expect(issues.some((issue) => issue.code === 'FURNITURE_ROOM_MISSING')).toBe(true)
    expect(issues.some((issue) => issue.code === 'FURNITURE_WALL_MISSING')).toBe(true)
  })
})

describe('spatial rules', () => {
  it('flags a stove outside a kitchen as an error and bath fixtures as warnings', () => {
    const plan = testPlan()
    plan.rooms[0].functionType = 'bedroom'
    plan.furniture.push(
      { id: 'stove-1', type: 'stove', name: '灶台', x: 250, y: 200, width: 60, height: 60, rotation: 0, roomId: 'room-1' },
      { id: 'sink-1', type: 'sink', name: '洗手台', x: 380, y: 200, width: 80, height: 50, rotation: 0, roomId: 'room-1' },
    )
    const report = validateSpatialRules(plan)
    const stoveIssues = ruleIssuesForObject(report, 'stove-1')
    const sinkIssues = ruleIssuesForObject(report, 'sink-1')
    expect(stoveIssues.some((entry) => entry.code === 'STOVE_OUTSIDE_KITCHEN' && entry.severity === 'error')).toBe(true)
    expect(sinkIssues.some((entry) => entry.code === 'BATH_FIXTURE_ROOM_MISMATCH' && entry.severity === 'warning')).toBe(true)
    expect(report.errorCount).toBeGreaterThanOrEqual(1)
  })

  it('keeps the starter seed free of hard spatial errors', () => {
    const report = validateSpatialRules(STARTER)
    expect(STARTER.furniture.length).toBeGreaterThanOrEqual(40)
    expect(STARTER.rooms.find((room) => room.id === 'room-kitchen')?.functionType).toBe('kitchen')
    expect(STARTER.rooms.find((room) => room.id === 'room-bathroom')?.functionType).toBe('bathroom')
    expect(STARTER.furniture.find((item) => item.type === 'stove')?.roomId).toBe('room-kitchen')
    expect(report.issues.filter((issue) => issue.severity === 'error')).toEqual([])
  })

  it('flags furniture outside the canvas and severe overlap', () => {
    const plan = testPlan()
    plan.rooms[0].functionType = 'bedroom'
    plan.furniture.push(
      { id: 'bed-1', type: 'bed', name: '床', x: 250, y: 200, width: 150, height: 200, rotation: 0, roomId: 'room-1' },
      { id: 'bed-2', type: 'bed', name: '床 2', x: 250, y: 200, width: 150, height: 200, rotation: 0, roomId: 'room-1' },
      { id: 'stove-1', type: 'stove', name: '灶台', x: 1990, y: 200, width: 60, height: 60, rotation: 0, roomId: 'room-1' },
    )
    const report = validateSpatialRules(plan)
    expect(ruleIssuesForObject(report, 'bed-1').some((entry) => entry.code === 'FURNITURE_SEVERE_OVERLAP')).toBe(true)
    expect(ruleIssuesForObject(report, 'stove-1').some((entry) => entry.code === 'FURNITURE_OUT_OF_CANVAS')).toBe(true)
  })
})

describe('hit test priority', () => {
  it('prioritizes comments over doors, walls and rooms', () => {
    const plan = testPlan()
    plan.comments.push({
      id: 'comment-1',
      position: { x: 0, y: 0 },
      text: '覆盖在门上的留言',
      color: '#F3DE9C',
    })
    expect(hitTestFloorplan(plan, { x: 100, y: 0 })).toMatchObject({ kind: 'comment', id: 'comment-1' })
  })

  it('prioritizes doors over walls, and walls over rooms', () => {
    const plan = testPlan()
    expect(hitTestFloorplan(plan, { x: 100, y: 0 })).toMatchObject({ kind: 'door', id: 'door-1' })
    expect(hitTestFloorplan(plan, { x: 300, y: 5 })).toMatchObject({ kind: 'wall', id: 'wall-1' })
    expect(hitTestFloorplan(plan, { x: 250, y: 250 })).toMatchObject({ kind: 'room', id: 'room-1' })
  })

  it('returns null on empty canvas', () => {
    expect(hitTestFloorplan(testPlan(), { x: 900, y: 900 })).toBeNull()
  })
})

describe('undo / redo history', () => {
  it('undoes and redoes snapshots and clears redo after a new action', () => {
    const history = new SnapshotHistory<number>(10)
    history.push(0, '创建')
    history.push(1, '修改')
    expect(history.undoLabel).toBe('修改')

    const undo = history.undo(2)
    expect(undo).toMatchObject({ state: 1, label: '修改' })
    expect(history.canRedo).toBe(true)

    const redo = history.redo(1)
    expect(redo).toMatchObject({ state: 2, label: '修改' })

    history.undo(2)
    history.push(1, '新分支')
    expect(history.canRedo).toBe(false)
  })

  it('respects the history size limit', () => {
    const history = new SnapshotHistory<number>(2)
    history.push(0, 'a')
    history.push(1, 'b')
    history.push(2, 'c')
    expect(history.size).toBe(2)
  })

  it('clones reactive floorplan snapshots without DataCloneError', () => {
    const source = reactive(testPlan())
    const cloned = cloneFloorplan(source)
    expect(cloned).toEqual(source)
    expect(cloned).not.toBe(source)

    cloned.rooms[0].name = '快照改名'
    expect(source.rooms[0].name).toBe('测试房间')
  })
})

describe('409 merge strategy', () => {
  it('merges by stable id, prefers local edits and absorbs server additions', () => {
    const server = structuredClone(STARTER)
    server.rooms[0] = { ...server.rooms[0], name: '服务端改名' }
    server.rooms.push({
      id: 'room-server-only',
      name: '服务端新增',
      x: 1600,
      y: 1600,
      width: 200,
      height: 200,
      color: '#DDE1D5',
      wallIds: [],
    })

    const local = structuredClone(STARTER)
    local.rooms[0] = { ...local.rooms[0], name: '本地改名' }
    local.comments.push({
      id: 'comment-local-only',
      position: { x: 300, y: 300 },
      text: '本地新增',
      color: '#F3DE9C',
    })

    const result = mergeFloorplans(server, local, 'local')
    expect(result.plan.rooms.find((room) => room.id === server.rooms[0].id)?.name).toBe('本地改名')
    expect(result.plan.rooms.some((room) => room.id === 'room-server-only')).toBe(true)
    expect(result.plan.comments.some((comment) => comment.id === 'comment-local-only')).toBe(true)
    expect(result.stats.addedFromServer).toBeGreaterThanOrEqual(1)
    expect(result.stats.addedFromLocal).toBeGreaterThanOrEqual(1)
  })

  it('drops openings whose wall disappeared during merge', () => {
    const server = structuredClone(STARTER)
    const local = structuredClone(STARTER)
    const orphanWall = 'wall-a101-n'
    server.doors.push({
      id: 'door-orphan',
      type: 'door',
      wallId: orphanWall,
      offset: 100,
      width: 90,
      swing: 'left',
    })
    server.walls = server.walls.filter((wall) => wall.id !== orphanWall)
    local.walls = local.walls.filter((wall) => wall.id !== orphanWall)
    const result = mergeFloorplans(server, local, 'local')
    expect(result.plan.doors.some((door) => door.id === 'door-orphan')).toBe(false)
    expect(result.stats.droppedOrphanOpenings).toBeGreaterThan(0)
  })

  it('does not resurrect a locally deleted room, its walls, furniture or openings', () => {
    const base = structuredClone(STARTER)
    const targetRoom = base.rooms[0]
    const targetWallId = targetRoom.wallIds[0]
    base.furniture.push({
      id: 'furniture-delete-me',
      type: 'table',
      name: '待删桌',
      x: targetRoom.x + targetRoom.width / 2,
      y: targetRoom.y + targetRoom.height / 2,
      width: 120,
      height: 70,
      rotation: 0,
      roomId: targetRoom.id,
    })

    const local = deleteObject(structuredClone(base), 'room', targetRoom.id)
    const server = structuredClone(base)
    server.doors.push({
      id: 'door-server-after-delete',
      type: 'door',
      wallId: targetWallId,
      offset: 100,
      width: 90,
      swing: 'left',
    })

    const result = mergeFloorplans(server, local, 'local', { base })
    expect(result.plan.rooms.some((room) => room.id === targetRoom.id)).toBe(false)
    expect(result.plan.walls.some((wall) => targetRoom.wallIds.includes(wall.id))).toBe(false)
    expect(result.plan.furniture.some((item) => item.id === 'furniture-delete-me')).toBe(false)
    expect(result.plan.doors.some((door) => door.id === 'door-server-after-delete')).toBe(false)
    expect(result.stats.deletedFromLocal).toBeGreaterThanOrEqual(1)
    expect(result.stats.droppedOrphanOpenings).toBeGreaterThan(0)
  })
})

describe('drag-to-build attachment', () => {
  function baseWithRoom(): Floorplan {
    return addRoom(testPlan(), { x: 0, y: 450 }, { x: 400, y: 850 }, { name: 'A' }).plan
  }

  it('pulls a dragged rect flush against an existing room edge', () => {
    const plan = baseWithRoom()
    const snapped = snapRoomRect(plan, { x: 424, y: 470 }, { x: 780, y: 830 })
    expect(snapped.snapped).toBe(true)
    expect(Math.min(snapped.start.x, snapped.end.x)).toBe(400)
  })

  it('reuses the neighbour wall, adds no duplicate, and opens a door', () => {
    const plan = baseWithRoom()
    const attached = addRoom(plan, { x: 424, y: 470 }, { x: 780, y: 830 }, { name: 'B', attach: true })
    expect(attached.attachment.sharedWalls).toBe(1)
    expect(attached.attachment.doorAdded).toBe(true)
    // One wall line at x = 400, shared by A and B.
    const sharedLines = attached.plan.walls.filter(
      (wall) => wall.start.x === 400 && wall.end.x === 400,
    )
    expect(sharedLines).toHaveLength(1)
    const roomA = attached.plan.rooms.find((room) => room.name === 'A')!
    const roomB = attached.plan.rooms.find((room) => room.name === 'B')!
    expect(roomA.wallIds.some((id) => roomB.wallIds.includes(id))).toBe(true)
    expect(
      attached.plan.doors.filter((door) => roomB.wallIds.includes(door.wallId)),
    ).toHaveLength(1)
    expect(validateFloorplan(attached.plan).filter((issue) => issue.code === 'OPENING_OVERLAP')).toHaveLength(0)
  })

  it('keeps the shared wall when only one of the two rooms is deleted', () => {
    const plan = baseWithRoom()
    const attached = addRoom(plan, { x: 424, y: 470 }, { x: 780, y: 830 }, { name: 'B', attach: true })
    const roomB = attached.plan.rooms.find((room) => room.name === 'B')!
    const sharedWallId = roomB.wallIds.find((id) => {
      const roomA = attached.plan.rooms.find((room) => room.name === 'A')!
      return roomA.wallIds.includes(id)
    })!
    const remaining = deleteObject(attached.plan, 'room', roomB.id)
    expect(remaining.walls.some((wall) => wall.id === sharedWallId)).toBe(true)
    expect(remaining.rooms.some((room) => room.name === 'A')).toBe(true)
  })
})

describe('common layout presets', () => {
  it('ships five shells with valid room rectangles inside their blocks', () => {
    expect(LAYOUT_PRESETS).toHaveLength(5)
    for (const preset of LAYOUT_PRESETS) {
      expect(preset.rooms.length).toBeGreaterThanOrEqual(3)
      expect(presetNetArea(preset)).toBeGreaterThan(20)
      for (const room of preset.rooms) {
        expect(room.width).toBeGreaterThanOrEqual(90)
        expect(room.height).toBeGreaterThanOrEqual(90)
        expect(room.x + room.width).toBeLessThanOrEqual(preset.width)
        expect(room.y + room.height).toBeLessThanOrEqual(preset.height)
      }
      // No two rooms of a preset may overlap.
      for (let i = 0; i < preset.rooms.length; i += 1) {
        for (let j = i + 1; j < preset.rooms.length; j += 1) {
          const a = preset.rooms[i]
          const b = preset.rooms[j]
          const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
          const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
          expect(overlapX <= 0 || overlapY <= 0).toBe(true)
        }
      }
    }
  })

  it('stamps a shell with shared walls, doorways and exterior windows', () => {
    const preset = findLayoutPreset('preset-one-bed-45')!
    const result = stampPreset(testPlan(), preset, 900, 900)
    expect(result.roomIds).toHaveLength(preset.rooms.length)
    const shell = result.plan.rooms.filter((room) => result.roomIds.includes(room.id))
    // Every room keeps exactly four boundaries, some of which are borrowed.
    expect(shell.every((room) => room.wallIds.length === 4)).toBe(true)
    // Shared walls mean fewer distinct walls than rooms × 4.
    const shellWalls = new Set(shell.flatMap((room) => room.wallIds))
    expect(shellWalls.size).toBeLessThan(preset.rooms.length * 4)
    // Every room except the entrance corridor ends up with at least one door.
    const missingDoors = shell
      .filter((room) => room.name !== '入户走廊')
      .filter((room) => !result.plan.doors.some((door) => room.wallIds.includes(door.wallId)))
    expect(missingDoors).toHaveLength(0)
    expect(result.plan.windows.length).toBeGreaterThanOrEqual(2)
    expect(
      validateFloorplan(result.plan).filter((issue) => issue.code === 'ROOM_OVERLAP'),
    ).toHaveLength(0)
  })

  it('finds a free patch below the existing flat', () => {
    const spot = findPresetSpot(testPlan(), 820, 620)
    expect(spot).not.toBeNull()
    if (spot) expect(spot.y).toBeGreaterThanOrEqual(490)
  })

  it('stamps furnished rooms with furniture inside their own room', () => {
    for (const preset of LAYOUT_PRESETS) {
      const result = stampPreset(testPlan(), preset, 40, 40)
      expect(result.furnitureIds).toHaveLength(preset.furniture?.length ?? 0)
      expect(result.furnitureIds.length).toBeGreaterThanOrEqual(preset.rooms.length - 1)
      for (const item of result.plan.furniture.filter((candidate) => result.furnitureIds.includes(candidate.id))) {
        const room = result.plan.rooms.find((candidate) => candidate.id === item.roomId)
        expect(room, `${preset.id}/${item.type} missing room`).toBeTruthy()
        if (!room) continue
        const box = furnitureAABB(item)
        expect(box.x, `${preset.id} ${item.type} west`).toBeGreaterThanOrEqual(room.x - 1.5)
        expect(box.y, `${preset.id} ${item.type} north`).toBeGreaterThanOrEqual(room.y - 1.5)
        expect(box.x + box.width, `${preset.id} ${item.type} east`).toBeLessThanOrEqual(room.x + room.width + 1.5)
        expect(box.y + box.height, `${preset.id} ${item.type} south`).toBeLessThanOrEqual(room.y + room.height + 1.5)
      }
      // Curated layouts should read like a furnished flat, not a junk pile.
      const furniture = result.plan.furniture.filter((candidate) => result.furnitureIds.includes(candidate.id))
      for (let i = 0; i < furniture.length; i += 1) {
        for (let j = i + 1; j < furniture.length; j += 1) {
          expect(
            aabbIntersectionRatio(furniture[i], furniture[j]),
            `${preset.id}: ${furniture[i].type} overlaps ${furniture[j].type}`,
          ).toBeLessThan(0.2)
        }
      }
    }
  })
})


describe('closeWallLoops', () => {
  function shell(): Floorplan {
    const plan = cloneFloorplan(STARTER)
    plan.rooms = []
    plan.furniture = []
    plan.doors = []
    plan.windows = []
    plan.comments = []
    plan.walls = [
      { id: 'w-top', start: { x: 300, y: 300 }, end: { x: 900, y: 300 }, thickness: 16 },
      { id: 'w-right', start: { x: 900, y: 300 }, end: { x: 900, y: 800 }, thickness: 16 },
      { id: 'w-bottom', start: { x: 900, y: 800 }, end: { x: 300, y: 800 }, thickness: 16 },
      { id: 'w-left', start: { x: 300, y: 800 }, end: { x: 300, y: 300 }, thickness: 16 },
    ]
    return plan
  }

  it('把四段未归属外墙闭合成一间房并复用原墙', () => {
    const result = closeWallLoops(shell())
    expect(result.rooms).toHaveLength(1)
    const room = result.rooms[0]
    expect(room.width).toBe(600)
    expect(room.height).toBe(500)
    expect(room.wallIds.sort()).toEqual(['w-bottom', 'w-left', 'w-right', 'w-top'])
    for (const wall of result.plan.walls) expect(wall.roomId).toBe(room.id)
  })

  it('少一面墙时不硬造房间', () => {
    const plan = shell()
    plan.walls = plan.walls.slice(0, 3)
    const result = closeWallLoops(plan)
    expect(result.rooms).toHaveLength(0)
  })

  it('已有房间覆盖时不重复生成', () => {
    const plan = shell()
    plan.rooms = [
      {
        id: 'room-existing',
        name: '已有房间',
        x: 280,
        y: 280,
        width: 660,
        height: 540,
        color: '#E8D9BF',
        wallIds: [],
      },
    ]
    const result = closeWallLoops(plan)
    expect(result.rooms).toHaveLength(0)
  })
})

describe('新房间功能推断', () => {
  function planWithRoom(functionType: Floorplan['rooms'][number]['functionType']): Floorplan {
    const plan = cloneFloorplan(STARTER)
    plan.rooms = [
      {
        id: 'room-anchor',
        name: '锚点',
        x: 100,
        y: 100,
        width: 400,
        height: 300,
        color: '#E8D9BF',
        wallIds: [],
        functionType,
      },
    ]
    return plan
  }

  it('紧邻厨房且面积合适时跟随厨房', () => {
    const plan = planWithRoom('kitchen')
    expect(
      inferRoomFunctionForRect(plan, { x: 520, y: 100, width: 300, height: 260 }),
    ).toBe('kitchen')
  })

  it('紧邻小卫浴且比厨房更近时跟随卫浴', () => {
    const plan = planWithRoom('bathroom')
    expect(
      inferRoomFunctionForRect(plan, { x: 520, y: 100, width: 200, height: 250 }),
    ).toBe('bathroom')
  })

  it('紧邻小厕所且面积更小时推断为厕所', () => {
    const plan = planWithRoom('toilet')
    expect(
      inferRoomFunctionForRect(plan, { x: 520, y: 100, width: 200, height: 220 }),
    ).toBe('toilet')
  })

  it('没有可跟随功能时默认卧室', () => {
    const plan = planWithRoom('living')
    expect(
      inferRoomFunctionForRect(plan, { x: 520, y: 100, width: 400, height: 300 }),
    ).toBe('bedroom')
  })

  it('按功能生成不重复的房间名', () => {
    const plan = planWithRoom('bedroom')
    expect(nextFunctionRoomName(plan, 'bedroom')).toBe('卧室 2')
  })
})
