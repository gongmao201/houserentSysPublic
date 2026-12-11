import type {
  Floorplan,
  Point,
  Room,
  SmartEdge,
  SmartLogic,
  SmartNode,
  SmartNodeConfig,
  SmartNodeSubtype,
  SmartNodeType,
  ValidationIssue,
} from '@/types'
import { projectPointToSegment } from './geometry'

export interface SmartNodeMeta {
  type: SmartNodeType
  label: string
  short: string
  icon: string
  description: string
}

export const SMART_NODE_META: Record<SmartNodeSubtype, SmartNodeMeta> = {
  door_magnet: {
    type: 'sensor',
    label: '门磁',
    short: '门磁',
    icon: 'doorMagnet',
    description: '门扇开启 ≥ 60° 时输出 true',
  },
  water_leak: {
    type: 'sensor',
    label: '漏水',
    short: '漏水',
    icon: 'waterLeak',
    description: '绑定管段状态为 LEAK 时输出 true',
  },
  motion: {
    type: 'sensor',
    label: '人体感应',
    short: '人体',
    icon: 'motion',
    description: '看房演示时手动触发一次人体信号',
  },
  AND: { type: 'logic', label: '与门', short: 'AND', icon: 'logicAnd', description: '所有输入为 true 才输出' },
  OR: { type: 'logic', label: '或门', short: 'OR', icon: 'logicOr', description: '任一输入为 true 即输出' },
  NOT: { type: 'logic', label: '非门', short: 'NOT', icon: 'logicNot', description: '仅接受 1 个输入并取反' },
  TIMER: {
    type: 'logic',
    label: '延时',
    short: 'TIMER',
    icon: 'logicTimer',
    description: '输入持续为 true 超过设定毫秒后输出',
  },
  light: { type: 'actuator', label: '灯光', short: '灯', icon: 'lamp', description: '输出 true 时点亮所在房间灯' },
  lock: { type: 'actuator', label: '门锁', short: '门锁', icon: 'doorLock', description: '输出 true 时锁门（闭合门扇）' },
  ac: { type: 'actuator', label: '空调', short: '空调', icon: 'cube', description: '演示占位执行器，输出写入状态缓冲区' },
  alarm: { type: 'actuator', label: '警报', short: '警报', icon: 'alarm', description: '输出 true 时 toast + 提示音' },
}

export const SMART_NODE_TYPES: Array<{ type: SmartNodeType; label: string }> = [
  { type: 'sensor', label: '传感器' },
  { type: 'logic', label: '逻辑门' },
  { type: 'actuator', label: '执行器' },
]

export const SMART_SUBTYPE_ORDER: SmartNodeSubtype[] = [
  'door_magnet',
  'water_leak',
  'motion',
  'AND',
  'OR',
  'NOT',
  'TIMER',
  'light',
  'lock',
  'ac',
  'alarm',
]

export const SMART_NODE_CARD_WIDTH = 104
export const SMART_NODE_CARD_HEIGHT = 40
export const SMART_PORT_RADIUS = 5
export const SMART_PORT_SNAP_SCREEN = 18

export type SmartPortSide = 'input' | 'output'

export function smartNodeTypeOf(subtype: SmartNodeSubtype): SmartNodeType {
  return SMART_NODE_META[subtype].type
}

export function smartNodeLabel(node: SmartNode): string {
  return node.config?.label?.trim() || SMART_NODE_META[node.subtype]?.label || '智能节点'
}

export function smartNodeHasInput(subtype: SmartNodeSubtype): boolean {
  return SMART_NODE_META[subtype]?.type !== 'sensor'
}

export function smartNodeHasOutput(subtype: SmartNodeSubtype): boolean {
  return SMART_NODE_META[subtype]?.type !== 'actuator'
}

/** 卡片在画布上是固定屏幕尺寸，端口锚点跟随卡片左右边缘。 */
export function smartPortScreen(
  node: SmartNode,
  side: SmartPortSide,
  view: { scale: number; offsetX: number; offsetY: number },
): Point {
  return {
    x: node.x * view.scale + view.offsetX + (side === 'output' ? SMART_NODE_CARD_WIDTH : 0),
    y: node.y * view.scale + view.offsetY + SMART_NODE_CARD_HEIGHT / 2,
  }
}

/** 端口正交折线：优先沿较长轴走，折点落在中点，避免斜线。 */
export function orthoSmartPath(from: Point, to: Point): Point[] {
  if (Math.abs(to.x - from.x) < 0.5 && Math.abs(to.y - from.y) < 0.5) return [from, to]
  if (Math.abs(to.x - from.x) >= Math.abs(to.y - from.y)) {
    const midX = (from.x + to.x) / 2
    return [from, { x: midX, y: from.y }, { x: midX, y: to.y }, to]
  }
  const midY = (from.y + to.y) / 2
  return [from, { x: from.x, y: midY }, { x: to.x, y: midY }, to]
}

export interface SmartConnectionIssue {
  code: 'UNKNOWN_NODE' | 'SELF_LOOP' | 'DUPLICATE_EDGE' | 'NO_OUTPUT' | 'NO_INPUT' | 'CYCLE'
  message: string
  cycleNodeIds?: string[]
}

function nodeById(network: SmartLogic, id: string): SmartNode | undefined {
  return network.nodes.find((node) => node.id === id)
}

/** BFS 找一条从 start 到 target 的有向路径，用于成环时指出哪几个节点闭合。 */
export function findSmartPath(network: SmartLogic, start: string, target: string): string[] | null {
  const queue: Array<{ id: string; path: string[] }> = [{ id: start, path: [start] }]
  const visited = new Set<string>([start])
  while (queue.length) {
    const current = queue.shift()!
    if (current.id === target) return current.path
    for (const edge of network.edges) {
      if (edge.fromNodeId !== current.id || visited.has(edge.toNodeId)) continue
      visited.add(edge.toNodeId)
      queue.push({ id: edge.toNodeId, path: [...current.path, edge.toNodeId] })
    }
  }
  return null
}

/**
 * 连线当下的同步校验：未知节点、自环、重复边、端口方向、DFS 成环。
 * 只有全部通过才允许落盘，成环时会回传闭合路径供 toast 点名。
 */
export function validateSmartConnection(
  network: SmartLogic,
  fromNodeId: string,
  toNodeId: string,
): SmartConnectionIssue | null {
  const from = nodeById(network, fromNodeId)
  const to = nodeById(network, toNodeId)
  if (!from || !to) return { code: 'UNKNOWN_NODE', message: '节点已被删除，请重新选择' }
  if (fromNodeId === toNodeId) {
    return { code: 'SELF_LOOP', message: `不能把「${smartNodeLabel(from)}」连到它自己` }
  }
  if (network.edges.some((edge) => edge.fromNodeId === fromNodeId && edge.toNodeId === toNodeId)) {
    return { code: 'DUPLICATE_EDGE', message: '这两个节点已经连过了' }
  }
  if (!smartNodeHasOutput(from.subtype)) {
    return { code: 'NO_OUTPUT', message: `「${smartNodeLabel(from)}」是执行器，没有输出端口` }
  }
  if (!smartNodeHasInput(to.subtype)) {
    return { code: 'NO_INPUT', message: `「${smartNodeLabel(to)}」是传感器，没有输入端口` }
  }
  const path = findSmartPath(network, toNodeId, fromNodeId)
  if (path) {
    // path 是「目标 → 来源」的既有路径；新边是「来源 → 目标」，补成闭环时
    // 从来源出发、沿 path 走回来源，不能把来源再追加一次。
    const ids = [fromNodeId, ...path]
    const labels = ids.map((id) => {
      const node = nodeById(network, id)
      return node ? smartNodeLabel(node) : id
    })
    return {
      code: 'CYCLE',
      message: `会形成闭环：${labels.join(' → ')}，请先删掉其中一条连线`,
      cycleNodeIds: [...new Set(ids)],
    }
  }
  return null
}

export interface SmartViewIssue extends ValidationIssue {
  nodeId?: string
}

export function validateSmartNetwork(network: SmartLogic): SmartViewIssue[] {
  const issues: SmartViewIssue[] = []
  for (const edge of network.edges) {
    const from = nodeById(network, edge.fromNodeId)
    const to = nodeById(network, edge.toNodeId)
    if (!from || !to) {
      issues.push({
        code: 'SMART_EDGE_DANGLING',
        message: '智能连线指向不存在的节点',
        objectId: edge.id,
        nodeId: edge.fromNodeId,
      })
      continue
    }
    const connection = validateSmartConnection(
      { ...network, edges: network.edges.filter((item) => item.id !== edge.id) },
      edge.fromNodeId,
      edge.toNodeId,
    )
    if (connection) {
      issues.push({
        code: `SMART_${connection.code}`,
        message: connection.message,
        objectId: edge.id,
        nodeId: edge.fromNodeId,
      })
    }
  }
  return issues
}

export interface SmartSensorInputs {
  [nodeId: string]: boolean
}

export interface SmartEvalState {
  timers: Record<string, number>
}

export interface SmartEvalResult {
  values: Record<string, boolean>
  timers: Record<string, number>
  cycleNodeIds: string[]
}

export function emptySmartEvalState(): SmartEvalState {
  return { timers: {} }
}

/**
 * Kahn 拓扑排序后一次布尔传播。环内节点不参与求值并回传，
 * 正常图是 O(V+E)，渲染层只读 values。
 */
export function evaluateSmartNetwork(
  network: SmartLogic,
  sensors: SmartSensorInputs,
  state: SmartEvalState,
  nowMs: number,
): SmartEvalResult {
  const indegree = new Map<string, number>()
  const outgoing = new Map<string, string[]>()
  for (const node of network.nodes) {
    indegree.set(node.id, 0)
    outgoing.set(node.id, [])
  }
  for (const edge of network.edges) {
    if (!indegree.has(edge.fromNodeId) || !indegree.has(edge.toNodeId)) continue
    indegree.set(edge.toNodeId, (indegree.get(edge.toNodeId) ?? 0) + 1)
    outgoing.get(edge.fromNodeId)!.push(edge.toNodeId)
  }

  const incomingValues = new Map<string, boolean[]>()
  const queue: string[] = []
  for (const [id, degree] of indegree) {
    if (degree === 0) queue.push(id)
  }

  const values: Record<string, boolean> = {}
  const timers: Record<string, number> = { ...state.timers }
  let processed = 0

  while (queue.length) {
    const id = queue.shift()!
    processed += 1
    const node = nodeById(network, id)
    if (node) {
      let inputs: boolean[] = []
      if (node.type === 'sensor') {
        values[id] = Boolean(sensors[id])
      } else {
        inputs = incomingValues.get(id) ?? []
        values[id] = evaluateNode(node, inputs, timers, nowMs)
      }
      if (node.type === 'logic' && node.subtype === 'TIMER') {
        const raw = inputs.length > 0 && inputs.every(Boolean)
        if (!raw) delete timers[id]
      }
    }
    for (const next of outgoing.get(id) ?? []) {
      const list = incomingValues.get(next) ?? []
      list.push(Boolean(values[id]))
      incomingValues.set(next, list)
      const degree = (indegree.get(next) ?? 0) - 1
      indegree.set(next, degree)
      if (degree === 0) queue.push(next)
    }
  }

  const unresolved = network.nodes.filter((node) => !(node.id in values)).map((node) => node.id)
  const unresolvedSet = new Set(unresolved)
  const onCycle = (start: string, current: string, visited: Set<string>): boolean => {
    for (const next of outgoing.get(current) ?? []) {
      if (!unresolvedSet.has(next)) continue
      if (next === start) return true
      if (visited.has(next)) continue
      visited.add(next)
      if (onCycle(start, next, visited)) return true
    }
    return false
  }
  const cycleNodeIds = unresolved.filter((id) => onCycle(id, id, new Set([id])))
  for (const id of unresolved) values[id] = false
  return { values, timers, cycleNodeIds }
}

function evaluateNode(
  node: SmartNode,
  inputs: boolean[],
  timers: Record<string, number>,
  nowMs: number,
): boolean {
  if (node.type === 'actuator') return inputs.some(Boolean)
  switch (node.subtype) {
    case 'AND':
      return inputs.length > 0 && inputs.every(Boolean)
    case 'OR':
      return inputs.some(Boolean)
    case 'NOT':
      return inputs.length === 1 ? !inputs[0] : false
    case 'TIMER': {
      const raw = inputs.length > 0 && inputs.every(Boolean)
      if (!raw) return false
      if (!timers[node.id]) timers[node.id] = nowMs
      const delay = Math.max(0, Number(node.config?.delayMs ?? 3000))
      return nowMs - timers[node.id] >= delay
    }
    default:
      return false
  }
}

/** 找覆盖该房间的执行器目标；模板只配置房间，不绑定具体家具。 */
export function smartActuatorTarget(node: SmartNode): SmartNodeConfig {
  return node.config ?? {}
}

export function nearestRoomIdAt(plan: Floorplan, point: Point): string {
  let best = plan.rooms[0]?.id ?? ''
  let bestDistance = Number.POSITIVE_INFINITY
  for (const room of plan.rooms) {
    const distance = pointToRoomDistance(room, point)
    if (distance < bestDistance) {
      bestDistance = distance
      best = room.id
    }
  }
  return best
}

function pointToRoomDistance(room: Room, point: Point): number {
  const dx = Math.max(room.x - point.x, 0, point.x - (room.x + room.width))
  const dy = Math.max(room.y - point.y, 0, point.y - (room.y + room.height))
  return Math.hypot(dx, dy)
}

export function smartEdgeId(stamp: string, index: number): string {
  return `smart-edge-${stamp}-${index}`
}

export function smartNodeId(stamp: string, key: string): string {
  return `smart-node-${key}-${stamp}`
}

export function createSmartEdge(fromNodeId: string, toNodeId: string, stamp: string, index: number): SmartEdge {
  return { id: smartEdgeId(stamp, index), fromNodeId, toNodeId }
}

/** 2D 智能层的屏幕空间命中：节点优先，其次连线。 */
export function hitSmartAt(
  network: SmartLogic,
  localPoint: Point,
  view: { scale: number; offsetX: number; offsetY: number },
): { kind: 'smart_node' | 'smart_edge'; id: string } | null {
  for (let index = network.nodes.length - 1; index >= 0; index -= 1) {
    const node = network.nodes[index]
    const rect = smartCardRect(node, view)
    if (
      localPoint.x >= rect.x - 4 &&
      localPoint.x <= rect.x + rect.width + 4 &&
      localPoint.y >= rect.y - 4 &&
      localPoint.y <= rect.y + rect.height + 4
    ) {
      return { kind: 'smart_node', id: node.id }
    }
  }
  for (const edge of network.edges) {
    const from = nodeById(network, edge.fromNodeId)
    const to = nodeById(network, edge.toNodeId)
    if (!from || !to) continue
    const path = orthoSmartPath(
      smartPortScreen(from, 'output', view),
      smartPortScreen(to, 'input', view),
    )
    for (let index = 1; index < path.length; index += 1) {
      const projection = projectPointToSegment(localPoint, path[index - 1], path[index])
      if (projection.distance <= 6) return { kind: 'smart_edge', id: edge.id }
    }
  }
  return null
}

export function smartCardRect(
  node: SmartNode,
  view: { scale: number; offsetX: number; offsetY: number },
): { x: number; y: number; width: number; height: number } {
  return {
    x: node.x * view.scale + view.offsetX,
    y: node.y * view.scale + view.offsetY,
    width: SMART_NODE_CARD_WIDTH,
    height: SMART_NODE_CARD_HEIGHT,
  }
}
