import type { RoiTool, ViewportRoi } from '@pji-workbench/domain-science'
import type { Point, Size } from '@pji-workbench/viewport'

export type RegionGeometry = ViewportRoi['geometry']

/** The points a person can take hold of. */
export function regionHandles(geometry: RegionGeometry): readonly Point[] {
  if (geometry.kind === 'point') return [geometry.point]
  if (geometry.kind === 'line-segment') return [geometry.start, geometry.end]
  if (geometry.kind === 'polyline' || geometry.kind === 'polygon') return geometry.points
  if (geometry.kind === 'rectangle') {
    return [
      { x: geometry.x, y: geometry.y },
      { x: geometry.x + geometry.width, y: geometry.y },
      { x: geometry.x + geometry.width, y: geometry.y + geometry.height },
      { x: geometry.x, y: geometry.y + geometry.height },
    ]
  }
  return [
    { x: geometry.center.x - geometry.radiusX, y: geometry.center.y },
    { x: geometry.center.x, y: geometry.center.y - geometry.radiusY },
    { x: geometry.center.x + geometry.radiusX, y: geometry.center.y },
    { x: geometry.center.x, y: geometry.center.y + geometry.radiusY },
  ]
}

function inside(point: Point, image: Size): Point {
  return {
    x: Math.max(0, Math.min(image.width, point.x)),
    y: Math.max(0, Math.min(image.height, point.y)),
  }
}

/**
 * Edges on whole pixels. Rounding takes exactly the pixels whose center lies between the two
 * corners, and at least one pixel in each direction.
 */
function rectangle(first: Point, second: Point, image: Size): RegionGeometry {
  const edges = (a: number, b: number, length: number): readonly [number, number] => {
    const low = Math.min(length - 1, Math.round(Math.min(a, b)))
    return [low, Math.max(1, Math.round(Math.max(a, b)) - low)]
  }
  const [x, width] = edges(first.x, second.x, image.width)
  const [y, height] = edges(first.y, second.y, image.height)
  return { kind: 'rectangle', x, y, width, height }
}

function ellipse(first: Point, second: Point): RegionGeometry {
  return {
    kind: 'ellipse',
    center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
    radiusX: Math.max(0.5, Math.abs(second.x - first.x)) / 2,
    radiusY: Math.max(0.5, Math.abs(second.y - first.y)) / 2,
  }
}

/** The region between the two ends of a drag. */
export function drawnRegion(
  tool: RoiTool,
  from: Point,
  to: Point,
  image: Size,
): RegionGeometry | undefined {
  const start = inside(from, image)
  const end = inside(to, image)
  if (tool === 'point')
    return to.x >= 0 && to.y >= 0 && to.x < image.width && to.y < image.height
      ? { kind: 'point', point: to }
      : undefined
  if (start.x === end.x && start.y === end.y) return undefined
  if (tool === 'line') return { kind: 'line-segment', start, end }
  if (start.x === end.x || start.y === end.y) return undefined
  if (tool === 'rectangle') return rectangle(start, end, image)
  return tool === 'ellipse' ? ellipse(start, end) : undefined
}

/** Fewest corners that make a region. */
export function cornersNeeded(tool: RoiTool): number {
  return tool === 'polygon' ? 3 : 2
}

/** The region through the corners that were clicked so far. */
export function corneredRegion(
  tool: RoiTool,
  corners: readonly Point[],
  image: Size,
): RegionGeometry {
  const points = corners.map((corner) => inside(corner, image))
  return tool === 'polygon' && points.length > 2
    ? { kind: 'polygon', points }
    : { kind: 'polyline', points }
}

/** Move one handle. The opposite corner or side stays where it is. */
export function moveRegionHandle(
  geometry: RegionGeometry,
  handle: number,
  target: Point,
  image: Size,
): RegionGeometry {
  const point = inside(target, image)
  switch (geometry.kind) {
    case 'point':
      return drawnRegion('point', target, target, image) ?? geometry
    case 'line-segment':
      return handle === 0 ? { ...geometry, start: point } : { ...geometry, end: point }
    case 'polyline':
    case 'polygon':
      return {
        ...geometry,
        points: geometry.points.map((corner, index) => (index === handle ? point : corner)),
      }
    case 'rectangle':
      return rectangle(regionHandles(geometry)[(handle + 2) % 4] ?? point, point, image)
    case 'ellipse': {
      const left = geometry.center.x - geometry.radiusX
      const right = geometry.center.x + geometry.radiusX
      const top = geometry.center.y - geometry.radiusY
      const bottom = geometry.center.y + geometry.radiusY
      return handle % 2 === 0
        ? ellipse({ x: handle === 0 ? right : left, y: top }, { x: point.x, y: bottom })
        : ellipse({ x: left, y: handle === 1 ? bottom : top }, { x: right, y: point.y })
    }
  }
}

/** The region, moved as a whole. It stops at the edge of the image. */
export function moveRegion(geometry: RegionGeometry, by: Point, image: Size): RegionGeometry {
  if (geometry.kind === 'point') {
    const point = { x: geometry.point.x + by.x, y: geometry.point.y + by.y }
    return drawnRegion('point', point, point, image) ?? geometry
  }
  const handles = regionHandles(geometry)
  const step = (values: readonly number[], length: number, wanted: number): number =>
    Math.max(-Math.min(...values), Math.min(length - Math.max(...values), wanted))
  const x = step(
    handles.map((point) => point.x),
    image.width,
    by.x,
  )
  const y = step(
    handles.map((point) => point.y),
    image.height,
    by.y,
  )
  const moved = (point: Point): Point => ({ x: point.x + x, y: point.y + y })
  switch (geometry.kind) {
    case 'line-segment':
      return { ...geometry, start: moved(geometry.start), end: moved(geometry.end) }
    case 'polyline':
    case 'polygon':
      return { ...geometry, points: geometry.points.map(moved) }
    case 'rectangle':
      return { ...geometry, x: geometry.x + x, y: geometry.y + y }
    case 'ellipse':
      return { ...geometry, center: moved(geometry.center) }
  }
}

/** A region for a person without a mouse: in the middle of the view, a quarter of it wide. */
export function regionInTheMiddle(
  tool: RoiTool,
  view: Readonly<{ x: number; y: number; width: number; height: number }>,
  image: Size,
): RegionGeometry | undefined {
  const middle = { x: view.x + view.width / 2, y: view.y + view.height / 2 }
  const half = Math.max(1, Math.min(view.width, view.height) / 8)
  const at = (x: number, y: number): Point => ({ x: middle.x + x * half, y: middle.y + y * half })
  if (tool === 'line') return drawnRegion(tool, at(-1, 0), at(1, 0), image)
  if (tool === 'polygon') return corneredRegion(tool, [at(0, -1), at(1, 1), at(-1, 1)], image)
  if (tool === 'polyline') return corneredRegion(tool, [at(-1, 0), at(0, -1), at(1, 0)], image)
  return drawnRegion(
    tool,
    tool === 'point' ? middle : at(-1, -1),
    tool === 'point' ? middle : at(1, 1),
    image,
  )
}
