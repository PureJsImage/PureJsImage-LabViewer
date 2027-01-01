import {
  type AxisDescriptor,
  formatArea,
  formatCount,
  formatLength,
  formatPosition,
  formatSize,
  formatValue,
  type OpenedDatasetDescriptor,
  printResolution,
} from '@pji-workbench/contracts'
import type { RegionGeometry } from '../../region-editing.js'
import type { ViewportRoi } from '../../ScientificViewport.js'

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
}

type Axes = readonly AxisDescriptor[]
type DisplayAxes = readonly [string, string]

/** Pass the axes without a resolution for printing. That one is no size of the object. */
export function pixelSize(axes: Axes, displayAxes: DisplayAxes): PixelSize | undefined {
  const [across, down] = displayAxes.map((displayed) => {
    const axis = axes.find(({ id }) => id === displayed)
    return axis?.coordinates.type === 'linear' && axis.unit !== undefined
      ? { step: Math.abs(axis.coordinates.step), unit: axis.unit }
      : undefined
  })
  return across === undefined || down === undefined ? undefined : { across, down }
}

/** "20.25 pm per pixel". */
export function pixelSizeText({ across, down }: PixelSize): string {
  if (across.unit !== down.unit)
    return `${formatValue(across.step, across.unit)} across and ${formatValue(down.step, down.unit)} down per pixel`
  // Two sizes that differ only behind the fourth digit are one size for a person.
  return across.step.toPrecision(4) === down.step.toPrecision(4)
    ? `${formatValue(across.step, across.unit)} per pixel`
    : `${formatSize(across.step, down.step, across.unit)} per pixel`
}

/** "Print resolution 271 dpi", for a file that has one and no size of a pixel. */
export function printResolutionText(
  dataset: OpenedDatasetDescriptor['dataset'],
  displayAxes: DisplayAxes,
): string | undefined {
  const axis = dataset.axes.find(({ id }) => id === displayAxes[0])
  const dpi = axis === undefined ? undefined : printResolution(dataset, axis)
  return dpi === undefined ? undefined : `Print resolution ${formatCount(Math.round(dpi))} dpi`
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

/** The length of a line in pixels. An area has none. */
export function regionLength(geometry: RegionGeometry): number | undefined {
  if (geometry.kind === 'line-segment') return distance([geometry.start, geometry.end])
  return geometry.kind === 'polyline' ? distance(geometry.points) : undefined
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

/** The approximation of Ramanujan. */
function ellipseOutline(a: number, b: number): number {
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))
}

/** Lengths and areas need the same unit on both axes. */
function commonUnit(size: PixelSize | undefined) {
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
  // A hand gives no more than a tenth of a pixel, and "20.00 px" would say more.
  const plain = formatLength(Number(pixels.toFixed(1)), 'px')
  return physical === undefined || unit === undefined
    ? { label, value: plain }
    : { label, value: formatLength(physical, unit), detail: plain }
}

function areaFact(pixels: number, size: PixelSize | undefined): ShapeFact {
  const common = commonUnit(size)
  const plain = formatArea(pixels, 'px')
  return common === undefined
    ? { label: 'Area', value: plain }
    : { label: 'Area', value: formatArea(pixels * common.x * common.y, common.unit) }
}

export function sizeFact(width: number, height: number, size: PixelSize | undefined): ShapeFact {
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

/** A place counted from the corner of the image. The file can name another zero, which is not used. */
function placeFact(label: string, point: Point, size: PixelSize | undefined): ShapeFact {
  if (size === undefined) {
    const text = [point.x, point.y].map(pixelText).join(', ')
    return { label, value: `${text} px`, detail: 'from the image corner' }
  }
  const { across, down } = size
  const x = point.x * across.step
  const y = point.y * down.step
  if (across.unit !== down.unit)
    return {
      label,
      value: `${formatPosition(x, across.step, across.unit)}, ${formatPosition(y, down.step, down.unit)}`,
      detail: 'from the image corner',
    }
  const larger = Math.max(Math.abs(x), Math.abs(y))
  const first = formatPosition(x, across.step, across.unit, larger)
  const second = formatPosition(y, down.step, down.unit, larger)
  // "6.883, 11.337 nm": one unit behind both numbers.
  const unit = second.slice(second.lastIndexOf(' '))
  return {
    label,
    value: `${unit.startsWith(' ') && first.endsWith(unit) ? first.slice(0, -unit.length) : first}, ${second}`,
    detail: 'from the image corner',
  }
}

/** The pixel that a point reads. */
export function pixelOf({ x, y }: Point): Point {
  return { x: Math.floor(x), y: Math.floor(y) }
}

/** The shape itself: its size, its length, its place. None of it reads a sample. */
export function shapeFacts(
  geometry: RegionGeometry,
  size: PixelSize | undefined,
): readonly ShapeFact[] {
  const common = commonUnit(size)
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
        areaFact(geometry.width * geometry.height, size),
        placeFact('Top left corner', geometry, size),
      ]
    case 'ellipse': {
      const { center, radiusX, radiusY } = geometry
      return [
        sizeFact(2 * radiusX, 2 * radiusY, size),
        areaFact(Math.PI * radiusX * radiusY, size),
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
      const center = centerOfArea(geometry.points)
      return [
        areaFact(Math.abs(doubleArea(geometry.points)) / 2, size),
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
