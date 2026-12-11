import type { Floorplan, Opening, ValidationIssue } from '@/types'
import { clampOpeningOffset, openingsOverlap, wallLength } from './geometry'
import { furnitureAABB } from './furniture'
import { FLOORPLAN_SCHEMA_VERSION } from './migrate'
import { validateSmartNetwork } from './smart'

export function validateFloorplan(plan: Floorplan): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const ids = new Set<string>()

  const registerId = (id: string, kind: string) => {
    if (!id) {
      issues.push({ code: 'MISSING_ID', message: `${kind}缺少稳定 ID` })
      return
    }
    if (ids.has(id)) {
      issues.push({ code: 'DUPLICATE_ID', message: `对象 ID 重复：${id}`, objectId: id })
    }
    ids.add(id)
  }

  if (plan.schemaVersion !== FLOORPLAN_SCHEMA_VERSION) {
    issues.push({
      code: 'SCHEMA_VERSION',
      message: `仅支持 schemaVersion = ${FLOORPLAN_SCHEMA_VERSION} 的户型数据`,
    })
  }
  if (!plan.id) issues.push({ code: 'LAYOUT_ID_REQUIRED', message: '户型缺少 layoutId' })
  if (!plan.name.trim()) issues.push({ code: 'LAYOUT_NAME_REQUIRED', message: '户型名称不能为空' })
  if (plan.canvas.width <= 0 || plan.canvas.height <= 0) {
    issues.push({ code: 'CANVAS_INVALID', message: '画布尺寸必须大于 0' })
  }
  if (plan.canvas.snap <= 0) {
    issues.push({ code: 'SNAP_INVALID', message: '网格吸附值必须大于 0' })
  }

  for (const room of plan.rooms) {
    registerId(room.id, '房间')
    if (room.width <= 0 || room.height <= 0) {
      issues.push({ code: 'ROOM_SIZE', message: `房间「${room.name}」尺寸无效`, objectId: room.id })
    }
    if (room.x < 0 || room.y < 0 || room.x + room.width > plan.canvas.width || room.y + room.height > plan.canvas.height) {
      issues.push({ code: 'ROOM_OUT_OF_BOUNDS', message: `房间「${room.name}」超出图纸边界`, objectId: room.id })
    }
    for (const wallId of room.wallIds) {
      if (!plan.walls.some((wall) => wall.id === wallId)) {
        issues.push({
          code: 'ROOM_WALL_MISSING',
          message: `房间「${room.name}」引用了不存在的墙体 ${wallId}`,
          objectId: room.id,
        })
      }
    }
  }

  for (const wall of plan.walls) {
    registerId(wall.id, '墙体')
    const length = wallLength(wall)
    if (length < 1) {
      issues.push({ code: 'WALL_ZERO_LENGTH', message: '存在零长度墙体', objectId: wall.id })
    }
    if (wall.thickness <= 0) {
      issues.push({ code: 'WALL_THICKNESS', message: '墙体厚度必须大于 0', objectId: wall.id })
    }
  }

  const openings: Opening[] = [...plan.doors, ...plan.windows]
  for (const door of plan.doors) registerId(door.id, '门')
  for (const window of plan.windows) registerId(window.id, '窗')
  for (const comment of plan.comments) registerId(comment.id, '留言')

  for (const furniture of plan.furniture ?? []) {
    registerId(furniture.id, '家具')
    if (!Number.isFinite(furniture.x) || !Number.isFinite(furniture.y)) {
      issues.push({
        code: 'FURNITURE_POSITION',
        message: `家具「${furniture.name}」坐标必须是有限数字`,
        objectId: furniture.id,
      })
    }
    if (
      !Number.isFinite(furniture.width) ||
      !Number.isFinite(furniture.height) ||
      furniture.width < 20 ||
      furniture.height < 20
    ) {
      issues.push({
        code: 'FURNITURE_SIZE',
        message: `家具「${furniture.name}」尺寸至少为 20×20 cm`,
        objectId: furniture.id,
      })
    }
    if (!Number.isFinite(furniture.rotation) || furniture.rotation < 0 || furniture.rotation >= 360) {
      issues.push({
        code: 'FURNITURE_ROTATION',
        message: `家具「${furniture.name}」旋转角度应在 0–359°`,
        objectId: furniture.id,
      })
    }
    if (Number.isFinite(furniture.x) && Number.isFinite(furniture.y) && Number.isFinite(furniture.width) && Number.isFinite(furniture.height)) {
      const box = furnitureAABB(furniture)
      if (
        box.x < -0.01 ||
        box.y < -0.01 ||
        box.x + box.width > plan.canvas.width + 0.01 ||
        box.y + box.height > plan.canvas.height + 0.01
      ) {
        issues.push({
          code: 'FURNITURE_OUT_OF_BOUNDS',
          message: `家具「${furniture.name}」旋转后超出图纸边界`,
          objectId: furniture.id,
        })
      }
    }
    if (furniture.roomId && !plan.rooms.some((room) => room.id === furniture.roomId)) {
      issues.push({
        code: 'FURNITURE_ROOM_MISSING',
        message: `家具「${furniture.name}」关联了不存在的房间`,
        objectId: furniture.id,
      })
    }
    if (furniture.wallId && !plan.walls.some((wall) => wall.id === furniture.wallId)) {
      issues.push({
        code: 'FURNITURE_WALL_MISSING',
        message: `家具「${furniture.name}」关联了不存在的墙体`,
        objectId: furniture.id,
      })
    }
  }

  for (const point of plan.utility.points) {
    registerId(point.id, '管线点位')
    if (!plan.rooms.some((room) => room.id === point.roomId)) {
      issues.push({
        code: 'UTILITY_ROOM_MISSING',
        message: `管线点位「${point.label || point.kind}」关联了不存在的房间`,
        objectId: point.id,
      })
    }
    if (
      point.x < 0 ||
      point.y < 0 ||
      point.x > plan.canvas.width ||
      point.y > plan.canvas.height
    ) {
      issues.push({
        code: 'UTILITY_OUT_OF_BOUNDS',
        message: `管线点位「${point.label || point.kind}」超出图纸边界`,
        objectId: point.id,
      })
    }
  }
  const utilityPointIds = new Set(plan.utility.points.map((point) => point.id))
  for (const route of plan.utility.routes) {
    registerId(route.id, '管线')
    if (route.path.length < 2 || route.path.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
      issues.push({ code: 'UTILITY_PATH', message: '管线路径至少需要两个有效点', objectId: route.id })
    }
    if (!utilityPointIds.has(route.fromPointId) || !utilityPointIds.has(route.toPointId)) {
      issues.push({
        code: 'UTILITY_ENDPOINT_MISSING',
        message: '管线两端必须连接存在的点位',
        objectId: route.id,
      })
    }
  }

  for (const node of plan.smart.nodes) {
    registerId(node.id, '智能节点')
    if (!plan.rooms.some((room) => room.id === node.roomId)) {
      issues.push({
        code: 'SMART_ROOM_MISSING',
        message: `智能节点「${node.config?.label || node.subtype}」关联了不存在的房间`,
        objectId: node.id,
      })
    }
    if (node.x < 0 || node.y < 0 || node.x > plan.canvas.width || node.y > plan.canvas.height) {
      issues.push({
        code: 'SMART_OUT_OF_BOUNDS',
        message: `智能节点「${node.config?.label || node.subtype}」超出图纸边界`,
        objectId: node.id,
      })
    }
  }
  for (const edge of plan.smart.edges) registerId(edge.id, '智能连线')
  for (const issue of validateSmartNetwork(plan.smart)) {
    issues.push({
      code: issue.code,
      message: issue.message,
      objectId: issue.objectId,
    })
  }

  for (const opening of openings) {
    const wall = plan.walls.find((candidate) => candidate.id === opening.wallId)
    if (!wall) {
      issues.push({
        code: 'OPENING_WALL_MISSING',
        message: `${opening.type === 'door' ? '门' : '窗'}必须依附在有效墙体上`,
        objectId: opening.id,
      })
      continue
    }
    const length = wallLength(wall)
    if (opening.width <= 0 || opening.width > length) {
      issues.push({ code: 'OPENING_WIDTH', message: '开口宽度必须大于 0 且不超过墙体长度', objectId: opening.id })
      continue
    }
    const expected = clampOpeningOffset(opening.offset, length, opening.width)
    if (Math.abs(expected - opening.offset) > 0.6) {
      issues.push({
        code: 'OPENING_OUT_OF_RANGE',
        message: '门窗中心超出墙体有效区间',
        objectId: opening.id,
      })
    }
    if (opening.type === 'window' && (opening.sillHeight < 0 || opening.sillHeight > 220)) {
      issues.push({ code: 'WINDOW_SILL', message: '窗台高度应在 0–220 cm 之间', objectId: opening.id })
    }
  }

  for (let index = 0; index < openings.length; index += 1) {
    for (let other = index + 1; other < openings.length; other += 1) {
      if (openingsOverlap(openings[index], openings[other], 0)) {
        issues.push({
          code: 'OPENING_OVERLAP',
          message: '同一面墙上存在重叠的门窗',
          objectId: openings[index].id,
        })
      }
    }
  }

  return issues
}

export function assertValidFloorplan(plan: Floorplan): void {
  const issues = validateFloorplan(plan)
  if (issues.length) {
    const error = new Error(issues[0].message) as Error & { issues: ValidationIssue[] }
    error.issues = issues
    throw error
  }
}
