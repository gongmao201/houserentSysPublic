import type { Floorplan, Furniture, Room, SpatialRuleIssue, SpatialRuleReport } from '@/types'
import {
  FURNITURE_CATALOG,
  furnitureCorners,
  furnitureSpec,
  nearestRoomId,
  resolveRoomFunction,
  ROOM_FUNCTION_LABEL,
  roomAtPoint,
  aabbIntersectionRatio,
} from './furniture'

const FURNITURE_LABEL = new Map(FURNITURE_CATALOG.map((spec) => [spec.type, spec.label]))

function issue(
  input: Omit<SpatialRuleIssue, 'objectKind'> & { objectKind?: SpatialRuleIssue['objectKind'] },
): SpatialRuleIssue {
  return { objectKind: 'furniture', ...input }
}

function pushObjectIssue(report: SpatialRuleReport, entry: SpatialRuleIssue): void {
  report.issues.push(entry)
  if (!entry.objectId) return
  const list = report.byObject[entry.objectId] ?? []
  list.push(entry)
  report.byObject[entry.objectId] = list
}

/**
 * 空间规则校验是纯函数：不依赖 Vue / Canvas / Pinia。
 * 返回的 error 代表明确违规，warning 代表优先匹配/软约束。
 * 编辑器允许保存 warning/error 方案，但会持续提示，避免“规则提示”变成不可恢复的硬阻断。
 */
export function validateSpatialRules(plan: Floorplan): SpatialRuleReport {
  const report: SpatialRuleReport = { issues: [], errorCount: 0, warningCount: 0, byObject: {} }
  const rooms = plan.rooms
  const roomById = new Map(rooms.map((room) => [room.id, room]))

  for (const room of rooms) {
    const functionType = resolveRoomFunction(room)
    if (functionType === 'other' && room.name && !/走廊|过道/.test(room.name)) {
      pushObjectIssue(
        report,
        issue({
          code: 'ROOM_FUNCTION_UNDEFINED',
          rule: 'space-function',
          severity: 'warning',
          objectId: room.id,
          objectKind: 'room',
          message: `「${room.name}」尚未标注空间功能`,
          hint: '在属性面板设置大厅/卧室/厨房/厕所/浴室后，家具规则会按功能进行匹配。',
        }),
      )
    }
  }

  const furniture = plan.furniture ?? []
  for (const item of furniture) {
    const spec = furnitureSpec(item.type)
    const label = item.name || spec.label
    const resolvedRoomId = item.roomId ?? nearestRoomId(rooms, { x: item.x, y: item.y })
    const room: Room | null = resolvedRoomId ? roomById.get(resolvedRoomId) ?? null : null
    const functionType = room ? resolveRoomFunction(room) : null

    const corners = furnitureCorners(item)
    const outsideCanvas = corners.some(
      (corner) =>
        corner.x < 0 ||
        corner.y < 0 ||
        corner.x > plan.canvas.width ||
        corner.y > plan.canvas.height,
    )
    if (outsideCanvas) {
      pushObjectIssue(
        report,
        issue({
          code: 'FURNITURE_OUT_OF_CANVAS',
          rule: 'canvas-boundary',
          severity: 'error',
          objectId: item.id,
          message: `${label}超出 ${plan.canvas.width}×${plan.canvas.height} cm 图纸边界`,
          hint: '拖动家具回到画布内部，或在属性面板修正中心坐标。',
        }),
      )
    }

    if (item.roomId && !roomById.has(item.roomId)) {
      pushObjectIssue(
        report,
        issue({
          code: 'FURNITURE_ORPHAN_ROOM',
          rule: 'room-link',
          severity: 'error',
          objectId: item.id,
          message: `${label}关联了不存在的房间`,
          hint: '重新选择所属空间，或重新放置家具。',
        }),
      )
    } else if (room && !roomAtPoint({ rooms: [room] }, { x: item.x, y: item.y })) {
      pushObjectIssue(
        report,
        issue({
          code: 'FURNITURE_CENTER_OUTSIDE_ROOM',
          rule: 'room-boundary',
          severity: 'warning',
          objectId: item.id,
          message: `${label}中心点不在「${room.name}」内`,
          hint: '家具中心点应位于所属空间内，贴墙摆放可保留少量边界余量。',
        }),
      )
    }

    if (item.type === 'stove' && functionType !== 'kitchen') {
      pushObjectIssue(
        report,
        issue({
          code: 'STOVE_OUTSIDE_KITCHEN',
          rule: 'stove-room',
          severity: 'error',
          objectId: item.id,
          message: `灶台位于「${room?.name ?? '未关联空间'}」，但该空间不是厨房`,
          hint: '把房间功能设置为「厨房」，或将灶台移入厨房区域。',
        }),
      )
    } else if (['sink', 'toilet', 'shower'].includes(item.type)) {
      if (functionType !== 'bathroom' && functionType !== 'toilet') {
        pushObjectIssue(
          report,
          issue({
            code: 'BATH_FIXTURE_ROOM_MISMATCH',
            rule: 'bath-fixture-room',
            severity: 'warning',
            objectId: item.id,
            message: `${label}位于「${room?.name ?? '未关联空间'}」，不是厕所或浴室`,
            hint: '卫浴设施优先匹配厕所/浴室。开放厨房的洗手台可忽略此提示。',
          }),
        )
      }
    } else if (spec.allowedRoomFunctions.length && functionType && !spec.allowedRoomFunctions.includes(functionType)) {
      const allowedLabels = spec.allowedRoomFunctions.map((type) => ROOM_FUNCTION_LABEL[type]).join(' / ')
      pushObjectIssue(
        report,
        issue({
          code: 'FURNITURE_ROOM_FUNCTION_MISMATCH',
          rule: 'furniture-room-function',
          severity: 'warning',
          objectId: item.id,
          message: `${label}不建议放在${ROOM_FUNCTION_LABEL[functionType]}`,
          hint: `建议空间：${allowedLabels}。`,
        }),
      )
    }

    if (!item.roomId && !room) {
      pushObjectIssue(
        report,
        issue({
          code: 'FURNITURE_UNASSIGNED_ROOM',
          rule: 'room-link',
          severity: 'warning',
          objectId: item.id,
          message: `${label}尚未关联房间`,
          hint: '在家具属性中选择所属空间，3D 房间灯控与采光统计才能关联。',
        }),
      )
    }

    if (item.wallId && !plan.walls.some((wall) => wall.id === item.wallId)) {
      pushObjectIssue(
        report,
        issue({
          code: 'FURNITURE_ORPHAN_WALL',
          rule: 'wall-link',
          severity: 'warning',
          objectId: item.id,
          message: `${label}关联的墙体已不存在`,
          hint: '重新吸附最近墙体，或清空墙体关联。',
        }),
      )
    }
  }

  // 严重重叠：墙体挂载的电视/洗手台等不与地面家具做硬性重叠判断。
  for (let i = 0; i < furniture.length; i += 1) {
    for (let j = i + 1; j < furniture.length; j += 1) {
      const first = furniture[i]
      const second = furniture[j]
      if (!overlapApplies(first, second)) continue
      const ratio = aabbIntersectionRatio(first, second)
      if (ratio >= 0.45) {
        const labelA = first.name || FURNITURE_LABEL.get(first.type) || first.type
        const labelB = second.name || FURNITURE_LABEL.get(second.type) || second.type
        pushObjectIssue(
          report,
          issue({
            code: 'FURNITURE_SEVERE_OVERLAP',
            rule: 'furniture-overlap',
            severity: 'error',
            objectId: first.id,
            message: `${labelA}与${labelB}严重重叠（${Math.round(ratio * 100)}%）`,
            hint: '移动其中一件家具；网格吸附下可用 50 cm 步进快速对齐。',
          }),
        )
      } else if (ratio >= 0.15) {
        pushObjectIssue(
          report,
          issue({
            code: 'FURNITURE_SOFT_OVERLAP',
            rule: 'furniture-overlap',
            severity: 'warning',
            objectId: second.id,
            message: `${second.name || second.type}与${first.name || first.type}存在局部重叠`,
            hint: '确认是否为允许的贴靠或叠放关系。',
          }),
        )
      }
    }
  }

  report.errorCount = report.issues.filter((entry) => entry.severity === 'error').length
  report.warningCount = report.issues.filter((entry) => entry.severity === 'warning').length
  return report
}

function overlapApplies(first: Furniture, second: Furniture): boolean {
  const a = furnitureSpec(first.type)
  const b = furnitureSpec(second.type)
  if (a.mount === 'wall' || b.mount === 'wall') return false
  return true
}

export function ruleIssuesForObject(report: SpatialRuleReport, objectId: string): SpatialRuleIssue[] {
  return report.byObject[objectId] ?? []
}

export function formatRuleSummary(report: SpatialRuleReport): string {
  if (!report.issues.length) return '空间规则全部通过'
  if (report.errorCount) return `${report.errorCount} 项规则错误 · ${report.warningCount} 项提醒`
  return `${report.warningCount} 项空间提醒`
}
