import type {
  Floorplan,
  Point,
  SmartEdge,
  SmartLogic,
  SmartNode,
  SmartNodeSubtype,
  UtilityNetwork,
  UtilityPoint,
  UtilityRoute,
  UtilityStatus,
} from '@/types'

export const FLOORPLAN_SCHEMA_VERSION = 5
const LEGACY_SCHEMA_VERSIONS = new Set([0, 1, 2, 3, 4])

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function normalizePath(raw: unknown): Point[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(isRecord)
    .map((point) => ({ x: Number(point.x), y: Number(point.y) }))
    .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
}

function normalizePoint(raw: unknown): UtilityPoint | null {
  if (!isRecord(raw)) return null
  if (
    raw.kind !== 'water_in' &&
    raw.kind !== 'water_out' &&
    raw.kind !== 'electric' &&
    raw.kind !== 'gas'
  ) {
    return null
  }
  const x = Number(raw.x)
  const y = Number(raw.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return {
    id: String(raw.id ?? ''),
    kind: raw.kind,
    roomId: String(raw.roomId ?? ''),
    x,
    y,
    rotation: Number.isFinite(Number(raw.rotation)) ? Number(raw.rotation) : 0,
    label: String(raw.label ?? ''),
  }
}

function normalizeRoute(raw: unknown): UtilityRoute | null {
  if (!isRecord(raw)) return null
  if (raw.kind !== 'water' && raw.kind !== 'drain' && raw.kind !== 'electric' && raw.kind !== 'gas') {
    return null
  }
  const path = normalizePath(raw.path)
  if (path.length < 2) return null
  const status: UtilityStatus =
    raw.status === 'LEAK' || raw.status === 'BROKEN' ? raw.status : 'OK'
  return {
    id: String(raw.id ?? ''),
    kind: raw.kind,
    fromPointId: String(raw.fromPointId ?? ''),
    toPointId: String(raw.toPointId ?? ''),
    path,
    status,
  }
}

/** Missing or malformed utility data is treated as a pre-utility schema. */
export function normalizeUtilityNetwork(raw: unknown): UtilityNetwork {
  if (!isRecord(raw)) return { points: [], routes: [] }
  const points = Array.isArray(raw.points)
    ? raw.points.map(normalizePoint).filter((point): point is UtilityPoint => Boolean(point?.id))
    : []
  const routes = Array.isArray(raw.routes)
    ? raw.routes.map(normalizeRoute).filter((route): route is UtilityRoute => Boolean(route?.id))
    : []
  const pointIds = new Set(points.map((point) => point.id))
  return {
    points,
    routes: routes.filter((route) => pointIds.has(route.fromPointId) && pointIds.has(route.toPointId)),
  }
}

function normalizeSmartNode(raw: unknown): SmartNode | null {
  if (!isRecord(raw)) return null
  const type = raw.type
  if (type !== 'sensor' && type !== 'logic' && type !== 'actuator') return null
  const subtype = raw.subtype
  if (!SMART_SUBTYPE_SET.has(subtype as SmartNodeSubtype)) return null
  const x = Number(raw.x)
  const y = Number(raw.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  const config = isRecord(raw.config) ? (raw.config as SmartNode['config']) : {}
  return {
    id: String(raw.id ?? ''),
    type,
    subtype: subtype as SmartNodeSubtype,
    roomId: String(raw.roomId ?? ''),
    x,
    y,
    config,
  }
}

const SMART_SUBTYPES = [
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
] as const
const SMART_SUBTYPE_SET = new Set<string>(SMART_SUBTYPES)

/** 缺 smart 的旧 v5 数据按空网络处理，节点/连线坏一条只丢该条。 */
export function normalizeSmartLogic(raw: unknown): SmartLogic {
  if (!isRecord(raw)) return { nodes: [], edges: [] }
  const nodes = Array.isArray(raw.nodes)
    ? raw.nodes.map(normalizeSmartNode).filter((node): node is SmartNode => Boolean(node?.id))
    : []
  const nodeIds = new Set(nodes.map((node) => node.id))
  const edgesRaw = Array.isArray(raw.edges) ? raw.edges : []
  const edges: SmartEdge[] = edgesRaw
    .filter(isRecord)
    .map((edge) => ({
      id: String(edge.id ?? ''),
      fromNodeId: String(edge.fromNodeId ?? ''),
      toNodeId: String(edge.toNodeId ?? ''),
    }))
    .filter(
      (edge) =>
        Boolean(edge.id) &&
        nodeIds.has(edge.fromNodeId) &&
        nodeIds.has(edge.toNodeId) &&
        edge.fromNodeId !== edge.toNodeId,
    )
  return { nodes, edges }
}

/**
 * v4（以及真实原型历史里的 v1）→ v5：补齐 utility 与 smart 空网络，不改动
 * 任何既有房间、墙体、家具或版本号。大于 v5 的未知缓存不猜测，直接拒绝。
 */
export function migrateFloorplan(raw: Floorplan | Record<string, unknown>): Floorplan {
  if (!isRecord(raw)) throw new Error('户型数据不是对象')
  const schemaVersion = Number(raw.schemaVersion)
  if (!LEGACY_SCHEMA_VERSIONS.has(schemaVersion) && schemaVersion !== FLOORPLAN_SCHEMA_VERSION) {
    throw new Error(`不支持的 schemaVersion=${schemaVersion}`)
  }
  const plan = raw as unknown as Floorplan
  return {
    ...plan,
    schemaVersion: FLOORPLAN_SCHEMA_VERSION,
    rooms: Array.isArray(plan.rooms) ? plan.rooms : [],
    walls: Array.isArray(plan.walls) ? plan.walls : [],
    doors: Array.isArray(plan.doors) ? plan.doors : [],
    windows: Array.isArray(plan.windows) ? plan.windows : [],
    comments: Array.isArray(plan.comments) ? plan.comments : [],
    furniture: Array.isArray(plan.furniture) ? plan.furniture : [],
    utility: normalizeUtilityNetwork((raw as Record<string, unknown>).utility),
    smart: normalizeSmartLogic((raw as Record<string, unknown>).smart),
  }
}

/** 旧缓存入口：无法识别的 schema 返回 null，调用方应丢弃而不是继续渲染。 */
export function migrateFloorplanCache(raw: unknown): Floorplan | null {
  try {
    if (!isRecord(raw)) return null
    return migrateFloorplan(raw)
  } catch {
    return null
  }
}
