import type { DatasetDescriptor, PlaneSelection, Region } from '@pji-workbench/contracts'
import { type RegionGeometry, regionHandles } from '../../region-editing.js'

/** A place along one axis: pixel of the full image = `scale` × pixel of the level + `offset`. */
interface LevelAxis {
  readonly scale: number
  readonly offset: number
  /** How many pixels the full image has along this axis. */
  readonly length: number
}

/** How the pixels of a smaller level lie on the full image. Regions are always in the full image. */
export interface LevelGrid {
  readonly level: number
  readonly across: LevelAxis
  readonly down: LevelAxis
}

interface Point {
  readonly x: number
  readonly y: number
}

type Levels = Pick<DatasetDescriptor, 'axes' | 'levels'>

function levelAxis({ axes, levels }: Levels, level: number, axisId: string): LevelAxis {
  const axis = axes.find(({ id }) => id === axisId)
  const shown = levels.find((candidate) => candidate.level === level)
  const length = axis?.length ?? 1
  const size = shown?.axisLengths.find((candidate) => candidate.axisId === axisId)?.length
  if (axis === undefined || size === undefined || size === length)
    return { scale: 1, offset: 0, length }
  const own = shown?.axisCoordinates?.find((candidate) => candidate.axisId === axisId)?.coordinates
  if (own?.type === 'linear' && axis.coordinates.type === 'linear' && axis.coordinates.step !== 0) {
    const { origin, step } = axis.coordinates
    const scale = own.step / step
    // The origin is the middle of the first pixel. Many files give every level the same origin:
    // they leave out the half pixel between two levels, and both images start at one edge.
    const offset = own.origin === origin ? 0 : (own.origin - origin) / step + (1 - scale) / 2
    // Each level shows the whole image. A step that says something else is not used.
    if (Math.abs(offset) <= scale && Math.abs(size * scale + offset - length) <= scale)
      return { scale, offset, length }
  }
  const ratio = length / size
  const whole = Math.round(ratio)
  return { scale: Math.abs(size * whole - length) < whole ? whole : ratio, offset: 0, length }
}

/** Nothing when the full image is on the screen. A result often has no smaller levels. */
export function levelGrid(
  dataset: Levels,
  { displayAxes: [across, down], resolutionLevel: level }: PlaneSelection,
): LevelGrid | undefined {
  if (level === 0 || !dataset.levels.some((one) => one.level === level)) return undefined
  return {
    level,
    across: levelAxis(dataset, level, across),
    down: levelAxis(dataset, level, down),
  }
}

/** The axes of the full image with the pixel size and the origin of a level. */
export function axesOfLevel(
  axes: DatasetDescriptor['axes'],
  [acrossId, downId]: PlaneSelection['displayAxes'],
  { across, down }: LevelGrid,
): DatasetDescriptor['axes'] {
  return axes.map((axis) => {
    const level = axis.id === acrossId ? across : axis.id === downId ? down : undefined
    if (level === undefined || axis.coordinates.type !== 'linear') return axis
    const { origin, step } = axis.coordinates
    return {
      ...axis,
      coordinates: {
        type: 'linear',
        origin: origin + (level.offset + (level.scale - 1) / 2) * step,
        step: step * level.scale,
      },
    }
  })
}

function moved(
  geometry: RegionGeometry,
  x: (value: number) => number,
  y: (value: number) => number,
): RegionGeometry {
  const place = (point: Point): Point => ({ x: x(point.x), y: y(point.y) })
  switch (geometry.kind) {
    case 'point':
      return { kind: 'point', point: place(geometry.point) }
    case 'line-segment':
      return { kind: 'line-segment', start: place(geometry.start), end: place(geometry.end) }
    case 'polyline':
    case 'polygon':
      return { kind: geometry.kind, points: geometry.points.map(place) }
    case 'rectangle':
      return {
        kind: 'rectangle',
        ...place(geometry),
        width: x(geometry.x + geometry.width) - x(geometry.x),
        height: y(geometry.y + geometry.height) - y(geometry.y),
      }
    case 'ellipse': {
      const { center, radiusX, radiusY } = geometry
      return {
        kind: 'ellipse',
        center: place(center),
        radiusX: x(center.x + radiusX) - x(center.x),
        radiusY: y(center.y + radiusY) - y(center.y),
      }
    }
  }
}

/** A region of the full image, as the image area draws it at this level. */
export function atLevel(geometry: RegionGeometry, grid: LevelGrid | undefined): RegionGeometry {
  if (grid === undefined) return geometry
  const { across, down } = grid
  return moved(
    geometry,
    (value) => (value - across.offset) / across.scale,
    (value) => (value - down.offset) / down.scale,
  )
}

/** A rectangle of the full image, as it lies at this level. */
export function placeAtLevel(place: Region, grid: LevelGrid | undefined): Region {
  const shown = atLevel({ kind: 'rectangle', ...place }, grid)
  return shown.kind === 'rectangle' ? shown : place
}

/**
 * A region that was drawn at this level, in the full image. `before` is the region that was changed:
 * its edges and corners that a person did not move stay exactly where they are.
 */
export function inFullImage(
  geometry: RegionGeometry,
  grid: LevelGrid | undefined,
  before?: RegionGeometry,
): RegionGeometry {
  if (grid === undefined) return geometry
  const { kind } = geometry
  const along =
    (axis: 'x' | 'y', { length, offset, scale }: LevelAxis) =>
    (value: number): number => {
      const kept = (before === undefined ? [] : regionHandles(before))
        .map((point) => point[axis])
        .find((place) => {
          const shown = (place - offset) / scale
          // Edges of a rectangle are on whole pixels of the level as soon as one of them moves.
          return Math.abs((kind === 'rectangle' ? Math.round(shown) : shown) - value) < 1e-6
        })
      if (kept !== undefined) return kept
      const place = Math.max(0, Math.min(length, value * scale + offset))
      return kind === 'rectangle' ? Math.round(place) : place
    }
  return moved(geometry, along('x', grid.across), along('y', grid.down))
}
