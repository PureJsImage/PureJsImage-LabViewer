import {
  type AxisDescriptor,
  formatArea,
  formatCount,
  formatLength,
  formatPosition,
  formatSize,
} from '@pji-workbench/contracts'
import type { RegionGeometry } from '../../region-editing.js'
import type { ViewportRoi } from '../../ScientificViewport.js'
import { type ImagePlaces, imagePlaces } from './image-places.js'

interface Point {
  readonly x: number
  readonly y: number
}

const SHAPE_NAMES: Readonly<Record<RegionGeometry['kind'], string>> = {
  point: 'Point',
  'line-segment': 'Line',
  polyline: 'Polyline',
  rectangle: 'Rectangle',
  ellipse: 'Ellipse',
  polygon: 'Polygon',
}

export function shapeName(kind: RegionGeometry['kind']): string {
  return SHAPE_NAMES[kind]
}

/** "Rectangle 1", with the first number that no region of the project has. */
export function nextRegionName(
  kind: RegionGeometry['kind'],
  names: readonly (string | undefined)[],
): string {
  const shape = SHAPE_NAMES[kind]
  const used = new Set(names)
  let number = 1
  while (used.has(`${shape} ${number}`)) number += 1
  return `${shape} ${number}`
}

/** The size of one pixel on the two axes of the screen, when the file or a person gives one. */
export interface PixelSize {
  readonly across: Readonly<{ step: number; unit: string }>
  readonly down: Readonly<{ step: number; unit: string }>
  readonly places: ImagePlaces
}

type Axes = readonly AxisDescriptor[]
type DisplayAxes = readonly [string, string]

/** Pass the axes without a resolution for printing. That one is no size of the object. */
export function pixelSize(
  axes: Axes,
  displayAxes: DisplayAxes,
  sizeFrom: 'file' | 'person' = 'file',
): PixelSize | undefined {
  const [across, down] = displayAxes.map((displayed) => {
    const axis = axes.find(({ id }) => id === displayed)
    return axis?.coordinates.type === 'linear' && axis.unit !== undefined
      ? { step: Math.abs(axis.coordinates.step), unit: axis.unit }
      : undefined
  })
  const places = imagePlaces(axes, displayAxes, sizeFrom)
  return across === undefined || down === undefined || places === undefined
    ? undefined
    : { across, down, places }
}

/**
 * The region in pixels. An imported project can hold regions in the units of the axes. Nothing when
 * the axes of the image cannot place them.
 */
export function regionInPixels(roi: ViewportRoi, axes: Axes): ViewportRoi | undefined {
  if (roi.coordinateSpace === 'pixel') return roi
  const { coordinateSpace: _space, geometry, units, ...rest } = roi
  const [across, down] = roi.axisIds.map((id, index) => {
    const axis = axes.find((candidate) => candidate.id === id)
    return axis?.coordinates.type === 'linear' &&
      axis.coordinates.step !== 0 &&
      axis.unit === units[index]
      ? axis.coordinates
      : undefined
  })
  if (across === undefined || down === undefined) return undefined
  // The library puts the origin of an axis in the middle of the first pixel.
  const pixel = ({ x, y }: Point): Point => ({
    x: (x - across.origin) / across.step + 0.5,
    y: (y - down.origin) / down.step + 0.5,
  })
  const shape = (): RegionGeometry => {
    switch (geometry.kind) {
      case 'point':
        return { kind: 'point', point: pixel(geometry.point) }
      case 'line-segment':
        return { kind: 'line-segment', start: pixel(geometry.start), end: pixel(geometry.end) }
      case 'polyline':
      case 'polygon':
        return { kind: geometry.kind, points: geometry.points.map(pixel) }
      case 'rectangle': {
        const first = pixel(geometry)
        const last = pixel({ x: geometry.x + geometry.width, y: geometry.y + geometry.height })
        return {
          kind: 'rectangle',
          x: Math.min(first.x, last.x),
          y: Math.min(first.y, last.y),
          width: Math.abs(last.x - first.x),
          height: Math.abs(last.y - first.y),
        }
      }
      case 'ellipse':
        return {
          kind: 'ellipse',
          center: pixel(geometry.center),
          radiusX: Math.abs(geometry.radiusX / across.step),
          radiusY: Math.abs(geometry.radiusY / down.step),
        }
    }
  }
  return { ...rest, coordinateSpace: 'pixel', geometry: shape() }
}

/** One line of the table below a number. `detail` stands smaller below the value. */
export interface ShapeFact {
  readonly label: string
  readonly value: string
  readonly detail?: string
}

function distance(points: readonly Point[], stepX = 1, stepY = 1): number {
  return points.slice(1).reduce((total, point, index) => {
    const before = points[index]
    return before === undefined
      ? total
      : total + Math.hypot((point.x - before.x) * stepX, (point.y - before.y) * stepY)
  }, 0)
}

/** The length of a line, in pixels or in the unit of `size`. An area has none. */
export function regionLength(
  geometry: RegionGeometry,
  { x, y }: Readonly<{ x: number; y: number }> = { x: 1, y: 1 },
): number | undefined {
  if (geometry.kind === 'line-segment') return distance([geometry.start, geometry.end], x, y)
  return geometry.kind === 'polyline' ? distance(geometry.points, x, y) : undefined
}

/** Twice the area, with the sign of the direction of the corners. */
function doubleArea(points: readonly Point[]): number {
  return points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length] ?? point
    return sum + point.x * next.y - next.x * point.y
  }, 0)
}

function centerOfArea(points: readonly Point[]): Point | undefined {
  const area = doubleArea(points)
  if (area === 0) return undefined
  const sum = points.reduce(
    (total, point, index) => {
      const next = points[(index + 1) % points.length] ?? point
      const part = point.x * next.y - next.x * point.y
      return { x: total.x + (point.x + next.x) * part, y: total.y + (point.y + next.y) * part }
    },
    { x: 0, y: 0 },
  )
  return { x: sum.x / (3 * area), y: sum.y / (3 * area) }
}

/** Which side of the line from `a` to `b` a point lies on. Zero is on the line. */
function side(a: Point, b: Point, { x, y }: Point): number {
  return Math.sign((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x))
}

const isBetween = (a: Point, b: Point, { x, y }: Point): boolean =>
  x >= Math.min(a.x, b.x) &&
  x <= Math.max(a.x, b.x) &&
  y >= Math.min(a.y, b.y) &&
  y <= Math.max(a.y, b.y)

function isMeeting(a: Point, b: Point, c: Point, d: Point): boolean {
  const [onC, onD, onA, onB] = [side(a, b, c), side(a, b, d), side(c, d, a), side(c, d, b)]
  return (
    (onC * onD < 0 && onA * onB < 0) ||
    (onC === 0 && isBetween(a, b, c)) ||
    (onD === 0 && isBetween(a, b, d)) ||
    (onA === 0 && isBetween(c, d, a)) ||
    (onB === 0 && isBetween(c, d, b))
  )
}

/** An outline that crosses or touches itself. The area from its corners is then wrong. */
function crossesItself(given: readonly Point[]): boolean {
  const points = given.filter((point, index) => {
    const before = given.at(index - 1)
    return before === undefined || point.x !== before.x || point.y !== before.y
  })
  const { length } = points
  const at = (index: number): Point => points[index % length] as Point
  for (let first = 0; first < length; first += 1)
    for (let second = first + 2; second < length; second += 1) {
      // The last side and the first one share a corner.
      if (first === 0 && second === length - 1) continue
      if (isMeeting(at(first), at(first + 1), at(second), at(second + 1))) return true
    }
  return false
}

export interface RegionArea {
  readonly pixels: number
  /** The pixels were counted, because the outline crosses itself. */
  readonly isCounted?: true
}

/**
 * The area in pixels. `counted` is the number of pixels that the numbers of the region are made
 * from. Without it there is no area for an outline that crosses itself.
 */
export function regionArea(
  geometry: RegionGeometry,
  counted: number | undefined,
): RegionArea | undefined {
  switch (geometry.kind) {
    case 'rectangle':
      return { pixels: geometry.width * geometry.height }
    case 'ellipse':
      return { pixels: Math.PI * geometry.radiusX * geometry.radiusY }
    case 'polygon':
      if (!crossesItself(geometry.points))
        return { pixels: Math.abs(doubleArea(geometry.points)) / 2 }
      return counted === undefined ? undefined : { pixels: counted, isCounted: true }
    default:
      return undefined
  }
}

/** The approximation of Ramanujan. */
function ellipseOutline(a: number, b: number): number {
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))
}

/** Lengths and areas need the same unit on both axes. */
export function commonUnit(size: PixelSize | undefined) {
  return size !== undefined && size.across.unit === size.down.unit
    ? { unit: size.across.unit, x: size.across.step, y: size.down.step }
    : undefined
}

function lengthFact(
  label: string,
  pixels: number,
  physical: number | undefined,
  unit: string | undefined,
): ShapeFact {
  // A hand gives no more than a tenth of a pixel, and zeros behind it would say more.
  const plain = `${pixelText(pixels)} px`
  return physical === undefined || unit === undefined
    ? { label, value: plain }
    : { label, value: formatLength(physical, unit), detail: plain }
}

function areaFacts(
  area: RegionArea | undefined,
  size: PixelSize | undefined,
): readonly ShapeFact[] {
  if (area === undefined) return []
  const { isCounted, pixels } = area
  const common = commonUnit(size)
  const value =
    common === undefined
      ? formatArea(pixels, 'px')
      : formatArea(pixels * common.x * common.y, common.unit)
  return [
    {
      label: 'Area',
      value,
      ...(isCounted ? { detail: 'from the counted pixels, as the outline crosses itself' } : {}),
    },
  ]
}

function sizeFact(width: number, height: number, size: PixelSize | undefined): ShapeFact {
  const plain = formatSize(width, height, 'px')
  if (size === undefined) return { label: 'Size', value: plain }
  const { across, down } = size
  const value =
    across.unit === down.unit
      ? formatSize(width * across.step, height * down.step, across.unit)
      : `${formatLength(width * across.step, across.unit)} × ${formatLength(height * down.step, down.unit)}`
  return { label: 'Size', value, detail: plain }
}

/** "340" or "13.5": a tenth of a pixel, and no zero behind a whole one. */
function pixelText(value: number): string {
  const tenth = Number(value.toFixed(1))
  return Number.isInteger(tenth)
    ? formatCount(tenth)
    : formatPosition(tenth, 1, 'px').replace(/ px$/u, '')
}

/** A place in the units of the file, as the line at the bottom gives it. */
function placeFact(label: string, point: Point, size: PixelSize | undefined): ShapeFact {
  if (size === undefined) {
    const text = [point.x, point.y].map(pixelText).join(', ')
    return { label, value: `${text} px`, detail: 'from the image corner' }
  }
  const [first, second] = size.places.texts(point)
  // "6.883, 11.337 nm": one unit behind both numbers.
  const unit = second.slice(second.lastIndexOf(' '))
  const isShared = unit.startsWith(' ') && first.endsWith(unit)
  return {
    label,
    value: `${isShared ? first.slice(0, -unit.length) : first}, ${second}`,
    detail: size.places.from,
  }
}

/** The pixel that a point reads. */
export function pixelOf({ x, y }: Point): Point {
  return { x: Math.floor(x), y: Math.floor(y) }
}

/**
 * The shape itself: its size, its length, its place. `counted` are the pixels that were read. Only
 * the area of an outline that crosses itself needs them.
 */
export function shapeFacts(
  geometry: RegionGeometry,
  size: PixelSize | undefined,
  counted?: number,
): readonly ShapeFact[] {
  const common = commonUnit(size)
  const area = areaFacts(regionArea(geometry, counted), size)
  const outline = (points: readonly Point[], label: string): ShapeFact =>
    lengthFact(
      label,
      distance(points),
      common && distance(points, common.x, common.y),
      common?.unit,
    )
  switch (geometry.kind) {
    case 'point': {
      const { x, y } = pixelOf(geometry.point)
      return [
        { label: 'Pixel', value: `${formatCount(x)}, ${formatCount(y)}` },
        ...(size === undefined ? [] : [placeFact('Position', geometry.point, size)]),
      ]
    }
    case 'line-segment':
      return [
        outline([geometry.start, geometry.end], 'Length'),
        placeFact('Start', geometry.start, size),
        placeFact('End', geometry.end, size),
      ]
    case 'polyline':
      return [outline(geometry.points, 'Length')]
    case 'rectangle':
      return [
        sizeFact(geometry.width, geometry.height, size),
        ...area,
        placeFact('Top left corner', geometry, size),
      ]
    case 'ellipse': {
      const { center, radiusX, radiusY } = geometry
      return [
        sizeFact(2 * radiusX, 2 * radiusY, size),
        ...area,
        lengthFact(
          'Perimeter',
          ellipseOutline(radiusX, radiusY),
          common && ellipseOutline(radiusX * common.x, radiusY * common.y),
          common?.unit,
        ),
        placeFact('Center', center, size),
      ]
    }
    case 'polygon': {
      const [first] = geometry.points
      const closed = first === undefined ? geometry.points : [...geometry.points, first]
      // The corners of an outline that crosses itself give no center of its pixels.
      const center = crossesItself(geometry.points) ? undefined : centerOfArea(geometry.points)
      return [
        ...area,
        outline(closed, 'Perimeter'),
        ...(center === undefined ? [] : [placeFact('Center', center, size)]),
      ]
    }
  }
}

/** The pixels that the numbers of a region are made from, or nothing for a line. */
export function regionBounds(
  geometry: RegionGeometry,
): Readonly<{ x: number; y: number; width: number; height: number }> | undefined {
  switch (geometry.kind) {
    case 'point':
      return { ...pixelOf(geometry.point), width: 1, height: 1 }
    case 'rectangle': {
      const x = Math.round(geometry.x)
      const y = Math.round(geometry.y)
      return {
        x,
        y,
        width: Math.round(geometry.x + geometry.width) - x,
        height: Math.round(geometry.y + geometry.height) - y,
      }
    }
    case 'ellipse': {
      const { center, radiusX, radiusY } = geometry
      return {
        x: center.x - radiusX,
        y: center.y - radiusY,
        width: 2 * radiusX,
        height: 2 * radiusY,
      }
    }
    case 'polygon': {
      const xs = geometry.points.map(({ x }) => x)
      const ys = geometry.points.map(({ y }) => y)
      const x = Math.min(...xs)
      const y = Math.min(...ys)
      return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
    }
    default:
      return undefined
  }
}
