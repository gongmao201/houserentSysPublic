/**
 * 户型 JSON 纯逻辑模型（不依赖 wx / canvas，便于 Node 侧单测）。
 * 坐标单位统一 cm；grid.snap=50 即 0.5m 吸附。
 */
const SNAP = 50
const BOUNDS = [0, 0, 2000, 2000]
const DEFAULT_WALL_THICKNESS = 24
const DEFAULT_WALL_HEIGHT = 280

let seq = 0
function newId(prefix) {
  seq += 1
  return `${prefix}_${Date.now().toString(36)}_${seq.toString(36)}`
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function snap(value) {
  const n = Number(value) || 0
  return Math.round(n / SNAP) * SNAP
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function emptyLayout() {
  return {
    version: 1,
    grid: { unit: 'cm', snap: SNAP, bounds: BOUNDS.slice() },
    walls: [],
    doors: [],
    windows: [],
    rooms: [],
    comments: []
  }
}

function wallLength(wall) {
  if (!wall || !wall.from || !wall.to) return 0
  return Math.hypot(wall.to[0] - wall.from[0], wall.to[1] - wall.from[1])
}

function findWall(layout, wallId) {
  return ((layout && layout.walls) || []).find((w) => w.id === wallId) || null
}

function pointOnWall(wall, offset) {
  const length = wallLength(wall)
  if (!length) return [wall.from[0], wall.from[1]]
  const t = clamp(Number(offset) || 0, 0, length) / length
  return [
    wall.from[0] + (wall.to[0] - wall.from[0]) * t,
    wall.from[1] + (wall.to[1] - wall.from[1]) * t
  ]
}

function projectOffset(wall, point) {
  const dx = wall.to[0] - wall.from[0]
  const dy = wall.to[1] - wall.from[1]
  const len2 = dx * dx + dy * dy
  if (!len2) return 0
  const t = ((point[0] - wall.from[0]) * dx + (point[1] - wall.from[1]) * dy) / len2
  return clamp(t, 0, 1) * Math.sqrt(len2)
}

/** 拖拽矩形 -> 四条墙 + 一个房间；坐标先吸附再校验。 */
function createRoom(layout, ax, ay, bx, by, name) {
  const next = clone(layout || emptyLayout())
  const x1 = clamp(snap(Math.min(ax, bx)), BOUNDS[0], BOUNDS[2])
  const y1 = clamp(snap(Math.min(ay, by)), BOUNDS[1], BOUNDS[3])
  const x2 = clamp(snap(Math.max(ax, bx)), BOUNDS[0], BOUNDS[2])
  const y2 = clamp(snap(Math.max(ay, by)), BOUNDS[1], BOUNDS[3])
  if (x2 - x1 < SNAP || y2 - y1 < SNAP) {
    return { layout: next, error: '房间至少 0.5m × 0.5m' }
  }

  const wallIds = [newId('w'), newId('w'), newId('w'), newId('w')]
  const wall = (id, from, to) => ({
    id,
    from: from.slice(),
    to: to.slice(),
    thickness: DEFAULT_WALL_THICKNESS,
    height: DEFAULT_WALL_HEIGHT
  })
  next.walls.push(
    wall(wallIds[0], [x1, y1], [x2, y1]),
    wall(wallIds[1], [x2, y1], [x2, y2]),
    wall(wallIds[2], [x2, y2], [x1, y2]),
    wall(wallIds[3], [x1, y2], [x1, y1])
  )
  const roomId = newId('r')
  next.rooms.push({
    id: roomId,
    name: name || `房间${next.rooms.length + 1}`,
    polygon: [[x1, y1], [x2, y1], [x2, y2], [x1, y2]],
    floor: 'wood-01'
  })
  return { layout: next, roomId, wallIds }
}

/** 在墙上放门/窗；offset 是洞口起点沿墙距离，宽度限定 90/120cm。 */
function addOpening(layout, wallId, type, offset, width) {
  const next = clone(layout)
  const wall = findWall(next, wallId)
  if (!wall) return { layout: next, error: '请先选中一面墙' }

  const length = wallLength(wall)
  let openingWidth = Number(width)
  if (openingWidth !== 90 && openingWidth !== 120) {
    openingWidth = type === 'door' ? 90 : 120
  }
  if (length < openingWidth) {
    return { layout: next, error: '墙段太短，放不下该门窗' }
  }
  const maxOffset = Math.max(0, length - openingWidth)
  const safeOffset = clamp(snap(Number(offset) || 0), 0, maxOffset)
  const id = newId(type === 'door' ? 'd' : 'win')
  if (type === 'door') {
    next.doors.push({
      id,
      wallId,
      offset: safeOffset,
      width: openingWidth,
      height: 210,
      swing: 'left'
    })
  } else {
    next.windows.push({
      id,
      wallId,
      offset: safeOffset,
      width: openingWidth,
      height: 150,
      sill: 90
    })
  }
  return { layout: next, id }
}

/** 点选删除；删墙时级联删除墙上所有门窗。 */
function deleteEntity(layout, type, id) {
  const next = clone(layout)
  if (type === 'wall') {
    next.walls = next.walls.filter((w) => w.id !== id)
    next.doors = next.doors.filter((d) => d.wallId !== id)
    next.windows = next.windows.filter((w) => w.wallId !== id)
  } else if (type === 'door') {
    next.doors = next.doors.filter((d) => d.id !== id)
  } else if (type === 'window') {
    next.windows = next.windows.filter((w) => w.id !== id)
  } else if (type === 'room') {
    next.rooms = next.rooms.filter((r) => r.id !== id)
  } else if (type === 'comment') {
    next.comments = next.comments.filter((c) => c.id !== id)
  }
  return next
}

function pointSegmentDistance(point, a, b) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy
  if (!len2) return Math.hypot(point[0] - a[0], point[1] - a[1])
  const t = clamp(((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / len2, 0, 1)
  return Math.hypot(point[0] - (a[0] + t * dx), point[1] - (a[1] + t * dy))
}

function pointInPolygon(point, polygon) {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0]
    const yi = polygon[i][1]
    const xj = polygon[j][0]
    const yj = polygon[j][1]
    const intersect = ((yi > point[1]) !== (yj > point[1])) &&
      (point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi)
    if (intersect) inside = !inside
  }
  return inside
}

/** 命中优先级：comment > door/window > wall > room。 */
function hitTest(layout, point, tolerance) {
  if (!layout) return null
  const tol = Math.max(Number(tolerance) || 12, 6)
  for (const c of layout.comments || []) {
    if (Math.hypot(point[0] - c.position[0], point[1] - c.position[1]) <= tol * 1.2) {
      return { type: 'comment', id: c.id, ref: c }
    }
  }
  for (const type of ['door', 'window']) {
    for (const item of layout[type + 's'] || []) {
      const wall = findWall(layout, item.wallId)
      if (!wall) continue
      const center = pointOnWall(wall, item.offset + item.width / 2)
      if (Math.hypot(point[0] - center[0], point[1] - center[1]) <= tol * 1.5) {
        return { type, id: item.id, ref: item, wallId: wall.id }
      }
    }
  }
  for (const wall of layout.walls || []) {
    if (pointSegmentDistance(point, wall.from, wall.to) <= tol) {
      return { type: 'wall', id: wall.id, ref: wall }
    }
  }
  for (const room of layout.rooms || []) {
    if (room.polygon && pointInPolygon(point, room.polygon)) {
      return { type: 'room', id: room.id, ref: room }
    }
  }
  return null
}

/** 固定容量快照历史；push 相同的 layout 不产生新步骤。 */
class LayoutHistory {
  constructor(initial, limit) {
    this.limit = Math.max(2, Number(limit) || 60)
    this.stack = [clone(initial || emptyLayout())]
    this.index = 0
  }

  current() {
    return clone(this.stack[this.index])
  }

  push(layout) {
    const next = clone(layout)
    if (JSON.stringify(next) === JSON.stringify(this.stack[this.index])) return false
    this.stack = this.stack.slice(0, this.index + 1)
    this.stack.push(next)
    if (this.stack.length > this.limit) this.stack.shift()
    this.index = this.stack.length - 1
    return true
  }

  undo() {
    if (this.index <= 0) return null
    this.index -= 1
    return this.current()
  }

  redo() {
    if (this.index >= this.stack.length - 1) return null
    this.index += 1
    return this.current()
  }

  canUndo() {
    return this.index > 0
  }

  canRedo() {
    return this.index < this.stack.length - 1
  }
}

module.exports = {
  SNAP,
  BOUNDS,
  emptyLayout,
  clone,
  snap,
  clamp,
  newId,
  wallLength,
  findWall,
  pointOnWall,
  projectOffset,
  createRoom,
  addOpening,
  deleteEntity,
  hitTest,
  pointSegmentDistance,
  pointInPolygon,
  LayoutHistory
}
