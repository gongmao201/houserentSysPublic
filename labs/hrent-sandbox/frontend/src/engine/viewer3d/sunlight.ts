import type { FloorLevel } from '@/types'

export const DAY_START = 6
export const DAY_END = 22
export const ELEVATION_MIN = 10
export const ELEVATION_MAX = 80

export interface FloorSunProfile {
  level: FloorLevel
  label: string
  elevationBias: number
  intensityFactor: number
  ambientFactor: number
  occlusionLabel: string
}

export const FLOOR_SUN_PROFILES: Record<FloorLevel, FloorSunProfile> = {
  ground: {
    level: 'ground',
    label: '1 层 / 低区',
    elevationBias: -8,
    intensityFactor: 0.62,
    ambientFactor: 0.72,
    occlusionLabel: '周边楼栋与绿化遮挡明显，直射光进入窗口的时间更短',
  },
  middle: {
    level: 'middle',
    label: '中间楼层',
    elevationBias: -2,
    intensityFactor: 0.84,
    ambientFactor: 0.9,
    occlusionLabel: '邻栋部分遮挡，午后采光相对稳定',
  },
  top: {
    level: 'top',
    label: '顶层 / 高区',
    elevationBias: 5,
    intensityFactor: 1.08,
    ambientFactor: 1.08,
    occlusionLabel: '遮挡最少，太阳高度角可完整作用于屋顶与窗洞',
  },
}

export interface SunAngles {
  azimuth: number
  elevation: number
}

export interface SunAppearance {
  color: string
  intensity: number
  ambientIntensity: number
  backgroundTop: string
  backgroundBottom: string
  exposure: number
}

export function clampTime(time: number): number {
  return Math.min(DAY_END, Math.max(DAY_START, time))
}

/**
 * 06:00–22:00 映射到 0–360° 方位角与 10–80° 高度角。
 * 正午前后高度角最高，清晨/夜晚最低。
 */
export function anglesForTime(time: number): SunAngles {
  const clamped = clampTime(time)
  const progress = (clamped - DAY_START) / (DAY_END - DAY_START)
  const azimuth = 30 + 300 * progress
  const elevation = ELEVATION_MIN + (ELEVATION_MAX - ELEVATION_MIN) * Math.sin(Math.PI * progress)
  return {
    azimuth: Math.round(azimuth * 10) / 10,
    elevation: Math.round(elevation * 10) / 10,
  }
}

export function formatTimeLabel(time: number): string {
  const clamped = clampTime(time)
  const hours = Math.floor(clamped)
  const minutes = Math.round((clamped - hours) * 60)
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

export function floorSunProfile(level: FloorLevel): FloorSunProfile {
  return FLOOR_SUN_PROFILES[level] ?? FLOOR_SUN_PROFILES.middle
}

/**
 * 将基础太阳高度角与楼层/周边遮挡联动。
 * 低区会被邻栋压低有效高度角，顶层则获得略高的有效太阳高度。
 */
export function effectiveSunAngles(angles: SunAngles, level: FloorLevel): SunAngles {
  const profile = floorSunProfile(level)
  return {
    azimuth: angles.azimuth,
    elevation: Math.round(
      Math.min(ELEVATION_MAX + 4, Math.max(ELEVATION_MIN, angles.elevation + profile.elevationBias)) * 10,
    ) / 10,
  }
}

function mixHex(from: string, to: string, amount: number): string {
  const parse = (hex: string) => {
    const value = hex.replace('#', '')
    return [
      Number.parseInt(value.slice(0, 2), 16),
      Number.parseInt(value.slice(2, 4), 16),
      Number.parseInt(value.slice(4, 6), 16),
    ]
  }
  const a = parse(from)
  const b = parse(to)
  const channel = (index: number) => Math.round(a[index] + (b[index] - a[index]) * amount)
  return `#${[channel(0), channel(1), channel(2)].map((value) => value.toString(16).padStart(2, '0')).join('')}`
}

export function appearanceForTime(time: number, level: FloorLevel = 'middle'): SunAppearance {
  const progress = (clampTime(time) - DAY_START) / (DAY_END - DAY_START)
  const daylight = Math.sin(Math.PI * progress)
  const profile = floorSunProfile(level)
  return {
    color: mixHex('#FF9E63', '#FFF9EA', daylight),
    intensity: (0.9 + 1.15 * daylight) * profile.intensityFactor,
    ambientIntensity: (0.35 + 0.5 * daylight) * profile.ambientFactor,
    backgroundTop: mixHex('#D9C2A7', '#DCE9E4', daylight),
    backgroundBottom: mixHex('#847D6D', '#F3EAD6', daylight),
    exposure: (0.9 + 0.12 * daylight) * (0.96 + 0.04 * profile.intensityFactor),
  }
}

export function sunPosition(azimuth: number, elevation: number, radius = 9): { x: number; y: number; z: number } {
  const azRad = (azimuth * Math.PI) / 180
  const elRad = (elevation * Math.PI) / 180
  return {
    x: Math.cos(elRad) * Math.cos(azRad) * radius,
    y: Math.sin(elRad) * radius + 0.4,
    z: Math.cos(elRad) * Math.sin(azRad) * radius,
  }
}
