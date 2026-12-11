import type {
  Door,
  Floorplan,
  Furniture,
  FurnitureType,
  ObjectRef,
  Opening,
  Point,
  UnderlayImage,
  Wall,
  WallCandidate,
  WindowOpening,
} from '@/types'
import { commentRect } from './hitTest'
import {
  clamp,
  formatMeters,
  openingSpan,
  pointAtWallOffset,
  roomAreaM2,
  wallAngle,
  wallLength,
  wallNormal,
  wallUnit,
} from './geometry'
import { furnitureSpec, normalizeRotation, resolveRoomFunction, ROOM_FUNCTION_LABEL } from './furniture'
import {
  orthoSmartPath,
  smartCardRect,
  smartNodeLabel,
  smartPortScreen,
  SMART_NODE_CARD_HEIGHT,
  SMART_NODE_CARD_WIDTH,
  SMART_NODE_META,
} from './smart'

export interface ViewTransform {
  scale: number
  offsetX: number
  offsetY: number
}

export interface CanvasSize {
  width: number
  height: number
}

export type DraftTone = 'good' | 'warn' | 'bad'

export type EditorDraft =
  | { kind: 'room'; start: Point; end: Point; snapped?: boolean }
  | { kind: 'wall'; start: Point; end: Point }
  | { kind: 'opening'; type: 'door' | 'window'; wallId: string; offset: number; width: number }
  | {
      kind: 'furniture'
      type: FurnitureType
      point: Point
      rotation: number
      advice?: { tone: DraftTone; pill: string }
    }
  | { kind: 'comment'; point: Point }

export interface RenderOptions {
  width: number
  height: number
  dpr: number
  layout: Floorplan
  view: ViewTransform
  hover: ObjectRef | null
  selected: ObjectRef | null
  selection?: ObjectRef[]
  selectionCollision?: boolean
  selectionOrigin?: { x: number; y: number; width: number; height: number } | null
  marquee?: { start: Point; end: Point } | null
  blueprintGhost?:
    | { x: number; y: number; width: number; height: number; label: string; collision?: boolean }
    | null
  draft: EditorDraft | null
  roomBadges?: Record<string, { label: string; tone: 'danger' | 'amber' | 'blue' | 'sage' | 'neutral' }>
  underlay?: UnderlayImage | null
  onUnderlayReady?: () => void
  underlayCalibration?: Point[]
  wallCandidates?: WallCandidate[]
  smartValues?: Record<string, boolean>
  smartPreview?: {
    fromNodeId: string
    point: Point
    kind: 'valid' | 'cycle' | 'invalid'
  } | null
  smartCycleNodeIds?: string[]
}

interface Bounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

const TONE_COLORS: Record<DraftTone, { fill: string; stroke: string; text: string }> = {
  good: { fill: 'rgba(63, 122, 85, 0.18)', stroke: '#3F7A55', text: '#2C5B3D' },
  warn: { fill: 'rgba(201, 130, 42, 0.18)', stroke: '#C9822A', text: '#8A5311' },
  bad: { fill: 'rgba(194, 75, 63, 0.2)', stroke: '#C24B3F', text: '#9C3327' },
}

/** 家具正面小箭头，放在正面边缘内侧，帮助一眼看出朝向。 */
function drawFrontMarker(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  active: boolean,
): void {
  const size = Math.max(3, Math.min(9, Math.min(w, h) * 0.22))
  ctx.beginPath()
  ctx.moveTo(0, h / 2 - 2)
  ctx.lineTo(-size, h / 2 - 2 - size * 1.2)
  ctx.lineTo(size, h / 2 - 2 - size * 1.2)
  ctx.closePath()
  ctx.fillStyle = active ? COLORS.selected : 'rgba(42, 53, 46, 0.32)'
  ctx.fill()
}

function drawFrontWedge(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scale: number,
  tone: DraftTone,
): void {
  const reach = Math.max(46, h / 2 + 64 * scale)
  const spread = Math.max(16, Math.min(w * 0.42, reach * 0.34))
  const palette = TONE_COLORS[tone]
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(0, h / 2 - 3)
  ctx.lineTo(-spread, h / 2 + reach)
  ctx.lineTo(spread, h / 2 + reach)
  ctx.closePath()
  ctx.fillStyle = palette.fill
  ctx.fill()
  ctx.strokeStyle = palette.stroke
  ctx.globalAlpha = 0.55
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.restore()
}


const COLORS = {
  paper: '#F6F3EA',
  gridMinor: 'rgba(44, 59, 51, 0.055)',
  gridMajor: 'rgba(44, 59, 51, 0.12)',
  wall: '#2E3B35',
  wallHover: '#53665C',
  accent: '#E7613F',
  accentSoft: 'rgba(231, 97, 63, 0.14)',
  door: '#B95838',
  window: '#4F7E88',
  windowFill: 'rgba(129, 187, 198, 0.32)',
  ink: '#243129',
  muted: '#7C7D70',
  selected: '#E7613F',
  roomLabel: 'rgba(255, 253, 247, 0.78)',
}

export function worldToScreen(point: Point, view: ViewTransform): Point {
  return {
    x: point.x * view.scale + view.offsetX,
    y: point.y * view.scale + view.offsetY,
  }
}

export function screenToWorld(point: Point, view: ViewTransform): Point {
  return {
    x: (point.x - view.offsetX) / view.scale,
    y: (point.y - view.offsetY) / view.scale,
  }
}

export function getDrawingBounds(plan: Floorplan): Bounds {
  const values: Bounds = {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  }
  const add = (x: number, y: number) => {
    values.minX = Math.min(values.minX, x)
    values.minY = Math.min(values.minY, y)
    values.maxX = Math.max(values.maxX, x)
    values.maxY = Math.max(values.maxY, y)
  }
  for (const room of plan.rooms) {
    add(room.x, room.y)
    add(room.x + room.width, room.y + room.height)
  }
  for (const wall of plan.walls) {
    add(wall.start.x, wall.start.y)
    add(wall.end.x, wall.end.y)
  }
  if (!Number.isFinite(values.minX)) {
    return { minX: 0, minY: 0, maxX: plan.canvas.width, maxY: plan.canvas.height }
  }
  return values
}

export function getContentBounds(plan: Floorplan): Bounds {
  const values = getDrawingBounds(plan)
  for (const comment of plan.comments) {
    const rect = commentRect(comment)
    values.minX = Math.min(values.minX, comment.position.x - 8)
    values.minY = Math.min(values.minY, rect.y)
    values.maxX = Math.max(values.maxX, rect.x + rect.width)
    values.maxY = Math.max(values.maxY, rect.y + rect.height)
  }
  return values
}

export function fitView(plan: Floorplan, width: number, height: number, padding = 58): ViewTransform {
  const bounds = getContentBounds(plan)
  const contentWidth = Math.max(100, bounds.maxX - bounds.minX)
  const contentHeight = Math.max(100, bounds.maxY - bounds.minY)
  const scale = clamp(
    Math.min((width - padding * 2) / contentWidth, (height - padding * 2) / contentHeight),
    0.12,
    2.4,
  )
  return {
    scale,
    offsetX: width / 2 - ((bounds.minX + bounds.maxX) / 2) * scale,
    offsetY: height / 2 - ((bounds.minY + bounds.maxY) / 2) * scale,
  }
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

function drawPillLabel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  options: { background?: string; color?: string; fontSize?: number; paddingX?: number; bold?: boolean } = {},
): { width: number; height: number } {
  const fontSize = options.fontSize ?? 10
  const paddingX = options.paddingX ?? 8
  ctx.font = `${options.bold ? 600 : 500} ${fontSize}px "PingFang SC", "Microsoft YaHei", sans-serif`
  const textWidth = ctx.measureText(text).width
  const width = textWidth + paddingX * 2
  const height = fontSize + 10
  roundRectPath(ctx, x, y, width, height, 7)
  ctx.fillStyle = options.background ?? 'rgba(27, 39, 33, 0.86)'
  ctx.fill()
  ctx.fillStyle = options.color ?? '#FFF9EE'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + paddingX, y + height / 2 + 0.5)
  return { width, height }
}

function drawUnderlayCalibration(
  ctx: CanvasRenderingContext2D,
  view: ViewTransform,
  points: Point[],
): void {
  if (!points.length) return
  const screen = points.map((point) => worldToScreen(point, view))
  ctx.save()
  ctx.lineWidth = 1.6
  ctx.strokeStyle = '#D89A35'
  ctx.fillStyle = '#FFF4D6'
  if (screen.length === 2) {
    ctx.setLineDash([6, 4])
    ctx.beginPath()
    ctx.moveTo(screen[0].x, screen[0].y)
    ctx.lineTo(screen[1].x, screen[1].y)
    ctx.stroke()
    ctx.setLineDash([])
    const mid = { x: (screen[0].x + screen[1].x) / 2, y: (screen[0].y + screen[1].y) / 2 }
    ctx.font = '600 10px "IBM Plex Mono", monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = 'rgba(43, 54, 46, 0.78)'
    ctx.fillText('校准线段', mid.x, mid.y - 10)
    ctx.fillStyle = '#FFF4D6'
  }
  screen.forEach((point, index) => {
    ctx.beginPath()
    ctx.arc(point.x, point.y, 7, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#8A5311'
    ctx.font = '700 9px "IBM Plex Mono", monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(index === 0 ? 'A' : 'B', point.x, point.y + 0.5)
    ctx.fillStyle = '#FFF4D6'
  })
  ctx.restore()
}

const underlayCache = new Map<string, HTMLImageElement>()

function drawUnderlay(
  ctx: CanvasRenderingContext2D,
  view: ViewTransform,
  underlay: UnderlayImage | null,
  onReady?: () => void,
): void {
  if (!underlay || !underlay.visible || !underlay.dataUrl) return
  let image = underlayCache.get(underlay.dataUrl)
  if (!image) {
    if (underlayCache.size > 4) underlayCache.clear()
    image = new Image()
    image.decoding = 'async'
    image.onload = () => onReady?.()
    image.onerror = () => onReady?.()
    image.src = underlay.dataUrl
    underlayCache.set(underlay.dataUrl, image)
  }
  if (!image.complete || image.naturalWidth === 0) return

  const topLeft = worldToScreen({ x: underlay.x, y: underlay.y }, view)
  const w = underlay.width * view.scale
  const h = underlay.height * view.scale
  if (w < 2 || h < 2) return

  ctx.save()
  ctx.globalAlpha = Math.min(0.95, Math.max(0.05, underlay.opacity))
  ctx.drawImage(image, topLeft.x, topLeft.y, w, h)
  ctx.restore()

  ctx.save()
  ctx.globalAlpha = 0.55
  ctx.strokeStyle = '#8C7A5E'
  ctx.setLineDash([7, 4])
  ctx.lineWidth = 1
  ctx.strokeRect(topLeft.x + 0.5, topLeft.y + 0.5, w, h)
  ctx.setLineDash([])
  ctx.restore()
}

function drawWallCandidates(
  ctx: CanvasRenderingContext2D,
  candidates: WallCandidate[],
  view: ViewTransform,
): void {
  if (!candidates.length) return
  ctx.save()
  ctx.strokeStyle = 'rgba(228, 98, 63, 0.45)'
  ctx.fillStyle = 'rgba(228, 98, 63, 0.45)'
  ctx.lineCap = 'round'
  for (const candidate of candidates) {
    const start = worldToScreen(candidate.start, view)
    const end = worldToScreen(candidate.end, view)
    ctx.lineWidth = candidate.selected ? 9 : 5
    ctx.beginPath()
    ctx.moveTo(start.x, start.y)
    ctx.lineTo(end.x, end.y)
    ctx.stroke()
    if (candidate.selected) {
      for (const point of [start, end]) {
        ctx.beginPath()
        ctx.arc(point.x, point.y, 4.5, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
  ctx.restore()
}

function drawGrid(ctx: CanvasRenderingContext2D, plan: Floorplan, view: ViewTransform, width: number, height: number): void {
  ctx.fillStyle = COLORS.paper
  ctx.fillRect(0, 0, width, height)

  const gradient = ctx.createRadialGradient(width * 0.48, height * 0.38, 30, width * 0.5, height * 0.5, Math.max(width, height) * 0.8)
  gradient.addColorStop(0, 'rgba(255, 255, 255, 0.36)')
  gradient.addColorStop(1, 'rgba(207, 199, 181, 0.08)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, width, height)

  const snap = plan.canvas.snap
  const minorStep = snap * view.scale
  const drawMinor = minorStep >= 5
  const startX = Math.max(0, Math.floor((-view.offsetX / view.scale) / snap) * snap)
  const endX = Math.min(plan.canvas.width, Math.ceil((width - view.offsetX) / view.scale / snap) * snap)
  const startY = Math.max(0, Math.floor((-view.offsetY / view.scale) / snap) * snap)
  const endY = Math.min(plan.canvas.height, Math.ceil((height - view.offsetY) / view.scale / snap) * snap)

  ctx.lineWidth = 1
  if (drawMinor) {
    ctx.strokeStyle = COLORS.gridMinor
    ctx.beginPath()
    for (let x = startX; x <= endX; x += snap) {
      const sx = Math.round(worldToScreen({ x, y: 0 }, view).x) + 0.5
      ctx.moveTo(sx, 0)
      ctx.lineTo(sx, height)
    }
    for (let y = startY; y <= endY; y += snap) {
      const sy = Math.round(worldToScreen({ x: 0, y }, view).y) + 0.5
      ctx.moveTo(0, sy)
      ctx.lineTo(width, sy)
    }
    ctx.stroke()
  }

  ctx.strokeStyle = COLORS.gridMajor
  ctx.beginPath()
  for (let x = Math.ceil(startX / 500) * 500; x <= endX; x += 500) {
    const sx = Math.round(worldToScreen({ x, y: 0 }, view).x) + 0.5
    ctx.moveTo(sx, 0)
    ctx.lineTo(sx, height)
  }
  for (let y = Math.ceil(startY / 500) * 500; y <= endY; y += 500) {
    const sy = Math.round(worldToScreen({ x: 0, y }, view).y) + 0.5
    ctx.moveTo(0, sy)
    ctx.lineTo(width, sy)
  }
  ctx.stroke()

  const sheetTopLeft = worldToScreen({ x: 0, y: 0 }, view)
  const sheetBottomRight = worldToScreen({ x: plan.canvas.width, y: plan.canvas.height }, view)
  ctx.strokeStyle = 'rgba(35, 49, 41, 0.22)'
  ctx.setLineDash([5, 6])
  ctx.lineWidth = 1
  ctx.strokeRect(sheetTopLeft.x, sheetTopLeft.y, sheetBottomRight.x - sheetTopLeft.x, sheetBottomRight.y - sheetTopLeft.y)
  ctx.setLineDash([])
}

function drawDimension(
  ctx: CanvasRenderingContext2D,
  start: Point,
  end: Point,
  label: string,
  orientation: 'horizontal' | 'vertical',
): void {
  ctx.save()
  ctx.strokeStyle = 'rgba(63, 75, 67, 0.48)'
  ctx.fillStyle = 'rgba(63, 75, 67, 0.82)'
  ctx.lineWidth = 1
  ctx.font = '500 9px "SFMono-Regular", Consolas, monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'bottom'
  ctx.beginPath()
  ctx.moveTo(start.x, start.y)
  ctx.lineTo(end.x, end.y)
  ctx.stroke()
  const tick = 4
  if (orientation === 'horizontal') {
    ctx.beginPath()
    ctx.moveTo(start.x, start.y - tick)
    ctx.lineTo(start.x, start.y + tick)
    ctx.moveTo(end.x, end.y - tick)
    ctx.lineTo(end.x, end.y + tick)
    ctx.stroke()
    ctx.fillText(label, (start.x + end.x) / 2, start.y - 7)
  } else {
    ctx.beginPath()
    ctx.moveTo(start.x - tick, start.y)
    ctx.lineTo(start.x + tick, start.y)
    ctx.moveTo(end.x - tick, end.y)
    ctx.lineTo(end.x + tick, end.y)
    ctx.stroke()
    ctx.save()
    ctx.translate(start.x - 8, (start.y + end.y) / 2)
    ctx.rotate(-Math.PI / 2)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'bottom'
    ctx.fillText(label, 0, 0)
    ctx.restore()
  }
  ctx.restore()
}

function drawDimensions(
  ctx: CanvasRenderingContext2D,
  plan: Floorplan,
  view: ViewTransform,
  width: number,
  height: number,
): void {
  const bounds = getDrawingBounds(plan)
  const topLeft = worldToScreen({ x: bounds.minX, y: bounds.minY }, view)
  const bottomRight = worldToScreen({ x: bounds.maxX, y: bounds.maxY }, view)
  if (topLeft.y > 48) {
    drawDimension(
      ctx,
      { x: topLeft.x, y: topLeft.y - 27 },
      { x: bottomRight.x, y: topLeft.y - 27 },
      formatMeters(bounds.maxX - bounds.minX),
      'horizontal',
    )
  }
  if (topLeft.x > 50) {
    drawDimension(
      ctx,
      { x: topLeft.x - 27, y: topLeft.y },
      { x: topLeft.x - 27, y: bottomRight.y },
      formatMeters(bounds.maxY - bounds.minY),
      'vertical',
    )
  }
  const visible = topLeft.x < width && bottomRight.x > 0 && topLeft.y < height && bottomRight.y > 0
  if (visible) {
    ctx.save()
    ctx.strokeStyle = 'rgba(63, 75, 67, 0.18)'
    ctx.setLineDash([2, 4])
    ctx.beginPath()
    ctx.moveTo(topLeft.x, Math.max(0, topLeft.y - 20))
    ctx.lineTo(topLeft.x, Math.min(height, bottomRight.y + 20))
    ctx.moveTo(Math.max(0, topLeft.x - 20), topLeft.y)
    ctx.lineTo(Math.min(width, bottomRight.x + 20), topLeft.y)
    ctx.stroke()
    ctx.restore()
  }
}

function drawRooms(
  ctx: CanvasRenderingContext2D,
  plan: Floorplan,
  view: ViewTransform,
  hover: ObjectRef | null,
  selected: ObjectRef | null,
  badges: RenderOptions['roomBadges'] = {},
): void {
  for (const [index, room] of plan.rooms.entries()) {
    const topLeft = worldToScreen({ x: room.x, y: room.y }, view)
    const w = room.width * view.scale
    const h = room.height * view.scale
    const isCorridor = room.name.includes('走廊')
    ctx.save()
    ctx.fillStyle = room.color
    ctx.globalAlpha = 0.88
    ctx.fillRect(topLeft.x, topLeft.y, w, h)
    ctx.globalAlpha = 1

    if (isCorridor) {
      ctx.strokeStyle = 'rgba(102, 102, 84, 0.2)'
      ctx.lineWidth = 1
      ctx.setLineDash([7, 7])
      ctx.strokeRect(topLeft.x + 0.5, topLeft.y + 0.5, w - 1, h - 1)
      ctx.setLineDash([])
    }

    if (hover?.kind === 'room' && hover.id === room.id) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.2)'
      ctx.fillRect(topLeft.x, topLeft.y, w, h)
    }

    const centerX = topLeft.x + w / 2
    const nameSize = clamp(15 * view.scale + 3, 11, 17)
    const functionLabel = ROOM_FUNCTION_LABEL[resolveRoomFunction(room)]
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = COLORS.ink
    ctx.font = `600 ${Math.max(10, nameSize - 2)}px "PingFang SC", "Microsoft YaHei", sans-serif`
    ctx.fillText(room.name, topLeft.x + 12, topLeft.y + 22)
    ctx.fillStyle = 'rgba(54, 67, 59, 0.56)'
    ctx.font = `500 ${Math.max(8, nameSize - 6)}px "SFMono-Regular", Consolas, monospace`
    ctx.fillText(`${functionLabel} · ${roomAreaM2(room).toFixed(1)} m²`, topLeft.x + 12, topLeft.y + 38)
    ctx.fillStyle = 'rgba(54, 67, 59, 0.44)'
    ctx.font = '500 8px "SFMono-Regular", Consolas, monospace'
    ctx.textAlign = 'right'
    ctx.fillText(String(index + 1).padStart(2, '0'), topLeft.x + w - 12, topLeft.y + 14)
    const badge = badges?.[room.id]
    if (badge && w > 58) {
      const backgrounds: Record<string, string> = {
        danger: 'rgba(160, 62, 45, 0.92)',
        amber: 'rgba(157, 107, 32, 0.92)',
        blue: 'rgba(65, 99, 128, 0.92)',
        sage: 'rgba(68, 101, 81, 0.92)',
        neutral: 'rgba(70, 80, 72, 0.82)',
      }
      drawPillLabel(ctx, topLeft.x + 12, topLeft.y + 48, badge.label, {
        background: backgrounds[badge.tone],
        fontSize: 8,
        paddingX: 6,
      })
    }
    ctx.restore()
  }
}

function drawFurnitureGlyph(
  ctx: CanvasRenderingContext2D,
  type: FurnitureType,
  width: number,
  height: number,
): void {
  const w = width
  const h = height
  ctx.save()
  ctx.strokeStyle = 'rgba(40, 49, 43, 0.48)'
  ctx.fillStyle = 'rgba(255, 255, 255, 0.18)'
  ctx.lineWidth = 1
  if (type === 'bed') {
    ctx.fillRect(-w / 2 + 3, -h / 2 + 3, w * 0.28, h - 6)
    ctx.strokeRect(-w / 2 + 3, -h / 2 + 3, w * 0.28, h - 6)
    ctx.beginPath()
    ctx.moveTo(-w / 2 + w * 0.31, -h / 2 + 5)
    ctx.lineTo(w / 2 - 4, -h / 2 + 5)
    ctx.stroke()
  } else if (type === 'sofa') {
    ctx.fillRect(-w / 2 + 3, -h / 2 + 4, w - 6, h * 0.24)
    ctx.strokeRect(-w / 2 + 3, -h / 2 + 4, w - 6, h * 0.24)
    for (let i = 1; i < 3; i += 1) {
      const x = -w / 2 + (w / 3) * i
      ctx.beginPath()
      ctx.moveTo(x, -h / 2 + h * 0.3)
      ctx.lineTo(x, h / 2 - 5)
      ctx.stroke()
    }
    ctx.strokeRect(-w / 2 + 3, h / 2 - h * 0.22 - 4, w - 6, h * 0.22)
  } else if (type === 'tv') {
    ctx.fillStyle = 'rgba(33, 40, 36, 0.72)'
    ctx.fillRect(-w / 2 + 2, -2, w - 4, 4)
    ctx.fillRect(-w * 0.38, -h * 0.22, w * 0.76, h * 0.44)
  } else if (type === 'table' || type === 'desk') {
    ctx.strokeRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6)
    ctx.strokeRect(-w / 2 + 8, -h / 2 + 8, w - 16, h - 16)
  } else if (type === 'nightstand') {
    ctx.strokeRect(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8)
    ctx.beginPath()
    ctx.moveTo(-w / 2 + 4, 0)
    ctx.lineTo(w / 2 - 4, 0)
    ctx.stroke()
  } else if (type === 'stove') {
    for (const [cx, cy] of [
      [-w * 0.18, -h * 0.15],
      [w * 0.18, -h * 0.15],
      [-w * 0.18, h * 0.2],
      [w * 0.18, h * 0.2],
    ]) {
      ctx.beginPath()
      ctx.arc(cx, cy, Math.max(2, Math.min(w, h) * 0.1), 0, Math.PI * 2)
      ctx.stroke()
    }
  } else if (type === 'sink') {
    ctx.beginPath()
    ctx.ellipse(0, 0, w * 0.3, h * 0.28, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(0, -h * 0.34, 2, 0, Math.PI * 2)
    ctx.fill()
  } else if (type === 'toilet') {
    ctx.beginPath()
    ctx.ellipse(0, h * 0.08, w * 0.3, h * 0.32, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeRect(-w * 0.28, -h * 0.38, w * 0.56, h * 0.26)
  } else if (type === 'shower') {
    ctx.strokeRect(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8)
    ctx.beginPath()
    ctx.arc(0, 0, Math.min(w, h) * 0.2, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-w / 2 + 6, h / 2 - 6)
    ctx.lineTo(w / 2 - 6, -h / 2 + 6)
    ctx.stroke()
  } else if (type === 'fridge') {
    ctx.strokeRect(-w / 2 + 5, -h / 2 + 5, w - 10, h - 10)
    ctx.beginPath()
    ctx.moveTo(-w / 2 + 5, -h / 2 + h * 0.38)
    ctx.lineTo(w / 2 - 5, -h / 2 + h * 0.38)
    ctx.stroke()
  } else if (type === 'wardrobe') {
    ctx.strokeRect(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8)
    ctx.beginPath()
    ctx.moveTo(0, -h / 2 + 4)
    ctx.lineTo(0, h / 2 - 4)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(-3, 0, 1.5, 0, Math.PI * 2)
    ctx.arc(3, 0, 1.5, 0, Math.PI * 2)
    ctx.stroke()
  } else if (type === 'washing_machine') {
    ctx.strokeRect(-w / 2 + 5, -h / 2 + 5, w - 10, h - 10)
    ctx.beginPath()
    ctx.arc(0, 0, Math.min(w, h) * 0.26, 0, Math.PI * 2)
    ctx.stroke()
  } else if (type === 'chair') {
    ctx.beginPath()
    ctx.arc(0, 0, Math.min(w, h) * 0.3, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-w * 0.3, -h * 0.3)
    ctx.lineTo(w * 0.3, -h * 0.3)
    ctx.stroke()
  } else if (type === 'lamp') {
    ctx.beginPath()
    ctx.arc(0, 0, Math.min(w, h) * 0.16, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(-w * 0.22, -h * 0.05)
    ctx.lineTo(-w * 0.1, -h * 0.38)
    ctx.lineTo(w * 0.1, -h * 0.38)
    ctx.lineTo(w * 0.22, -h * 0.05)
    ctx.closePath()
    ctx.stroke()
  }
  ctx.restore()
}

function drawFurniture(
  ctx: CanvasRenderingContext2D,
  plan: Floorplan,
  view: ViewTransform,
  hover: ObjectRef | null,
  selected: ObjectRef | null,
): void {
  for (const item of plan.furniture ?? []) {
    const spec = furnitureSpec(item.type)
    const center = worldToScreen({ x: item.x, y: item.y }, view)
    const w = item.width * view.scale
    const h = item.height * view.scale
    if (w < 2 || h < 2) continue
    const isSelected = selected?.kind === 'furniture' && selected.id === item.id
    const isHovered = hover?.kind === 'furniture' && hover.id === item.id
    ctx.save()
    ctx.translate(center.x, center.y)
    ctx.rotate((normalizeRotation(item.rotation) * Math.PI) / 180)
    ctx.fillStyle = item.color ?? spec.color
    ctx.globalAlpha = 0.78
    roundRectPath(ctx, -w / 2, -h / 2, w, h, Math.min(5, w / 8, h / 8))
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.strokeStyle = isSelected
      ? COLORS.selected
      : isHovered
        ? 'rgba(231, 97, 63, 0.78)'
        : 'rgba(42, 53, 46, 0.34)'
    ctx.lineWidth = isSelected ? 2.2 : 1
    ctx.stroke()
    drawFurnitureGlyph(ctx, item.type, w, h)
    drawFrontMarker(ctx, w, h, isSelected || isHovered)
    ctx.restore()

    if (w > 48 && h > 28) {
      const short = item.name || spec.shortLabel
      ctx.save()
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = `600 ${clamp(9 * view.scale + 2, 7, 10)}px "PingFang SC", "Microsoft YaHei", sans-serif`
      ctx.fillStyle = isSelected || isHovered ? COLORS.selected : 'rgba(38, 48, 41, 0.72)'
      ctx.fillText(short, center.x, center.y + h / 2 + 8)
      ctx.restore()
    }

    if (isSelected) {
      ctx.save()
      ctx.translate(center.x, center.y)
      ctx.rotate((normalizeRotation(item.rotation) * Math.PI) / 180)
      ctx.strokeStyle = COLORS.selected
      ctx.lineWidth = 1.5
      ctx.setLineDash([5, 3])
      ctx.strokeRect(-w / 2 - 4, -h / 2 - 4, w + 8, h + 8)
      ctx.setLineDash([])
      ctx.fillStyle = '#FFF8EE'
      for (const [x, y] of [
        [-w / 2, -h / 2],
        [w / 2, -h / 2],
        [w / 2, h / 2],
        [-w / 2, h / 2],
      ]) {
        ctx.fillRect(x - 2.5, y - 2.5, 5, 5)
      }
      ctx.restore()
      drawPillLabel(
        ctx,
        center.x - 42,
        center.y - h / 2 - 26,
        `${Math.round(item.rotation)}° · ${item.width}×${item.height}`,
        { fontSize: 8, background: COLORS.selected },
      )
    }
  }
}

function openingIntervals(wall: Wall, openings: Opening[]): Array<{ from: number; to: number }> {
  const length = wallLength(wall)
  const spans = openings
    .map((opening) => ({
      from: clamp(opening.offset - opening.width / 2, 0, length),
      to: clamp(opening.offset + opening.width / 2, 0, length),
    }))
    .sort((a, b) => a.from - b.from)
  return spans.reduce<Array<{ from: number; to: number }>>((intervals, span) => {
    if (!intervals.length) return [span]
    const previous = intervals[intervals.length - 1]
    if (span.from <= previous.to + 0.01) {
      previous.to = Math.max(previous.to, span.to)
      return intervals
    }
    intervals.push({ ...span })
    return intervals
  }, [])
}

function drawWallPiece(
  ctx: CanvasRenderingContext2D,
  wall: Wall,
  from: number,
  to: number,
  view: ViewTransform,
  fill: string,
): void {
  if (to - from <= 0.01) return
  const start = worldToScreen(pointAtWallOffset(wall, from), view)
  const end = worldToScreen(pointAtWallOffset(wall, to), view)
  const length = Math.hypot(end.x - start.x, end.y - start.y)
  const thickness = Math.max(2, wall.thickness * view.scale)
  const angle = Math.atan2(end.y - start.y, end.x - start.x)
  ctx.save()
  ctx.translate((start.x + end.x) / 2, (start.y + end.y) / 2)
  ctx.rotate(angle)
  ctx.fillStyle = fill
  ctx.fillRect(-length / 2, -thickness / 2, length, thickness)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)'
  ctx.fillRect(-length / 2, -thickness / 2, length, Math.max(1, thickness * 0.22))
  ctx.restore()
}

function drawDoor(
  ctx: CanvasRenderingContext2D,
  door: Door,
  wall: Wall,
  view: ViewTransform,
  highlighted: boolean,
): void {
  const span = openingSpan(wall, door)
  const start = worldToScreen(span.start, view)
  const end = worldToScreen(span.end, view)
  const unit = wallNormal(wall)
  const thickness = Math.max(3, wall.thickness * view.scale)
  const hingeWorld = door.swing === 'left' ? span.start : span.end
  const otherWorld = door.swing === 'left' ? span.end : span.start
  const hinge = worldToScreen(hingeWorld, view)
  const other = worldToScreen(otherWorld, view)
  const openEnd = worldToScreen(
    { x: hingeWorld.x + unit.x * door.width, y: hingeWorld.y + unit.y * door.width },
    view,
  )

  ctx.save()
  ctx.lineCap = 'butt'
  ctx.strokeStyle = highlighted ? COLORS.accent : COLORS.door
  ctx.lineWidth = highlighted ? 2.2 : 1.5

  // 门洞两侧的 jamb。
  const normalScreen = { x: (openEnd.x - hinge.x) / Math.max(1, door.width * view.scale), y: (openEnd.y - hinge.y) / Math.max(1, door.width * view.scale) }
  ctx.beginPath()
  for (const point of [start, end]) {
    ctx.moveTo(point.x - normalScreen.x * thickness, point.y - normalScreen.y * thickness)
    ctx.lineTo(point.x + normalScreen.x * thickness, point.y + normalScreen.y * thickness)
  }
  ctx.stroke()

  // 开启的门扇。
  ctx.strokeStyle = highlighted ? COLORS.selected : COLORS.door
  ctx.lineWidth = highlighted ? 2.4 : 1.8
  ctx.beginPath()
  ctx.moveTo(hinge.x, hinge.y)
  ctx.lineTo(openEnd.x, openEnd.y)
  ctx.stroke()

  const radius = door.width * view.scale
  const closedAngle = Math.atan2(other.y - hinge.y, other.x - hinge.x)
  const openAngle = Math.atan2(openEnd.y - hinge.y, openEnd.x - hinge.x)
  let sweep = openAngle - closedAngle
  while (sweep > Math.PI) sweep -= Math.PI * 2
  while (sweep < -Math.PI) sweep += Math.PI * 2
  ctx.strokeStyle = highlighted ? 'rgba(231, 97, 63, 0.75)' : 'rgba(185, 88, 56, 0.42)'
  ctx.lineWidth = 1
  ctx.setLineDash([3, 3])
  ctx.beginPath()
  ctx.arc(hinge.x, hinge.y, radius, closedAngle, closedAngle + sweep, sweep < 0)
  ctx.stroke()
  ctx.setLineDash([])

  ctx.fillStyle = highlighted ? COLORS.accent : COLORS.door
  ctx.beginPath()
  ctx.arc(hinge.x, hinge.y, highlighted ? 3 : 2.2, 0, Math.PI * 2)
  ctx.fill()

  if (highlighted) {
    const centerX = (start.x + end.x) / 2
    const centerY = (start.y + end.y) / 2
    drawPillLabel(ctx, centerX - 28, centerY - 30, `门 ${Math.round(door.width)}`, { fontSize: 9 })
  }
  ctx.restore()
}

function drawWindow(
  ctx: CanvasRenderingContext2D,
  window: WindowOpening,
  wall: Wall,
  view: ViewTransform,
  highlighted: boolean,
): void {
  const span = openingSpan(wall, window)
  const start = worldToScreen(span.start, view)
  const end = worldToScreen(span.end, view)
  const normal = wallNormal(wall)
  const normalPx = {
    x: normal.x * Math.max(3, wall.thickness * view.scale),
    y: normal.y * Math.max(3, wall.thickness * view.scale),
  }
  ctx.save()
  const fillPath = new Path2D()
  fillPath.moveTo(start.x + normalPx.x, start.y + normalPx.y)
  fillPath.lineTo(end.x + normalPx.x, end.y + normalPx.y)
  fillPath.lineTo(end.x - normalPx.x, end.y - normalPx.y)
  fillPath.lineTo(start.x - normalPx.x, start.y - normalPx.y)
  fillPath.closePath()
  ctx.fillStyle = COLORS.windowFill
  ctx.fill(fillPath)
  ctx.strokeStyle = highlighted ? COLORS.accent : COLORS.window
  ctx.lineWidth = highlighted ? 2.2 : 1.4
  ctx.stroke(fillPath)

  ctx.strokeStyle = highlighted ? COLORS.accent : 'rgba(79, 126, 136, 0.72)'
  ctx.lineWidth = 1
  ctx.setLineDash([])
  ctx.beginPath()
  ctx.moveTo((start.x + end.x) / 2 - normalPx.x * 0.72, (start.y + end.y) / 2 - normalPx.y * 0.72)
  ctx.lineTo((start.x + end.x) / 2 + normalPx.x * 0.72, (start.y + end.y) / 2 + normalPx.y * 0.72)
  ctx.stroke()

  if (highlighted) {
    const centerX = (start.x + end.x) / 2
    const centerY = (start.y + end.y) / 2
    drawPillLabel(ctx, centerX - 29, centerY - 31, `窗 ${Math.round(window.width)}`, {
      fontSize: 9,
      background: 'rgba(42, 90, 100, 0.9)',
    })
  }
  ctx.restore()
}

function drawWallsAndOpenings(
  ctx: CanvasRenderingContext2D,
  plan: Floorplan,
  view: ViewTransform,
  hover: ObjectRef | null,
  selected: ObjectRef | null,
): void {
  for (const wall of plan.walls) {
    const openings: Opening[] = [
      ...plan.doors.filter((door) => door.wallId === wall.id),
      ...plan.windows.filter((window) => window.wallId === wall.id),
    ]
    const intervals = openingIntervals(wall, openings)
    const isSelected = selected?.kind === 'wall' && selected.id === wall.id
    const isHovered = hover?.kind === 'wall' && hover.id === wall.id
    let cursor = 0
    for (const interval of intervals) {
      drawWallPiece(ctx, wall, cursor, interval.from, view, isSelected ? COLORS.accent : COLORS.wall)
      cursor = interval.to
    }
    drawWallPiece(ctx, wall, cursor, wallLength(wall), view, isSelected ? COLORS.accent : COLORS.wall)

    if (isHovered && !isSelected) {
      const start = worldToScreen(wall.start, view)
      const end = worldToScreen(wall.end, view)
      ctx.save()
      ctx.strokeStyle = 'rgba(231, 97, 63, 0.7)'
      ctx.lineWidth = Math.max(3, wall.thickness * view.scale)
      ctx.lineCap = 'butt'
      ctx.beginPath()
      ctx.moveTo(start.x, start.y)
      ctx.lineTo(end.x, end.y)
      ctx.stroke()
      ctx.restore()
    }

    if (isSelected) {
      const start = worldToScreen(wall.start, view)
      const end = worldToScreen(wall.end, view)
      ctx.save()
      ctx.fillStyle = '#FFF9EE'
      ctx.strokeStyle = COLORS.selected
      ctx.lineWidth = 2
      for (const point of [start, end]) {
        ctx.beginPath()
        ctx.arc(point.x, point.y, 4, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
      }
      ctx.restore()
    }
  }

  for (const door of plan.doors) {
    const wall = plan.walls.find((candidate) => candidate.id === door.wallId)
    if (!wall) continue
    const highlighted =
      (hover?.kind === 'door' && hover.id === door.id) || (selected?.kind === 'door' && selected.id === door.id)
    drawDoor(ctx, door, wall, view, highlighted)
  }

  for (const window of plan.windows) {
    const wall = plan.walls.find((candidate) => candidate.id === window.wallId)
    if (!wall) continue
    const highlighted =
      (hover?.kind === 'window' && hover.id === window.id) ||
      (selected?.kind === 'window' && selected.id === window.id)
    drawWindow(ctx, window, wall, view, highlighted)
  }
}

function drawComments(
  ctx: CanvasRenderingContext2D,
  plan: Floorplan,
  view: ViewTransform,
  hover: ObjectRef | null,
  selected: ObjectRef | null,
): void {
  for (const comment of plan.comments) {
    const rect = commentRect(comment)
    const screenRect = worldToScreen({ x: rect.x, y: rect.y }, view)
    const width = rect.width * view.scale
    const height = rect.height * view.scale
    const anchor = worldToScreen(comment.position, view)
    const isSelected = selected?.kind === 'comment' && selected.id === comment.id
    const isHovered = hover?.kind === 'comment' && hover.id === comment.id
    const fontSize = clamp(26 * view.scale, 9, 13)

    ctx.save()
    ctx.strokeStyle = 'rgba(61, 63, 50, 0.3)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(anchor.x, anchor.y)
    ctx.lineTo(screenRect.x, screenRect.y + height / 2)
    ctx.stroke()

    ctx.shadowColor = 'rgba(38, 40, 27, 0.18)'
    ctx.shadowBlur = 12
    ctx.shadowOffsetY = 4
    roundRectPath(ctx, screenRect.x, screenRect.y, width, height, 8)
    ctx.fillStyle = comment.color
    ctx.fill()
    ctx.shadowColor = 'transparent'

    if (isSelected || isHovered) {
      ctx.strokeStyle = isSelected ? COLORS.selected : 'rgba(231, 97, 63, 0.7)'
      ctx.lineWidth = isSelected ? 2 : 1.5
      ctx.stroke()
    }

    ctx.fillStyle = 'rgba(49, 45, 28, 0.82)'
    ctx.font = `500 ${fontSize}px "PingFang SC", "Microsoft YaHei", sans-serif`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    const maxWidth = width - 18
    const chars = [...`${comment.text}`]
    const lines: string[] = []
    let line = ''
    for (const char of chars) {
      const candidate = line + char
      if (ctx.measureText(candidate).width > maxWidth && line) {
        lines.push(line)
        line = char
      } else {
        line = candidate
      }
      if (lines.length === 2) break
    }
    if (line && lines.length < 3) lines.push(line)
    const lineHeight = fontSize + 4
    const startY = screenRect.y + height / 2 - ((lines.length - 1) * lineHeight) / 2
    lines.forEach((value, index) => ctx.fillText(value, screenRect.x + 9, startY + index * lineHeight))

    ctx.fillStyle = '#3A3D2C'
    ctx.beginPath()
    ctx.arc(anchor.x, anchor.y, 4, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#F7F1DD'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.restore()
  }
}

function drawSelectionOverlay(
  ctx: CanvasRenderingContext2D,
  plan: Floorplan,
  view: ViewTransform,
  selected: ObjectRef | null,
  selection: ObjectRef[] = [],
  marquee: { start: Point; end: Point } | null = null,
  collision = false,
  origin: { x: number; y: number; width: number; height: number } | null = null,
): void {
  if (origin) {
    const topLeft = worldToScreen({ x: origin.x, y: origin.y }, view)
    const w = origin.width * view.scale
    const h = origin.height * view.scale
    ctx.save()
    ctx.fillStyle = 'rgba(44, 59, 51, 0.055)'
    ctx.fillRect(topLeft.x, topLeft.y, w, h)
    ctx.strokeStyle = 'rgba(44, 59, 51, 0.42)'
    ctx.lineWidth = 1.1
    ctx.setLineDash([3, 5])
    ctx.strokeRect(topLeft.x + 0.5, topLeft.y + 0.5, w - 1, h - 1)
    ctx.setLineDash([])
    ctx.font = '600 10px "DM Mono", monospace'
    ctx.fillStyle = 'rgba(44, 59, 51, 0.56)'
    ctx.fillText('原位', topLeft.x + 6, topLeft.y + 13)
    ctx.restore()
  }
  const refs = selection.length ? selection : selected ? [selected] : []
  const accent = collision ? '#B94A37' : COLORS.selected
  for (const ref of refs) {
    if (ref.kind === 'room') {
      const room = plan.rooms.find((candidate) => candidate.id === ref.id)
      if (!room) continue
      const topLeft = worldToScreen({ x: room.x, y: room.y }, view)
      const w = room.width * view.scale
      const h = room.height * view.scale
      ctx.save()
      ctx.fillStyle = collision ? 'rgba(185, 74, 55, 0.2)' : 'rgba(231, 97, 63, 0.055)'
      ctx.fillRect(topLeft.x, topLeft.y, w, h)
      ctx.strokeStyle = accent
      ctx.lineWidth = 1.7
      ctx.setLineDash([6, 4])
      ctx.strokeRect(topLeft.x + 1, topLeft.y + 1, w - 2, h - 2)
      ctx.setLineDash([])
      for (const [x, y] of [
        [topLeft.x, topLeft.y],
        [topLeft.x + w, topLeft.y],
        [topLeft.x + w, topLeft.y + h],
        [topLeft.x, topLeft.y + h],
      ]) {
        ctx.fillStyle = '#FFF8EE'
        ctx.strokeStyle = accent
        ctx.lineWidth = 1.5
        ctx.fillRect(x - 3, y - 3, 6, 6)
        ctx.strokeRect(x - 3, y - 3, 6, 6)
      }
      ctx.restore()
    } else if (ref.kind === 'furniture') {
      const item = plan.furniture.find((candidate) => candidate.id === ref.id)
      if (!item) continue
      const center = worldToScreen({ x: item.x, y: item.y }, view)
      ctx.save()
      ctx.translate(center.x, center.y)
      ctx.rotate((item.rotation * Math.PI) / 180)
      ctx.strokeStyle = accent
      ctx.lineWidth = 1.4
      ctx.setLineDash([4, 3])
      ctx.strokeRect(
        (-item.width * view.scale) / 2 - 2,
        (-item.height * view.scale) / 2 - 2,
        item.width * view.scale + 4,
        item.height * view.scale + 4,
      )
      ctx.setLineDash([])
      ctx.restore()
    }
  }
  if (marquee) {
    const start = worldToScreen(marquee.start, view)
    const end = worldToScreen(marquee.end, view)
    const x = Math.min(start.x, end.x)
    const y = Math.min(start.y, end.y)
    const w = Math.abs(end.x - start.x)
    const h = Math.abs(end.y - start.y)
    ctx.save()
    ctx.fillStyle = 'rgba(231, 97, 63, 0.08)'
    ctx.fillRect(x, y, w, h)
    ctx.strokeStyle = COLORS.selected
    ctx.lineWidth = 1
    ctx.setLineDash([5, 4])
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
    ctx.restore()
  }
}

function drawBlueprintGhost(
  ctx: CanvasRenderingContext2D,
  plan: Floorplan,
  view: ViewTransform,
  ghost:
    | { x: number; y: number; width: number; height: number; label: string; collision?: boolean }
    | null
    | undefined,
): void {
  if (!ghost) return
  const blocked = ghost.collision === true
  const fill = blocked ? 'rgba(185, 74, 55, 0.26)' : 'rgba(84, 148, 112, 0.2)'
  const stroke = blocked ? '#B94A37' : '#4C8C63'
  const topLeft = worldToScreen({ x: ghost.x, y: ghost.y }, view)
  const w = ghost.width * view.scale
  const h = ghost.height * view.scale
  ctx.save()
  ctx.fillStyle = fill
  ctx.fillRect(topLeft.x, topLeft.y, w, h)
  ctx.strokeStyle = stroke
  ctx.lineWidth = 1.5
  ctx.setLineDash([8, 4])
  ctx.strokeRect(topLeft.x + 0.5, topLeft.y + 0.5, w - 1, h - 1)
  ctx.setLineDash([])
  for (const [x, y] of [
    [topLeft.x, topLeft.y],
    [topLeft.x + w, topLeft.y],
    [topLeft.x + w, topLeft.y + h],
    [topLeft.x, topLeft.y + h],
  ]) {
    ctx.fillStyle = '#FFF8EE'
    ctx.lineWidth = 1.2
    ctx.fillRect(x - 2.5, y - 2.5, 5, 5)
    ctx.strokeRect(x - 2.5, y - 2.5, 5, 5)
  }
  drawPillLabel(ctx, topLeft.x + w / 2, topLeft.y - 12, blocked ? '重叠 · 换位置' : `${ghost.label} · 点击放置`, {
    background: stroke,
    fontSize: 9,
  })
  ctx.restore()
}

function drawDraft(ctx: CanvasRenderingContext2D, plan: Floorplan, view: ViewTransform, draft: EditorDraft | null): void {
  if (!draft) return
  ctx.save()
  if (draft.kind === 'room' || draft.kind === 'wall') {
    const start = worldToScreen(draft.start, view)
    const end = worldToScreen(draft.end, view)
    if (draft.kind === 'room') {
      const x = Math.min(start.x, end.x)
      const y = Math.min(start.y, end.y)
      const width = Math.abs(end.x - start.x)
      const height = Math.abs(end.y - start.y)
      // Snapping to a neighbour wall turns the rect green: the two rooms will
      // share that wall instead of leaving a sliver of corridor between them.
      const snapped = Boolean(draft.snapped)
      ctx.fillStyle = snapped ? 'rgba(84, 148, 112, 0.18)' : COLORS.accentSoft
      ctx.fillRect(x, y, width, height)
      ctx.strokeStyle = snapped ? '#4C8C63' : COLORS.selected
      ctx.lineWidth = 1.5
      ctx.setLineDash([6, 4])
      ctx.strokeRect(x + 0.5, y + 0.5, width, height)
      ctx.setLineDash([])
      const worldWidth = Math.abs(draft.end.x - draft.start.x)
      const worldHeight = Math.abs(draft.end.y - draft.start.y)
      const label = `${formatMeters(worldWidth)} × ${formatMeters(worldHeight)}${snapped ? ' · 贴墙' : ''}`
      drawPillLabel(ctx, x + width / 2 - (snapped ? 58 : 45), y + height / 2 - 12, label, {
        background: snapped ? '#4C8C63' : COLORS.selected,
        fontSize: 10,
      })
    } else {
      ctx.strokeStyle = COLORS.selected
      ctx.lineWidth = 2
      ctx.setLineDash([7, 5])
      ctx.beginPath()
      ctx.moveTo(start.x, start.y)
      ctx.lineTo(end.x, end.y)
      ctx.stroke()
      ctx.setLineDash([])
      const worldLength = Math.hypot(draft.end.x - draft.start.x, draft.end.y - draft.start.y)
      drawPillLabel(ctx, (start.x + end.x) / 2 - 24, (start.y + end.y) / 2 - 24, formatMeters(worldLength), {
        background: COLORS.selected,
        fontSize: 9,
      })
    }
    for (const point of [start, end]) {
      ctx.fillStyle = '#FFF8EE'
      ctx.strokeStyle = COLORS.selected
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.arc(point.x, point.y, 4, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
  }

  if (draft.kind === 'opening') {
    const wall = plan.walls.find((candidate) => candidate.id === draft.wallId)
    if (wall) {
      const opening: Opening =
        draft.type === 'door'
          ? { id: 'ghost', type: 'door', wallId: wall.id, offset: draft.offset, width: draft.width, swing: 'left' }
          : {
              id: 'ghost',
              type: 'window',
              wallId: wall.id,
              offset: draft.offset,
              width: draft.width,
              sillHeight: 90,
            }
      const span = openingSpan(wall, opening)
      const start = worldToScreen(span.start, view)
      const end = worldToScreen(span.end, view)
      ctx.strokeStyle = draft.type === 'door' ? COLORS.door : COLORS.window
      ctx.lineWidth = Math.max(3, wall.thickness * view.scale)
      ctx.globalAlpha = 0.45
      ctx.beginPath()
      ctx.moveTo(start.x, start.y)
      ctx.lineTo(end.x, end.y)
      ctx.stroke()
      ctx.globalAlpha = 1
      drawPillLabel(
        ctx,
        (start.x + end.x) / 2 - 37,
        (start.y + end.y) / 2 - 35,
        `${draft.type === 'door' ? '门' : '窗'} ${draft.width} cm`,
        { background: COLORS.selected, fontSize: 9 },
      )
    }
  }

  if (draft.kind === 'comment') {
    const anchor = worldToScreen(draft.point, view)
    ctx.fillStyle = 'rgba(243, 222, 156, 0.62)'
    ctx.strokeStyle = COLORS.selected
    ctx.setLineDash([5, 4])
    ctx.beginPath()
    ctx.arc(anchor.x, anchor.y, 7, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.setLineDash([])
    drawPillLabel(ctx, anchor.x + 12, anchor.y - 12, '放置留言', { background: COLORS.selected, fontSize: 9 })
  }

  if (draft.kind === 'furniture') {
    const spec = furnitureSpec(draft.type)
    const center = worldToScreen(draft.point, view)
    const w = spec.width * view.scale
    const h = spec.depth * view.scale
    const tone: DraftTone = draft.advice?.tone ?? 'warn'
    const palette = TONE_COLORS[tone]
    ctx.translate(center.x, center.y)
    ctx.rotate((normalizeRotation(draft.rotation) * Math.PI) / 180)
    drawFrontWedge(ctx, w, h, Math.max(0.35, view.scale), tone)
    ctx.fillStyle = palette.fill
    ctx.strokeStyle = palette.stroke
    ctx.lineWidth = 1.5
    ctx.setLineDash([6, 4])
    roundRectPath(ctx, -w / 2, -h / 2, w, h, 5)
    ctx.fill()
    ctx.stroke()
    ctx.setLineDash([])
    drawFrontMarker(ctx, w, h, true)
    ctx.rotate((-normalizeRotation(draft.rotation) * Math.PI) / 180)
    const caption = draft.advice ? `${spec.shortLabel} · ${draft.advice.pill}` : `${spec.label} ${spec.width}×${spec.depth}`
    drawPillLabel(ctx, -Math.max(44, caption.length * 4.4), -h / 2 - 30, caption, {
      background: palette.stroke,
      fontSize: 8,
    })
  }
  ctx.restore()
}

const UTILITY_2D_COLORS: Record<string, string> = {
  water: '#4fa3d1',
  drain: '#6e8b84',
  electric: '#e3b23c',
  gas: '#e07a3f',
}

const UTILITY_POINT_COLORS: Record<string, string> = {
  water_in: '#4fa3d1',
  water_out: '#6e8b84',
  electric: '#e3b23c',
  gas: '#e07a3f',
}

function drawUtilities(
  ctx: CanvasRenderingContext2D,
  layout: Floorplan,
  view: ViewTransform,
  hover: ObjectRef | null,
  selected: ObjectRef | null,
): void {
  ctx.save()
  for (const route of layout.utility.routes) {
    const active =
      (selected?.kind === 'utility_route' && selected.id === route.id) ||
      (hover?.kind === 'utility_route' && hover.id === route.id)
    const color = route.status === 'LEAK' ? '#b74935' : UTILITY_2D_COLORS[route.kind]
    ctx.globalAlpha = 0.9
    ctx.strokeStyle = color
    ctx.lineWidth = active ? 4 : 3
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    if (route.status === 'BROKEN') ctx.setLineDash([10, 7])
    const screenPath = route.path.map((pathPoint) => worldToScreen(pathPoint, view))
    ctx.beginPath()
    screenPath.forEach((screenPoint, index) => {
      if (index === 0) ctx.moveTo(screenPoint.x, screenPoint.y)
      else ctx.lineTo(screenPoint.x, screenPoint.y)
    })
    ctx.stroke()
    ctx.setLineDash([])

    if (route.status === 'BROKEN' && screenPath.length > 1) {
      const middle = screenPath[Math.floor(screenPath.length / 2)]
      ctx.globalAlpha = 1
      ctx.fillStyle = '#b74935'
      ctx.beginPath()
      ctx.arc(middle.x, middle.y, 5, 0, Math.PI * 2)
      ctx.fill()
    }
    if (active) {
      ctx.globalAlpha = 1
      ctx.strokeStyle = 'rgba(52, 84, 68, 0.18)'
      ctx.lineWidth = 9
      ctx.beginPath()
      screenPath.forEach((screenPoint, index) => {
        if (index === 0) ctx.moveTo(screenPoint.x, screenPoint.y)
        else ctx.lineTo(screenPoint.x, screenPoint.y)
      })
      ctx.stroke()
    }
  }

  for (const point of layout.utility.points) {
    const active =
      (selected?.kind === 'utility_point' && selected.id === point.id) ||
      (hover?.kind === 'utility_point' && hover.id === point.id)
    const center = worldToScreen(point, view)
    ctx.globalAlpha = 0.9
    ctx.fillStyle = UTILITY_POINT_COLORS[point.kind]
    ctx.beginPath()
    ctx.arc(center.x, center.y, 5, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.strokeStyle = active ? '#345444' : 'rgba(255, 253, 248, 0.9)'
    ctx.lineWidth = active ? 3 : 1.5
    ctx.beginPath()
    ctx.arc(center.x, center.y, active ? 8 : 6, 0, Math.PI * 2)
    ctx.stroke()
    ctx.font = '600 10px "IBM Plex Sans", "Noto Sans SC", sans-serif'
    ctx.fillStyle = 'rgba(52, 84, 68, 0.88)'
    ctx.fillText(point.label, center.x + 8, center.y - 7)
  }
  ctx.restore()
}

const SMART_TYPE_COLORS: Record<'sensor' | 'logic' | 'actuator', { stroke: string; fill: string }> = {
  sensor: { stroke: '#3A6EA5', fill: 'rgba(58, 110, 165, 0.1)' },
  logic: { stroke: '#C9822A', fill: 'rgba(201, 130, 42, 0.1)' },
  actuator: { stroke: '#3F7A55', fill: 'rgba(63, 122, 85, 0.1)' },
}

function drawSmartLayer(
  ctx: CanvasRenderingContext2D,
  layout: Floorplan,
  view: ViewTransform,
  hover: ObjectRef | null,
  selected: ObjectRef | null,
  values: Record<string, boolean>,
  cycleNodeIds: string[],
  preview: RenderOptions['smartPreview'],
): void {
  ctx.save()
  for (const edge of layout.smart.edges) {
    const from = layout.smart.nodes.find((node) => node.id === edge.fromNodeId)
    const to = layout.smart.nodes.find((node) => node.id === edge.toNodeId)
    if (!from || !to) continue
    const path = orthoSmartPath(
      smartPortScreen(from, 'output', view),
      smartPortScreen(to, 'input', view),
    )
    const isSelected = selected?.kind === 'smart_edge' && selected.id === edge.id
    const isHovered = hover?.kind === 'smart_edge' && hover.id === edge.id
    const palette = SMART_TYPE_COLORS[SMART_NODE_META[from.subtype]?.type ?? 'sensor']
    ctx.strokeStyle = isSelected || isHovered ? palette.stroke : 'rgba(45, 58, 50, 0.56)'
    ctx.lineWidth = isSelected ? 3 : 2
    ctx.lineJoin = 'round'
    ctx.setLineDash([])
    ctx.beginPath()
    path.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y)
      else ctx.lineTo(point.x, point.y)
    })
    ctx.stroke()
  }

  for (const node of layout.smart.nodes) {
    const rect = smartCardRect(node, view)
    const meta = SMART_NODE_META[node.subtype]
    const palette = SMART_TYPE_COLORS[meta?.type ?? 'sensor']
    const isSelected = selected?.kind === 'smart_node' && selected.id === node.id
    const isHovered = hover?.kind === 'smart_node' && hover.id === node.id
    const isCycle = cycleNodeIds.includes(node.id)
    ctx.save()
    ctx.translate(rect.x, rect.y)
    ctx.fillStyle = '#FFFDF6'
    ctx.strokeStyle = isCycle ? '#C24B3F' : palette.stroke
    ctx.lineWidth = isSelected ? 2 : 1
    if (isCycle) ctx.setLineDash([4, 3])
    ctx.beginPath()
    ctx.roundRect(0, 0, SMART_NODE_CARD_WIDTH, SMART_NODE_CARD_HEIGHT, 14)
    ctx.fill()
    ctx.stroke()
    ctx.setLineDash([])

    ctx.fillStyle = palette.fill
    ctx.beginPath()
    ctx.roundRect(0, 0, SMART_NODE_CARD_WIDTH, SMART_NODE_CARD_HEIGHT, 14)
    ctx.fill()

    // 类型色点 + 状态点：状态是只读缓冲区的可视化，不是新的交互入口。
    ctx.fillStyle = palette.stroke
    ctx.beginPath()
    ctx.arc(13, 14, 4, 0, Math.PI * 2)
    ctx.fill()
    const stateOn = Boolean(values[node.id])
    ctx.fillStyle = stateOn ? '#3F7A55' : 'rgba(45, 58, 50, 0.22)'
    ctx.beginPath()
    ctx.arc(SMART_NODE_CARD_WIDTH - 12, 11, 3, 0, Math.PI * 2)
    ctx.fill()

    ctx.fillStyle = '#26302A'
    ctx.font = '600 10px "PingFang SC", "Microsoft YaHei", sans-serif'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    const label = smartNodeLabel(node).slice(0, 9)
    ctx.fillText(label, 22, 15)
    ctx.fillStyle = 'rgba(45, 58, 50, 0.52)'
    ctx.font = '500 8px "PingFang SC", "Microsoft YaHei", sans-serif'
    ctx.fillText(meta?.label ?? node.subtype, 22, 29)

    // 端口：传感器只有输出，执行器只有输入，逻辑门两端都有。
    ctx.fillStyle = '#FFFDF6'
    ctx.strokeStyle = palette.stroke
    ctx.lineWidth = 1.2
    if (node.type !== 'sensor') {
      ctx.beginPath()
      ctx.arc(0, SMART_NODE_CARD_HEIGHT / 2, 5, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
    if (node.type !== 'actuator') {
      ctx.beginPath()
      ctx.arc(SMART_NODE_CARD_WIDTH, SMART_NODE_CARD_HEIGHT / 2, 5, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
    ctx.restore()
  }

  if (preview) {
    const from = layout.smart.nodes.find((node) => node.id === preview.fromNodeId)
    if (from) {
      const path = orthoSmartPath(smartPortScreen(from, 'output', view), preview.point)
      ctx.strokeStyle = preview.kind === 'valid' ? '#3F7A55' : '#C24B3F'
      ctx.lineWidth = 2
      ctx.lineJoin = 'round'
      if (preview.kind !== 'valid') ctx.setLineDash([5, 4])
      ctx.beginPath()
      path.forEach((point, index) => {
        if (index === 0) ctx.moveTo(point.x, point.y)
        else ctx.lineTo(point.x, point.y)
      })
      ctx.stroke()
      ctx.setLineDash([])
    }
  }
  ctx.restore()
}

export function drawFloorplan(ctx: CanvasRenderingContext2D, options: RenderOptions): void {
  const { width, height, dpr, layout, view, hover, selected, selection, marquee, blueprintGhost, draft, roomBadges } = options
  ctx.save()
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  drawGrid(ctx, layout, view, width, height)
  drawUnderlay(ctx, view, options.underlay ?? null, options.onUnderlayReady)
  drawWallCandidates(ctx, options.wallCandidates ?? [], view)
  drawDimensions(ctx, layout, view, width, height)
  drawRooms(ctx, layout, view, hover, selected, roomBadges)
  drawFurniture(ctx, layout, view, hover, selected)
  drawWallsAndOpenings(ctx, layout, view, hover, selected)
  drawUtilities(ctx, layout, view, hover, selected)
  drawSmartLayer(
    ctx,
    layout,
    view,
    hover,
    selected,
    options.smartValues ?? {},
    options.smartCycleNodeIds ?? [],
    options.smartPreview ?? null,
  )
  drawComments(ctx, layout, view, hover, selected)
  drawSelectionOverlay(ctx, layout, view, selected, selection, marquee, options.selectionCollision === true, options.selectionOrigin)
  drawBlueprintGhost(ctx, layout, view, blueprintGhost)
  drawUnderlayCalibration(ctx, view, options.underlayCalibration ?? [])
  drawDraft(ctx, layout, view, draft)
  ctx.restore()
}
