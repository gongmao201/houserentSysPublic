import type { FloorComment, Floorplan, HitRef, Opening, Point, Wall } from '@/types'
import { pointAtWallOffset, pointInRect, projectPointToSegment, projectToWall } from './geometry'
import { pointInFurniture } from './furniture'

export const COMMENT_WIDTH = 240
export const COMMENT_HEIGHT = 80
export const COMMENT_OFFSET_X = 10

export function commentRect(comment: FloorComment): { x: number; y: number; width: number; height: number } {
  return {
    x: comment.position.x + COMMENT_OFFSET_X,
    y: comment.position.y - COMMENT_HEIGHT / 2,
    width: COMMENT_WIDTH,
    height: COMMENT_HEIGHT,
  }
}

function distanceToOpening(point: Point, opening: Opening, wall: Wall): number {
  const projection = projectToWall(point, wall)
  const along = Math.abs(projection.offset - opening.offset)
  if (along > opening.width / 2) {
    // 点到开口两端中较近者的真实距离，避免开口区域外仍命中。
    const left = pointAtWallOffset(wall, opening.offset - opening.width / 2)
    const right = pointAtWallOffset(wall, opening.offset + opening.width / 2)
    return Math.min(
      Math.hypot(point.x - left.x, point.y - left.y),
      Math.hypot(point.x - right.x, point.y - right.y),
    )
  }
  return Math.abs(projection.distance)
}

export interface HitTestOptions {
  tolerance?: number
}

/**
 * 严格按 comment > utility point > utility route > door/window > furniture > wall > room
 * 的优先级返回唯一命中对象。同一优先级内，后添加的对象优先。
 */
export function hitTestFloorplan(
  plan: Floorplan,
  point: Point,
  options: HitTestOptions = {},
): HitRef | null {
  const tolerance = options.tolerance ?? 8

  for (let index = plan.comments.length - 1; index >= 0; index -= 1) {
    const comment = plan.comments[index]
    if (pointInRect(point, commentRect(comment), tolerance)) {
      return { kind: 'comment', id: comment.id, distance: 0 }
    }
  }

  for (const pointItem of [...plan.utility.points].reverse()) {
    if (Math.hypot(point.x - pointItem.x, point.y - pointItem.y) <= 9 + tolerance) {
      return { kind: 'utility_point', id: pointItem.id, distance: 0 }
    }
  }
  let bestRoute: { id: string; distance: number } | null = null
  for (const route of plan.utility.routes) {
    for (let index = 1; index < route.path.length; index += 1) {
      const projection = projectPointToSegment(point, route.path[index - 1], route.path[index])
      if (projection.distance <= 6 + tolerance && (!bestRoute || projection.distance < bestRoute.distance)) {
        bestRoute = { id: route.id, distance: projection.distance }
      }
    }
  }
  if (bestRoute) return { kind: 'utility_route', id: bestRoute.id, distance: bestRoute.distance }

  const openingCandidates: Array<{ kind: 'door' | 'window'; opening: Opening; distance: number }> = []
  for (const door of plan.doors) {
    const wall = plan.walls.find((candidate) => candidate.id === door.wallId)
    if (!wall) continue
    const hitDistance = distanceToOpening(point, door, wall)
    if (hitDistance <= Math.max(wall.thickness / 2, 16) + tolerance) {
      openingCandidates.push({ kind: 'door', opening: door, distance: hitDistance })
    }
  }
  for (const window of plan.windows) {
    const wall = plan.walls.find((candidate) => candidate.id === window.wallId)
    if (!wall) continue
    const hitDistance = distanceToOpening(point, window, wall)
    if (hitDistance <= wall.thickness / 2 + tolerance) {
      openingCandidates.push({ kind: 'window', opening: window, distance: hitDistance })
    }
  }
  openingCandidates.sort((a, b) => a.distance - b.distance)
  if (openingCandidates.length) {
    const best = openingCandidates[0]
    return { kind: best.kind, id: best.opening.id, distance: best.distance }
  }

  const furniture = plan.furniture ?? []
  for (let index = furniture.length - 1; index >= 0; index -= 1) {
    const item = furniture[index]
    if (pointInFurniture(point, item, tolerance)) {
      return { kind: 'furniture', id: item.id, distance: 0 }
    }
  }

  let bestWall: { wall: Wall; distance: number } | null = null
  for (const wall of plan.walls) {
    const projection = projectPointToSegment(point, wall.start, wall.end)
    if (projection.distance <= wall.thickness / 2 + tolerance) {
      if (!bestWall || projection.distance < bestWall.distance) {
        bestWall = { wall, distance: projection.distance }
      }
    }
  }
  if (bestWall) return { kind: 'wall', id: bestWall.wall.id, distance: bestWall.distance }

  for (let index = plan.rooms.length - 1; index >= 0; index -= 1) {
    const room = plan.rooms[index]
    if (pointInRect(point, room)) {
      return { kind: 'room', id: room.id, distance: 0 }
    }
  }

  return null
}

export function hitRefEquals(a: HitRef | null, b: HitRef | null): boolean {
  if (!a || !b) return a === b
  return a.kind === b.kind && a.id === b.id
}
