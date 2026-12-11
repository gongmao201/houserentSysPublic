import type { Floorplan, Room, SmartEdge, SmartLogic, SmartNode, SmartNodeSubtype } from '@/types'
import { nearestRoomIdAt, smartNodeId } from './smart'
import { pointAtWallOffset, wallLength } from './geometry'

export type SmartTemplateId = 'home' | 'leak' | 'energy'

export interface SmartTemplateMeta {
  id: SmartTemplateId
  name: string
  summary: string
  flow: string
}

export const SMART_TEMPLATES: SmartTemplateMeta[] = [
  {
    id: 'home',
    name: '回家模式',
    summary: '门磁检测开门，玄关灯自动点亮',
    flow: '门磁 → 玄关灯',
  },
  {
    id: 'leak',
    name: '漏水报警',
    summary: '管网 LEAK 触发警报，并向租客线程推送 system 提示',
    flow: '漏水 → 警报',
  },
  {
    id: 'energy',
    name: '节能模式',
    summary: '人体感应持续 1.5 秒再开客厅灯，避免误触发',
    flow: '人体 → 延时 → 客厅灯',
  },
]

function roomCenter(room: Room): { x: number; y: number } {
  return { x: room.x + room.width / 2, y: room.y + room.height / 2 }
}

function roomPoint(room: Room, rx: number, ry: number): { x: number; y: number } {
  return {
    x: Math.round(room.x + room.width * rx),
    y: Math.round(room.y + room.height * ry),
  }
}

function firstRoom(plan: Floorplan): Room {
  return plan.rooms[0]
}

function entryRoom(plan: Floorplan): Room {
  const door = plan.doors[0]
  if (!door) return firstRoom(plan)
  const wall = plan.walls.find((item) => item.id === door.wallId)
  if (!wall) return firstRoom(plan)
  const point = pointAtWallOffset(wall, Math.min(Math.max(door.offset, 0), wallLength(wall)))
  return plan.rooms.find((room) => nearestRoomIdAt(plan, point) === room.id) ?? firstRoom(plan)
}

/** 生成模板时统一补齐 type，避免三处手写映射漂移。 */
function node(
  stamp: string,
  key: string,
  subtype: SmartNodeSubtype,
  room: Room,
  point: { x: number; y: number },
  config: SmartNode['config'] = {},
): SmartNode {
  const type: SmartNode['type'] = ['AND', 'OR', 'NOT', 'TIMER'].includes(subtype)
    ? 'logic'
    : ['door_magnet', 'water_leak', 'motion'].includes(subtype)
      ? 'sensor'
      : 'actuator'
  return {
    id: smartNodeId(stamp, key),
    type,
    subtype,
    roomId: room.id,
    x: point.x,
    y: point.y,
    config,
  }
}

function edge(stamp: string, index: number, fromNodeId: string, toNodeId: string): SmartEdge {
  return { id: `smart-edge-${stamp}-${index}`, fromNodeId, toNodeId }
}

export function buildSmartTemplate(
  plan: Floorplan,
  templateId: SmartTemplateId,
  stamp: string,
): SmartLogic {
  if (templateId === 'home') {
    const room = entryRoom(plan)
    const center = roomCenter(room)
    const door = plan.doors[0]
    const sensor = node(stamp, 'home-sensor', 'door_magnet', room, roomPoint(room, 0.2, 0.25), {
      label: '玄关门磁',
      doorId: door?.id,
    })
    const light = node(stamp, 'home-light', 'light', room, { x: center.x, y: center.y + 70 }, {
      label: '玄关灯',
    })
    return {
      nodes: [sensor, light],
      edges: [edge(stamp, 0, sensor.id, light.id)],
    }
  }

  if (templateId === 'leak') {
    const route = plan.utility.routes[0]
    const point = route?.path[Math.floor(route.path.length / 2)]
    const room = point
      ? plan.rooms.find((item) => item.id === plan.utility.points.find((p) => p.id === route.fromPointId)?.roomId) ??
        firstRoom(plan)
      : firstRoom(plan)
    const center = roomCenter(room)
    const sensor = node(
      stamp,
      'leak-sensor',
      'water_leak',
      room,
      point ?? roomPoint(room, 0.25, 0.55),
      { label: '水管漏水', routeId: route?.id },
    )
    const alarm = node(stamp, 'leak-alarm', 'alarm', room, { x: center.x, y: center.y }, {
      label: '漏水警报',
    })
    return {
      nodes: [sensor, alarm],
      edges: [edge(stamp, 0, sensor.id, alarm.id)],
    }
  }

  const room =
    plan.rooms.find((item) => (item.functionType ?? 'other') === 'living') ?? firstRoom(plan)
  const center = roomCenter(room)
  const motion = node(stamp, 'energy-motion', 'motion', room, roomPoint(room, 0.22, 0.25), {
    label: '人体感应',
  })
  const timer = node(stamp, 'energy-timer', 'TIMER', room, roomPoint(room, 0.5, 0.25), {
    label: '延时 1.5s',
    delayMs: 1500,
  })
  const light = node(stamp, 'energy-light', 'light', room, { x: center.x, y: center.y + 70 }, {
    label: '客厅灯',
  })
  return {
    nodes: [motion, timer, light],
    edges: [edge(stamp, 0, motion.id, timer.id), edge(stamp, 1, timer.id, light.id)],
  }
}
