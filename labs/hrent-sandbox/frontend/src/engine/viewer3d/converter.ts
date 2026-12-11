import type { Door, Floorplan, Furniture, FurnitureType, Opening, Point, Room, RoomFunction, Wall, WindowOpening } from '@/types'
import { clamp, openingSpan, pointAtWallOffset, wallAngle, wallLength } from '../floorplan/geometry'
import { furnitureSpec, resolveRoomFunction, ROOM_FUNCTION_LABEL } from '../floorplan/furniture'

export const WALL_HEIGHT_CM = 280
export const DOOR_HEIGHT_CM = 210
export const WINDOW_HEIGHT_CM = 120
export const WINDOW_SILL_CM = 90
export const ROOF_THICKNESS_CM = 12

export interface SceneRoom {
  id: string
  name: string
  x: number
  z: number
  width: number
  depth: number
  color: string
  areaM2: number
  functionType: RoomFunction
  functionLabel: string
}

export interface SceneFurniture {
  id: string
  type: FurnitureType
  name: string
  x: number
  z: number
  width: number
  depth: number
  rotation: number
  height: number
  color: string
  roomId: string | null
  wallId: string | null
  mount: 'floor' | 'wall'
}

export interface SceneWallPiece {
  id: string
  wallId: string
  start: Point
  end: Point
  bottom: number
  top: number
  thickness: number
  role: 'full' | 'lintel' | 'sill'
}

export interface SceneDoor {
  id: string
  wallId: string
  center: Point
  angle: number
  width: number
  height: number
  swing: 'left' | 'right'
}

export interface SceneWindow {
  id: string
  wallId: string
  center: Point
  angle: number
  width: number
  height: number
  sill: number
}

export interface ScenePlan {
  rooms: SceneRoom[]
  wallPieces: SceneWallPiece[]
  doors: SceneDoor[]
  windows: SceneWindow[]
  furniture: SceneFurniture[]
  corridorRoomIds: string[]
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number }
  roof: { minX: number; minZ: number; maxX: number; maxZ: number; height: number; thickness: number }
  wallHeight: number
}

function roomToSceneRoom(room: Room): SceneRoom {
  const functionType = resolveRoomFunction(room)
  return {
    id: room.id,
    name: room.name,
    x: room.x,
    z: room.y,
    width: room.width,
    depth: room.height,
    color: room.color,
    areaM2: (room.width * room.height) / 10_000,
    functionType,
    functionLabel: ROOM_FUNCTION_LABEL[functionType],
  }
}

function furnitureToSceneFurniture(furniture: Furniture): SceneFurniture {
  const spec = furnitureSpec(furniture.type)
  return {
    id: furniture.id,
    type: furniture.type,
    name: furniture.name || spec.label,
    x: furniture.x,
    z: furniture.y,
    width: furniture.width,
    depth: furniture.height,
    rotation: furniture.rotation,
    height: spec.height3d,
    color: furniture.color ?? spec.color,
    roomId: furniture.roomId ?? null,
    wallId: furniture.wallId ?? null,
    mount: spec.mount,
  }
}

function buildWallPieces(wall: Wall, openings: Opening[]): SceneWallPiece[] {
  const length = wallLength(wall)
  if (!length) return []
  const pieces: SceneWallPiece[] = []
  const valid = openings
    .map((opening) => {
      const start = clamp(opening.offset - opening.width / 2, 0, length)
      const end = clamp(opening.offset + opening.width / 2, 0, length)
      return { opening, start, end }
    })
    .filter((entry) => entry.end - entry.start > 1)
    .sort((a, b) => a.start - b.start)

  const addPiece = (from: number, to: number, bottom: number, top: number, role: SceneWallPiece['role']) => {
    if (to - from < 0.5 || top - bottom < 0.5) return
    pieces.push({
      id: `${wall.id}-piece-${pieces.length}`,
      wallId: wall.id,
      start: pointAtWallOffset(wall, from),
      end: pointAtWallOffset(wall, to),
      bottom,
      top,
      thickness: wall.thickness,
      role,
    })
  }

  let cursor = 0
  for (const { opening, start, end } of valid) {
    if (start > cursor) addPiece(cursor, start, 0, WALL_HEIGHT_CM, 'full')
    if (opening.type === 'door') {
      addPiece(start, end, DOOR_HEIGHT_CM, WALL_HEIGHT_CM, 'lintel')
    } else {
      const sill = clamp(opening.sillHeight, 0, WALL_HEIGHT_CM - 20)
      const windowTop = Math.min(WALL_HEIGHT_CM - 10, sill + WINDOW_HEIGHT_CM)
      addPiece(start, end, 0, sill, 'sill')
      addPiece(start, end, windowTop, WALL_HEIGHT_CM, 'lintel')
    }
    cursor = Math.max(cursor, end)
  }
  if (cursor < length) addPiece(cursor, length, 0, WALL_HEIGHT_CM, 'full')
  return pieces
}

function makeDoor(door: Door, wall: Wall): SceneDoor {
  const span = openingSpan(wall, door)
  return {
    id: door.id,
    wallId: door.wallId,
    center: span.center,
    angle: wallAngle(wall),
    width: door.width,
    height: DOOR_HEIGHT_CM - 4,
    swing: door.swing,
  }
}

function makeWindow(window: WindowOpening, wall: Wall): SceneWindow {
  const span = openingSpan(wall, window)
  return {
    id: window.id,
    wallId: window.wallId,
    center: span.center,
    angle: wallAngle(wall),
    width: window.width,
    height: WINDOW_HEIGHT_CM,
    sill: window.sillHeight,
  }
}

/**
 * 把标准户型数据转换为与 Three.js 无关的 3D 图元描述，
 * 使墙体开洞与房间/门窗层级的逻辑可以单独测试。
 */
export function buildScenePlan(plan: Floorplan): ScenePlan {
  const wallById = new Map(plan.walls.map((wall) => [wall.id, wall]))
  const doorsByWall = new Map<string, Door[]>()
  const windowsByWall = new Map<string, WindowOpening[]>()

  for (const door of plan.doors) {
    if (!wallById.has(door.wallId)) continue
    const list = doorsByWall.get(door.wallId) ?? []
    list.push(door)
    doorsByWall.set(door.wallId, list)
  }
  for (const window of plan.windows) {
    if (!wallById.has(window.wallId)) continue
    const list = windowsByWall.get(window.wallId) ?? []
    list.push(window)
    windowsByWall.set(window.wallId, list)
  }

  const wallPieces: SceneWallPiece[] = []
  for (const wall of plan.walls) {
    const openings: Opening[] = [...(doorsByWall.get(wall.id) ?? []), ...(windowsByWall.get(wall.id) ?? [])]
    wallPieces.push(...buildWallPieces(wall, openings))
  }

  const rooms = plan.rooms.map(roomToSceneRoom)
  const doors = plan.doors
    .map((door) => {
      const wall = wallById.get(door.wallId)
      return wall ? makeDoor(door, wall) : null
    })
    .filter((door): door is SceneDoor => Boolean(door))
  const windows = plan.windows
    .map((window) => {
      const wall = wallById.get(window.wallId)
      return wall ? makeWindow(window, wall) : null
    })
    .filter((window): window is SceneWindow => Boolean(window))

  const xs: number[] = []
  const zs: number[] = []
  for (const room of plan.rooms) {
    xs.push(room.x, room.x + room.width)
    zs.push(room.y, room.y + room.height)
  }
  for (const wall of plan.walls) {
    xs.push(wall.start.x, wall.end.x)
    zs.push(wall.start.y, wall.end.y)
  }
  const bounds =
    xs.length && zs.length
      ? {
          minX: Math.min(...xs),
          minZ: Math.min(...zs),
          maxX: Math.max(...xs),
          maxZ: Math.max(...zs),
        }
      : { minX: 0, minZ: 0, maxX: plan.canvas.width, maxZ: plan.canvas.height }

  return {
    rooms,
    wallPieces,
    doors,
    windows,
    furniture: (plan.furniture ?? []).map(furnitureToSceneFurniture),
    corridorRoomIds: plan.rooms
      .filter((room) => resolveRoomFunction(room) === 'corridor' || room.name.includes('走廊'))
      .map((room) => room.id),
    bounds,
    roof: {
      minX: bounds.minX,
      minZ: bounds.minZ,
      maxX: bounds.maxX,
      maxZ: bounds.maxZ,
      height: WALL_HEIGHT_CM,
      thickness: ROOF_THICKNESS_CM,
    },
    wallHeight: WALL_HEIGHT_CM,
  }
}
