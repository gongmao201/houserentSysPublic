import { describe, expect, it } from 'vitest'
import {
  clampPitch,
  collidesAt,
  moveWithCollision,
  WALK_RADIUS,
  walkForward,
  type WalkWorld,
} from '@/engine/viewer3d/firstPerson'

function wallWorld(): WalkWorld {
  return {
    segments: [
      // Wall along X at z = 2, leaving a doorway between x = 1 and x = 2.
      { x1: -4, z1: 2, x2: 1, z2: 2 },
      { x1: 2, z1: 2, x2: 4, z2: 2 },
    ],
    boxes: [],
  }
}

describe('first-person collision and movement', () => {
  it('blocks a step into a wall without tunnelling through it', () => {
    const moved = moveWithCollision(0, 1.5, 0, 0.8, WALK_RADIUS, wallWorld())
    expect(moved.blockedZ).toBe(true)
    expect(moved.z).toBeLessThan(2)
    expect(moved.z).toBeGreaterThan(1.5)
  })

  it('slides along a wall instead of sticking to it', () => {
    const moved = moveWithCollision(0, 1.7, 0.6, 0.4, WALK_RADIUS, wallWorld())
    expect(moved.blockedZ).toBe(true)
    expect(moved.blockedX).toBe(false)
    expect(moved.x).toBeCloseTo(0.6)
    expect(moved.z).toBeLessThan(2)
    expect(moved.z).toBeGreaterThanOrEqual(1.7)
  })

  it('walks through the doorway gap', () => {
    const moved = moveWithCollision(1.5, 1.5, 0, 1, WALK_RADIUS, wallWorld())
    expect(moved.blockedZ).toBe(false)
    expect(moved.z).toBeCloseTo(2.5)
  })

  it('blocks solid furniture boxes and respects their rotation', () => {
    const world: WalkWorld = {
      segments: [],
      boxes: [{ x: 0, z: 0, halfWidth: 0.5, halfDepth: 0.25, rotation: Math.PI / 2 }],
    }
    expect(collidesAt(0, 0, WALK_RADIUS, world)).toBe(true)
    expect(collidesAt(0, 0.7, WALK_RADIUS, world)).toBe(true)
    expect(collidesAt(0.7, 0, WALK_RADIUS, world)).toBe(false)
  })

  it('clamps pitch and derives a stable forward vector', () => {
    expect(clampPitch(9)).toBeLessThan(1.4)
    expect(clampPitch(-9)).toBeGreaterThan(-1.4)
    const forward = walkForward(0, 0)
    expect(forward.z).toBeCloseTo(-1)
    expect(forward.x).toBeCloseTo(0)
  })
})
