import type { Point, WallCandidate } from '@/types'

export interface PixelLineRun {
  id: string
  axis: 'h' | 'v'
  x1: number
  y1: number
  x2: number
  y2: number
  lengthPx: number
}

export interface UnderlayMapping {
  x: number
  y: number
  width: number
  height: number
  imageWidth: number
  imageHeight: number
}

function grayAt(data: Uint8ClampedArray, offset: number): number {
  return data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114
}

/** 灰度 + Sobel 边缘，作用接近 Canny 的第一步；不依赖 OpenCV。 */
export function sobelEdges(width: number, height: number, data: Uint8ClampedArray, threshold = 76): Uint8Array {
  const gray = new Uint8ClampedArray(width * height)
  for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) gray[i] = grayAt(data, p)
  const edges = new Uint8Array(width * height)
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const p = y * width + x
      const gx =
        -gray[p - width - 1] +
        gray[p - width + 1] -
        2 * gray[p - 1] +
        2 * gray[p + 1] -
        gray[p + width - 1] +
        gray[p + width + 1]
      const gy =
        -gray[p - width - 1] -
        2 * gray[p - width] -
        gray[p - width + 1] +
        gray[p + width - 1] +
        2 * gray[p + width] +
        gray[p + width + 1]
      if (Math.hypot(gx, gy) >= threshold) edges[p] = 1
    }
  }
  return edges
}

function scanRuns(
  width: number,
  height: number,
  edges: Uint8Array,
  axis: 'h' | 'v',
  minLength: number,
  maxGap: number,
): PixelLineRun[] {
  const runs: PixelLineRun[] = []
  const outer = axis === 'h' ? height : width
  const inner = axis === 'h' ? width : height
  for (let line = 1; line < outer - 1; line += 1) {
    let start = -1
    let last = -1
    for (let step = 1; step < inner - 1; step += 1) {
      const x = axis === 'h' ? step : line
      const y = axis === 'h' ? line : step
      if (!edges[y * width + x]) continue
      if (start < 0) {
        start = step
      } else if (step - last > maxGap) {
        if (last - start >= minLength) runs.push(runOf(axis, start, last, line))
        start = step
      }
      last = step
    }
    if (start >= 0 && last - start >= minLength) runs.push(runOf(axis, start, last, line))
  }
  return runs
}

function runOf(axis: 'h' | 'v', start: number, end: number, line: number): PixelLineRun {
  return axis === 'h'
    ? { id: '', axis, x1: start, y1: line, x2: end, y2: line, lengthPx: end - start }
    : { id: '', axis, x1: line, y1: start, x2: line, y2: end, lengthPx: end - start }
}

function mergeRuns(runs: PixelLineRun[], parallelGap: number): PixelLineRun[] {
  const sorted = [...runs].sort((a, b) => b.lengthPx - a.lengthPx)
  const kept: PixelLineRun[] = []
  for (const run of sorted) {
    const near = kept.find((item) => {
      if (item.axis !== run.axis) return false
      const lineGap =
        run.axis === 'h' ? Math.abs(item.y1 - run.y1) : Math.abs(item.x1 - run.x1)
      if (lineGap > parallelGap) return false
      const overlap =
        run.axis === 'h'
          ? Math.min(item.x2, run.x2) - Math.max(item.x1, run.x1)
          : Math.min(item.y2, run.y2) - Math.max(item.y1, run.y1)
      return overlap >= Math.min(item.lengthPx, run.lengthPx) * 0.45
    })
    if (!near) {
      kept.push(run)
      continue
    }
    if (run.axis === 'h') {
      near.x1 = Math.min(near.x1, run.x1)
      near.x2 = Math.max(near.x2, run.x2)
      near.y1 = near.y2 = Math.round((near.y1 + run.y1) / 2)
    } else {
      near.y1 = Math.min(near.y1, run.y1)
      near.y2 = Math.max(near.y2, run.y2)
      near.x1 = near.x2 = Math.round((near.x1 + run.x1) / 2)
    }
    near.lengthPx = Math.max(near.lengthPx, run.lengthPx)
  }
  return kept
}

/** 只用横/竖长直段，贴合户型图的墙体特征；斜线、文字和家具细节会被长度阈值滤掉。 */
export function detectWallLines(
  width: number,
  height: number,
  data: Uint8ClampedArray,
  options: { minLengthRatio?: number; maxGap?: number; edgeThreshold?: number } = {},
): PixelLineRun[] {
  const minLengthRatio = options.minLengthRatio ?? 0.16
  const maxGap = options.maxGap ?? 6
  const edges = sobelEdges(width, height, data, options.edgeThreshold ?? 76)
  const horizontal = scanRuns(width, height, edges, 'h', width * minLengthRatio, maxGap)
  const vertical = scanRuns(width, height, edges, 'v', height * minLengthRatio, maxGap)
  const merged = mergeRuns([...horizontal, ...vertical], 9)
  return merged
    .filter((run) => run.lengthPx >= Math.min(width, height) * minLengthRatio * 0.9)
    .sort((a, b) => b.lengthPx - a.lengthPx)
    .slice(0, 24)
    .map((run, index) => ({ ...run, id: `candidate-${run.axis}-${index}` }))
}

function snap(value: number, step: number): number {
  return Math.round(value / step) * step
}

/** 把像素线段映射回户型世界坐标，并按模数吸附。 */
export function candidatesToWorld(
  runs: PixelLineRun[],
  mapping: UnderlayMapping,
  snapStep = 10,
  minLengthCm = 100,
): WallCandidate[] {
  const sx = mapping.width / Math.max(1, mapping.imageWidth)
  const sy = mapping.height / Math.max(1, mapping.imageHeight)
  const candidates: WallCandidate[] = []
  for (const run of runs) {
    const start: Point = {
      x: snap(mapping.x + run.x1 * sx, snapStep),
      y: snap(mapping.y + run.y1 * sy, snapStep),
    }
    const end: Point = {
      x: snap(mapping.x + run.x2 * sx, snapStep),
      y: snap(mapping.y + run.y2 * sy, snapStep),
    }
    const length = Math.hypot(end.x - start.x, end.y - start.y)
    if (length < minLengthCm) continue
    candidates.push({ id: run.id, start, end, selected: false, length })
  }
  const deduped: WallCandidate[] = []
  for (const candidate of candidates) {
    const duplicate = deduped.some(
      (item) =>
        Math.abs(item.start.x - candidate.start.x) <= snapStep / 2 &&
        Math.abs(item.start.y - candidate.start.y) <= snapStep / 2 &&
        Math.abs(item.end.x - candidate.end.x) <= snapStep / 2 &&
        Math.abs(item.end.y - candidate.end.y) <= snapStep / 2,
    )
    if (!duplicate) deduped.push(candidate)
  }
  return deduped
}
