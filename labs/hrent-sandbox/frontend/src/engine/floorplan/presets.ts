import type { Floorplan, Room, Wall } from '@/types'
import { PRESET_ROOM_COLORS, type LayoutPreset } from '@/data/layoutPresets'
import { addRoom, attachOpening } from './operations'
import { createFurniture } from './furniture'

const SIDE_EPSILON = 3

function presetFurnitureId(): string {
  const suffix =
    globalThis.crypto?.randomUUID?.().slice(0, 8) ?? Math.random().toString(36).slice(2, 10)
  return `furn-${suffix}`
}

function wallOnSide(plan: Floorplan, room: Room, side: 'n' | 's' | 'e' | 'w'): Wall | undefined {
  return plan.walls.find((wall) => {
    const horizontal = Math.abs(wall.start.y - wall.end.y) < 2
    const vertical = Math.abs(wall.start.x - wall.end.x) < 2
    if (side === 'n' || side === 's') {
      if (!horizontal) return false
      const line = side === 'n' ? room.y : room.y + room.height
      if (Math.abs(wall.start.y - line) > SIDE_EPSILON) return false
      return (
        Math.min(wall.start.x, wall.end.x) <= room.x + SIDE_EPSILON &&
        Math.max(wall.start.x, wall.end.x) >= room.x + room.width - SIDE_EPSILON
      )
    }
    if (!vertical) return false
    const line = side === 'w' ? room.x : room.x + room.width
    if (Math.abs(wall.start.x - line) > SIDE_EPSILON) return false
    return (
      Math.min(wall.start.y, wall.end.y) <= room.y + SIDE_EPSILON &&
      Math.max(wall.start.y, wall.end.y) >= room.y + room.height - SIDE_EPSILON
    )
  })
}

/**
 * Turn a declarative preset into real rooms, shared walls, auto doorways and
 * exterior windows at `origin`. The corridor is built first so every other
 * room opens onto it, then rooms are added largest-first so shared walls land
 * on the long edges instead of whichever rectangle happened to come first.
 */
export function stampPreset(
  source: Floorplan,
  preset: LayoutPreset,
  originX: number,
  originY: number,
): { plan: Floorplan; roomIds: string[]; furnitureIds: string[] } {
  let plan = source
  const roomIds: string[] = []
  const furnitureIds: string[] = []
  const byKey = new Map<string, string>()
  const ordered = [...preset.rooms].sort((a, b) => {
    const corridorWeight = (room: { functionType: string }) => (room.functionType === 'corridor' ? 0 : 1)
    if (corridorWeight(a) !== corridorWeight(b)) return corridorWeight(a) - corridorWeight(b)
    return b.width * b.height - a.width * a.height
  })
  for (const spec of ordered) {
    const start = { x: originX + spec.x, y: originY + spec.y }
    const end = { x: start.x + spec.width, y: start.y + spec.height }
    const result = addRoom(plan, start, end, {
      name: spec.name,
      functionType: spec.functionType,
      color: PRESET_ROOM_COLORS[spec.functionType],
      attach: true,
    })
    plan = result.plan
    roomIds.push(result.room.id)
    byKey.set(spec.key, result.room.id)
  }
  for (const spec of preset.windows) {
    const roomId = byKey.get(spec.room)
    const room = roomId ? plan.rooms.find((candidate) => candidate.id === roomId) : undefined
    if (!room) continue
    const wall = wallOnSide(plan, room, spec.side)
    if (!wall) continue
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y)
    // Centre first; if a doorway already claims the middle, try the shoulders.
    for (const ratio of [0.5, 0.28, 0.72]) {
      try {
        plan = attachOpening(plan, wall.id, length * ratio, 'window').plan
        break
      } catch {
        // Wall too short or opening overlap: keep the shell without this window.
      }
    }
  }
  for (const spec of preset.furniture ?? []) {
    const roomId = byKey.get(spec.room)
    const room = roomId ? plan.rooms.find((candidate) => candidate.id === roomId) : undefined
    if (!room) continue
    const item = createFurniture(
      spec.type,
      presetFurnitureId(),
      { x: room.x + spec.x, y: room.y + spec.y },
      spec.rotation ?? 0,
      plan.rooms,
      plan.walls,
    )
    // The curated position defines the room; do not let a point on the border
    // fall through to whichever rectangle happens to be on top.
    item.roomId = room.id
    plan = { ...plan, furniture: [...plan.furniture, item] }
    furnitureIds.push(item.id)
  }
  return { plan: { ...plan, version: source.version }, roomIds, furnitureIds }
}

/**
 * Bottom-of-sheet placement: presets are appended below the existing plan where
 * there is usually free canvas, with a gap so they do not accidentally fuse to
 * the current flat and sprout doors into it.
 */
export function findPresetSpot(
  layout: Floorplan,
  width: number,
  height: number,
  gap = 90,
): { x: number; y: number } | null {
  const canvas = layout.canvas
  const minX = 40
  const minY = 40
  const maxX = canvas.width - width - 40
  const maxY = canvas.height - height - 40
  if (maxX < minX || maxY < minY) return null
  const fits = (x: number, y: number): boolean =>
    !layout.rooms.some(
      (room) =>
        x < room.x + room.width + gap &&
        x + width + gap > room.x &&
        y < room.y + room.height + gap &&
        y + height + gap > room.y,
    )
  const contentBottom = layout.rooms.reduce((bottom, room) => Math.max(bottom, room.y + room.height), 0)
  const startY = Math.min(Math.max(minY, contentBottom + gap), maxY)
  for (let y = startY; y <= maxY; y += 20) {
    for (let x = minX; x <= maxX; x += 20) {
      if (fits(x, y)) return { x, y }
    }
  }
  // No room below the flat: fall back to a full sweep from the top.
  for (let y = minY; y <= maxY; y += 20) {
    for (let x = minX; x <= maxX; x += 20) {
      if (fits(x, y)) return { x, y }
    }
  }
  return null
}
