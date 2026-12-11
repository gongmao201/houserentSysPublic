import { describe, expect, it } from 'vitest'
import starterJson from '@/data/floorplan.starter.json'
import type { Floorplan } from '@/types'
import { anglesForTime, appearanceForTime, effectiveSunAngles, floorSunProfile, formatTimeLabel, sunPosition } from '@/engine/viewer3d/sunlight'
import { buildScenePlan, DOOR_HEIGHT_CM, ROOF_THICKNESS_CM, WALL_HEIGHT_CM, WINDOW_HEIGHT_CM, WINDOW_SILL_CM } from '@/engine/viewer3d/converter'

const STARTER = starterJson as unknown as Floorplan

describe('sunlight controller', () => {
  it('maps 06:00 and 22:00 to the documented azimuth range', () => {
    expect(anglesForTime(6)).toEqual({ azimuth: 30, elevation: 10 })
    expect(anglesForTime(22)).toEqual({ azimuth: 330, elevation: 10 })
  })

  it('peaks at noon with the maximum elevation', () => {
    const noon = anglesForTime(14)
    expect(noon.azimuth).toBe(180)
    expect(noon.elevation).toBe(80)
    expect(anglesForTime(10).elevation).toBeGreaterThan(anglesForTime(6).elevation)
  })

  it('clamps out-of-range times and formats clock labels', () => {
    expect(anglesForTime(1)).toEqual(anglesForTime(6))
    expect(anglesForTime(28)).toEqual(anglesForTime(22))
    expect(formatTimeLabel(15.5)).toBe('15:30')
    expect(formatTimeLabel(6)).toBe('06:00')
  })

  it('changes light colour and exposure across the day', () => {
    const morning = appearanceForTime(6)
    const noon = appearanceForTime(14)
    expect(noon.intensity).toBeGreaterThan(morning.intensity)
    expect(noon.ambientIntensity).toBeGreaterThan(morning.ambientIntensity)
    expect(morning.color).not.toBe(noon.color)
  })

  it('computes a sun position above the horizon', () => {
    const position = sunPosition(180, 80, 9)
    expect(position.y).toBeGreaterThan(8)
    expect(Math.hypot(position.x, position.z)).toBeLessThan(9)
  })

  it('applies floor occlusion to effective sun height and light intensity', () => {
    const base = { azimuth: 180, elevation: 45 }
    const ground = effectiveSunAngles(base, 'ground')
    const middle = effectiveSunAngles(base, 'middle')
    const top = effectiveSunAngles(base, 'top')
    expect(ground.elevation).toBeLessThan(middle.elevation)
    expect(middle.elevation).toBeLessThan(top.elevation)
    expect(floorSunProfile('ground').intensityFactor).toBeLessThan(floorSunProfile('top').intensityFactor)
    expect(appearanceForTime(14, 'ground').intensity).toBeLessThan(appearanceForTime(14, 'top').intensity)
  })
})

describe('floorplan -> 3D scene plan', () => {
  const scene = buildScenePlan(STARTER)

  it('converts every room, door and window', () => {
    expect(scene.rooms).toHaveLength(STARTER.rooms.length)
    expect(scene.doors).toHaveLength(STARTER.doors.length)
    expect(scene.windows).toHaveLength(STARTER.windows.length)
    expect(scene.wallHeight).toBe(WALL_HEIGHT_CM)
  })

  it('keeps room coordinates in the X/Z plane', () => {
    const room = scene.rooms[0]
    const source = STARTER.rooms[0]
    expect(room.x).toBe(source.x)
    expect(room.z).toBe(source.y)
    expect(room.width).toBe(source.width)
    expect(room.depth).toBe(source.height)
  })

  it('cuts door openings into lintel pieces', () => {
    for (const door of scene.doors) {
      const lintel = scene.wallPieces.find((piece) => piece.wallId === door.wallId && piece.role === 'lintel')
      expect(lintel).toBeTruthy()
      expect(lintel?.bottom).toBe(DOOR_HEIGHT_CM)
      expect(lintel?.top).toBe(WALL_HEIGHT_CM)
    }
  })

  it('cuts windows into sill and lintel pieces', () => {
    for (const window of scene.windows) {
      const sill = scene.wallPieces.find((piece) => piece.wallId === window.wallId && piece.role === 'sill')
      const lintel = scene.wallPieces.find((piece) => piece.wallId === window.wallId && piece.role === 'lintel')
      expect(sill).toBeTruthy()
      expect(lintel).toBeTruthy()
      expect(sill?.bottom).toBe(0)
      expect(sill?.top).toBe(WINDOW_SILL_CM)
      expect(lintel?.top).toBe(WALL_HEIGHT_CM)
      expect(lintel!.bottom - sill!.top).toBe(WINDOW_HEIGHT_CM)
    }
  })

  it('marks corridor rooms separately for floor material treatment', () => {
    expect(scene.corridorRoomIds).toContain('room-corridor')
    expect(scene.corridorRoomIds).toHaveLength(1)
  })

  it('derives bounds from rooms and walls', () => {
    expect(scene.bounds.maxX).toBeGreaterThan(scene.bounds.minX)
    expect(scene.bounds.maxZ).toBeGreaterThan(scene.bounds.minZ)
  })

  it('syncs furniture, room functions and a closed roof envelope', () => {
    expect(scene.furniture.length).toBe(STARTER.furniture.length)
    expect(scene.rooms[0].functionType).toBeTruthy()
    expect(scene.roof.height).toBe(WALL_HEIGHT_CM)
    expect(scene.roof.thickness).toBe(ROOF_THICKNESS_CM)
    expect(scene.roof.maxX).toBeGreaterThan(scene.roof.minX)
    expect(scene.roof.maxZ).toBeGreaterThan(scene.roof.minZ)
    if (scene.furniture[0]) {
      const source = STARTER.furniture.find((item) => item.id === scene.furniture[0].id)!
      expect(scene.furniture[0].x).toBe(source.x)
      expect(scene.furniture[0].z).toBe(source.y)
      expect(scene.furniture[0].rotation).toBe(source.rotation)
    }
  })
})
