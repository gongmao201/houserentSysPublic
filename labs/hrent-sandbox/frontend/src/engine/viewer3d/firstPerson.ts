import type { WalkPose } from '@/types'

export const WALK_EYE_HEIGHT = 1.62
export const WALK_RADIUS = 0.24
export const WALK_SPEED = 2.45
export const WALK_SPRINT_SPEED = 4.15
export const WALK_GRAVITY = -13.5
export const WALK_JUMP_SPEED = 4.35
export const WALK_MAX_STEP = 0.05

export interface WalkSegment {
  x1: number
  z1: number
  x2: number
  z2: number
}

export interface WalkBox {
  x: number
  z: number
  halfWidth: number
  halfDepth: number
  rotation: number
}

export interface WalkWorld {
  segments: WalkSegment[]
  boxes: WalkBox[]
}

export function emptyWalkWorld(): WalkWorld {
  return { segments: [], boxes: [] }
}

function pointSegmentDistanceSq(px: number, pz: number, segment: WalkSegment): number {
  const dx = segment.x2 - segment.x1
  const dz = segment.z2 - segment.z1
  const lengthSq = dx * dx + dz * dz
  if (lengthSq === 0) {
    const offsetX = px - segment.x1
    const offsetZ = pz - segment.z1
    return offsetX * offsetX + offsetZ * offsetZ
  }
  const t = Math.max(0, Math.min(1, ((px - segment.x1) * dx + (pz - segment.z1) * dz) / lengthSq))
  const closestX = segment.x1 + dx * t
  const closestZ = segment.z1 + dz * t
  const offsetX = px - closestX
  const offsetZ = pz - closestZ
  return offsetX * offsetX + offsetZ * offsetZ
}

function hitsBox(px: number, pz: number, radius: number, box: WalkBox): boolean {
  const cos = Math.cos(-box.rotation)
  const sin = Math.sin(-box.rotation)
  const localX = (px - box.x) * cos - (pz - box.z) * sin
  const localZ = (px - box.x) * sin + (pz - box.z) * cos
  const closestX = Math.max(-box.halfWidth, Math.min(box.halfWidth, localX))
  const closestZ = Math.max(-box.halfDepth, Math.min(box.halfDepth, localZ))
  const offsetX = localX - closestX
  const offsetZ = localZ - closestZ
  return offsetX * offsetX + offsetZ * offsetZ < radius * radius
}

/** True when a player circle at (x, z) overlaps any wall segment or solid furniture box. */
export function collidesAt(
  x: number,
  z: number,
  radius: number,
  world: WalkWorld,
): boolean {
  const radiusSq = radius * radius
  for (const segment of world.segments) {
    if (pointSegmentDistanceSq(x, z, segment) < radiusSq) return true
  }
  for (const box of world.boxes) {
    if (hitsBox(x, z, radius, box)) return true
  }
  return false
}

/**
 * Axis-separated movement gives the familiar "slide along the wall" feel:
 * a blocked X step is dropped while Z still moves, and vice versa.
 */
export function moveWithCollision(
  startX: number,
  startZ: number,
  deltaX: number,
  deltaZ: number,
  radius: number,
  world: WalkWorld,
): { x: number; z: number; blockedX: boolean; blockedZ: boolean } {
  let x = startX
  let z = startZ
  let blockedX = false
  let blockedZ = false

  // Sub-step so a long frame (or a large programmatic nudge) cannot tunnel
  // through a thin wall segment.
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(deltaX), Math.abs(deltaZ)) / WALK_MAX_STEP))
  const stepX = deltaX / steps
  const stepZ = deltaZ / steps

  for (let index = 0; index < steps; index += 1) {
    if (!blockedX && stepX !== 0) {
      const nextX = x + stepX
      if (collidesAt(nextX, z, radius, world)) blockedX = true
      else x = nextX
    }
    if (!blockedZ && stepZ !== 0) {
      const nextZ = z + stepZ
      if (collidesAt(x, nextZ, radius, world)) blockedZ = true
      else z = nextZ
    }
  }
  return { x, z, blockedX, blockedZ }
}

export function clampPitch(pitch: number): number {
  return Math.max(-1.32, Math.min(1.32, pitch))
}

export function isWalkPose(value: unknown): value is WalkPose {
  if (!value || typeof value !== 'object') return false
  const pose = value as Record<string, unknown>
  return ['x', 'y', 'z', 'yaw', 'pitch'].every(
    (key) => typeof pose[key] === 'number' && Number.isFinite(pose[key] as number),
  )
}

/** Camera direction for a yaw/pitch pair, using Three.js YXZ Euler order. */
export function walkForward(yaw: number, pitch: number): { x: number; y: number; z: number } {
  const cosPitch = Math.cos(pitch)
  return {
    x: -Math.sin(yaw) * cosPitch,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cosPitch,
  }
}

export function yawToward(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return Math.atan2(-(toX - fromX), -(toZ - fromZ))
}
