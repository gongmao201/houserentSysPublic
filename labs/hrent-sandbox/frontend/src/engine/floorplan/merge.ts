import type { Floorplan, Opening } from '@/types'

export interface MergeStats {
  addedFromLocal: number
  addedFromServer: number
  conflictingIds: number
  deletedFromLocal: number
  droppedOrphanOpenings: number
  clearedFurnitureRefs: number
}

export interface MergeResult {
  plan: Floorplan
  stats: MergeStats
}

export interface MergeOptions {
  /**
   * 上一次成功同步的基线。只有拿到基线，才能区分“本地删除”与
   * “服务端新增但本地从未见过”，从而生成删除墓碑。
   */
  base?: Floorplan | null
}

interface Identified {
  id: string
}

function mergeCollection<T extends Identified>(
  serverItems: T[],
  localItems: T[],
  prefer: 'local' | 'server',
  tombstones: Set<string>,
): { items: T[]; localOnly: number; serverOnly: number; conflicts: number } {
  const serverIds = new Set(serverItems.map((item) => item.id))
  const localIds = new Set(localItems.map((item) => item.id))
  const localMap = new Map(localItems.map((item) => [item.id, item]))
  const serverMap = new Map(serverItems.map((item) => [item.id, item]))

  const orderedIds = [
    ...serverItems.map((item) => item.id),
    ...localItems.filter((item) => !serverIds.has(item.id)).map((item) => item.id),
  ].filter((id) => !tombstones.has(id))

  const items = orderedIds.map((id) => {
    const fromServer = serverMap.get(id)
    const fromLocal = localMap.get(id)
    if (fromServer && fromLocal) return prefer === 'local' ? fromLocal : fromServer
    return (fromLocal ?? fromServer) as T
  })

  return {
    items,
    localOnly: localItems.filter((item) => !serverIds.has(item.id) && !tombstones.has(item.id)).length,
    serverOnly: serverItems.filter((item) => !localIds.has(item.id) && !tombstones.has(item.id)).length,
    conflicts: serverItems.filter((item) => localIds.has(item.id) && !tombstones.has(item.id)).length,
  }
}

function collectTombstones(base: Floorplan | null | undefined, local: Floorplan): Set<string> {
  const tombstones = new Set<string>()
  if (!base) return tombstones

  const collect = (baseItems: Identified[], localItems: Identified[]) => {
    const localIds = new Set(localItems.map((item) => item.id))
    for (const item of baseItems) {
      if (!localIds.has(item.id)) tombstones.add(item.id)
    }
  }

  collect(base.rooms, local.rooms)
  collect(base.walls, local.walls)
  collect(base.doors, local.doors)
  collect(base.windows, local.windows)
  collect(base.comments, local.comments)
  collect(base.furniture ?? [], local.furniture ?? [])
  collect(base.utility?.points ?? [], local.utility?.points ?? [])
  collect(base.utility?.routes ?? [], local.utility?.routes ?? [])
  collect(base.smart?.nodes ?? [], local.smart?.nodes ?? [])
  collect(base.smart?.edges ?? [], local.smart?.edges ?? [])

  // 房间删除必须级联到基线中的墙体与家具，避免服务端把它们重新带回来。
  for (const room of base.rooms) {
    if (!tombstones.has(room.id)) continue
    for (const wallId of room.wallIds) tombstones.add(wallId)
    for (const item of base.furniture ?? []) {
      if (item.roomId === room.id) tombstones.add(item.id)
    }
    for (const point of base.utility?.points ?? []) {
      if (point.roomId === room.id) tombstones.add(point.id)
    }
  }

  // 墙体删除必须级联到基线中的门窗；新墙体上的服务端新增开口
  // 会在后续 validOpenings 清理阶段按“墙体不存在”被丢弃。
  for (const wall of base.walls) {
    if (!tombstones.has(wall.id)) continue
    for (const opening of [...base.doors, ...base.windows]) {
      if (opening.wallId === wall.id) tombstones.add(opening.id)
    }
  }

  return tombstones
}

/**
 * 409 冲突时的确定性按 ID 合并：
 * - 同 ID 默认保留本地修改；
 * - 服务端新增对象吸收到本地；
 * - 基线存在而本地缺失的对象视为“本地删除”，用墓碑阻止其复活；
 * - 最后清理孤立门窗、悬空房间/墙体引用与家具引用。
 *
 * UI 必须明确告诉用户“本地优先 + 删除墓碑”，避免把自动合并伪装成无损操作。
 */
export function mergeFloorplans(
  server: Floorplan,
  local: Floorplan,
  prefer: 'local' | 'server' = 'local',
  options: MergeOptions = {},
): MergeResult {
  const tombstones = collectTombstones(options.base, local)

  const rooms = mergeCollection(server.rooms, local.rooms, prefer, tombstones)
  const wallsRaw = mergeCollection(server.walls, local.walls, prefer, tombstones)
  // 服务端可能给已删除房间补了新墙；按 roomId 再做一次墓碑过滤。
  const walls = {
    ...wallsRaw,
    items: wallsRaw.items.filter((wall) => !wall.roomId || !tombstones.has(wall.roomId)),
  }
  const doors = mergeCollection(server.doors, local.doors, prefer, tombstones)
  const windows = mergeCollection(server.windows, local.windows, prefer, tombstones)
  const comments = mergeCollection(server.comments, local.comments, prefer, tombstones)
  const furnitureRaw = mergeCollection(
    server.furniture ?? [],
    local.furniture ?? [],
    prefer,
    tombstones,
  )
  const furniture = {
    ...furnitureRaw,
    items: furnitureRaw.items.filter((item) => !item.roomId || !tombstones.has(item.roomId)),
  }
  const utilityPoints = mergeCollection(
    server.utility?.points ?? [],
    local.utility?.points ?? [],
    prefer,
    tombstones,
  )
  const utilityRoutes = mergeCollection(
    server.utility?.routes ?? [],
    local.utility?.routes ?? [],
    prefer,
    tombstones,
  )
  const smartNodes = mergeCollection(
    server.smart?.nodes ?? [],
    local.smart?.nodes ?? [],
    prefer,
    tombstones,
  )
  const smartEdges = mergeCollection(
    server.smart?.edges ?? [],
    local.smart?.edges ?? [],
    prefer,
    tombstones,
  )

  const wallIds = new Set(walls.items.map((wall) => wall.id))
  const roomIds = new Set(rooms.items.map((room) => room.id))
  const rawOpenings: Opening[] = [...doors.items, ...windows.items]
  const validOpenings = rawOpenings.filter((opening) => wallIds.has(opening.wallId))
  const openDoorIds = new Set(
    validOpenings.filter((opening) => opening.type === 'door').map((opening) => opening.id),
  )
  const openWindowIds = new Set(
    validOpenings.filter((opening) => opening.type === 'window').map((opening) => opening.id),
  )

  let clearedFurnitureRefs = 0
  const normalizedFurniture = furniture.items.map((item) => {
    const roomId = item.roomId && roomIds.has(item.roomId) ? item.roomId : null
    const wallId = item.wallId && wallIds.has(item.wallId) ? item.wallId : null
    if (roomId !== item.roomId || wallId !== item.wallId) clearedFurnitureRefs += 1
    return { ...item, roomId, wallId }
  })

  const merged: Floorplan = {
    ...server,
    name: prefer === 'local' ? local.name || server.name : server.name,
    version: server.version,
    rooms: rooms.items.map((room) => ({
      ...room,
      wallIds: room.wallIds.filter((id) => wallIds.has(id)),
    })),
    walls: walls.items,
    doors: doors.items.filter((door) => openDoorIds.has(door.id)),
    windows: windows.items.filter((window) => openWindowIds.has(window.id)),
    comments: comments.items,
    furniture: normalizedFurniture,
    utility: (() => {
      const points = utilityPoints.items.filter((point) => roomIds.has(point.roomId))
      const pointIds = new Set(points.map((point) => point.id))
      return {
        points,
        routes: utilityRoutes.items.filter(
          (route) => pointIds.has(route.fromPointId) && pointIds.has(route.toPointId),
        ),
      }
    })(),
    smart: (() => {
      const nodes = smartNodes.items.filter((node) => roomIds.has(node.roomId))
      const nodeIds = new Set(nodes.map((node) => node.id))
      return {
        nodes,
        edges: smartEdges.items.filter(
          (edge) => nodeIds.has(edge.fromNodeId) && nodeIds.has(edge.toNodeId),
        ),
      }
    })(),
    updatedAt: new Date().toISOString(),
  }

  return {
    plan: merged,
    stats: {
      addedFromLocal:
        rooms.localOnly +
        walls.localOnly +
        doors.localOnly +
        windows.localOnly +
        comments.localOnly +
        furniture.localOnly +
        utilityPoints.localOnly +
        utilityRoutes.localOnly,
      addedFromServer:
        rooms.serverOnly +
        walls.serverOnly +
        doors.serverOnly +
        windows.serverOnly +
        comments.serverOnly +
        furniture.serverOnly +
        utilityPoints.serverOnly +
        utilityRoutes.serverOnly,
      conflictingIds:
        rooms.conflicts +
        walls.conflicts +
        doors.conflicts +
        windows.conflicts +
        comments.conflicts +
        furniture.conflicts +
        utilityPoints.conflicts +
        utilityRoutes.conflicts,
      deletedFromLocal: tombstones.size,
      droppedOrphanOpenings: rawOpenings.length - validOpenings.length,
      clearedFurnitureRefs,
    },
  }
}
