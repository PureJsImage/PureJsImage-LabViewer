import type { AxisDescriptor, DatasetDescriptor } from '@pji-workbench/contracts'
import type { SourceIdentityDecision, WorkspaceSnapshot } from '@pji-workbench/workspace'

type Region = WorkspaceSnapshot['analysis']['roiSet']['rois'][number]
type Geometry = Region['geometry']
type Point = Readonly<{ x: number; y: number }>

/** Version 1.0.0 of these readers gave the bottom line of a scan first. Now the top line is first. */
const TURNED: ReadonlySet<string> = new Set([
  'purejsimage/igor-binary-wave',
  'purejsimage/jpk',
  'purejsimage/nanonis-3ds',
  'purejsimage/nid',
])
/** Version 1.0.0 of these readers turned or mirrored some scans and not others. */
const UNCERTAIN: ReadonlySet<string> = new Set(['purejsimage/nanonis-sxm', 'purejsimage/nanoscope'])
const AXIS = 'y'

export interface TurnedRows {
  readonly snapshot: WorkspaceSnapshot
  readonly text: string
  /** True when the saved regions lie on the same part of the scan as before. */
  readonly hasTurnedRegions: boolean
}

/**
 * A reader can give the rows of a scan in the opposite order now, and then a saved region would
 * measure another place. This gives the same project with its regions turned with the image, and a
 * text that says so. Undefined when the rows are as before.
 */
export function projectWithTurnedRows(
  snapshot: WorkspaceSnapshot,
  opened: DatasetDescriptor,
  identity: SourceIdentityDecision | undefined,
): TurnedRows | undefined {
  if (
    identity?.kind !== 'reader-updated' ||
    identity.expected.kind !== 'scientific-dataset' ||
    identity.expected.reader.version !== '1.0.0'
  )
    return undefined
  const { id } = identity.expected.reader
  if (UNCERTAIN.has(id))
    return {
      snapshot,
      text: 'This version shows some scans turned or mirrored, compared to the version before.',
      hasTurnedRegions: false,
    }
  const { active } = snapshot
  const saved = snapshot.datasets.find((dataset) => dataset.id === active?.datasetReferenceId)
  const before = saved?.descriptor.axes.find((axis) => axis.id === AXIS)
  const now = opened.axes.find((axis) => axis.id === AXIS)
  if (!TURNED.has(id) || saved === undefined || before === undefined || now === undefined)
    return undefined
  // A file that stores its top line first was never turned. Its positions go the same way as before.
  if (direction(before) === 0 || direction(before) !== -direction(now)) return undefined

  const text =
    'This version shows the top line of the scan first, so the rows are in the opposite order now.'
  const { rois } = snapshot.analysis.roiSet
  const isCertain =
    snapshot.sources.length === 1 &&
    active?.plane.displayAxes.includes(AXIS) === true &&
    rois.every(
      ({ axisIds, coordinateSpace }) => coordinateSpace === 'pixel' && axisIds.includes(AXIS),
    )
  if (!isCertain) return { snapshot, text, hasTurnedRegions: false }
  return {
    text: rois.length === 0 ? text : `${text} The saved regions were turned with the image.`,
    hasTurnedRegions: true,
    snapshot: {
      ...snapshot,
      // With the new description the regions are not turned a second time.
      datasets: snapshot.datasets.map((dataset) =>
        dataset === saved ? { ...dataset, descriptor: opened } : dataset,
      ),
      analysis: {
        ...snapshot.analysis,
        roiSet: {
          ...snapshot.analysis.roiSet,
          rois: rois.map((region) => ({
            ...region,
            geometry: turned(region.geometry, region.axisIds[0] === AXIS ? 'x' : 'y', now.length),
          })),
        },
      },
    },
  }
}

/** 1 when the positions grow along an axis, -1 when they fall, and 0 when nobody knows. */
function direction({ coordinates, length }: AxisDescriptor): number {
  if (length < 2) return 0
  if (coordinates.type === 'linear') return Math.sign(coordinates.step)
  if (coordinates.type !== 'lookup') return 0
  const [first] = coordinates.values
  const last = coordinates.values.at(-1)
  return typeof first === 'number' && typeof last === 'number' ? Math.sign(last - first) : 0
}

/** The same shape on an image whose pixels along `side` are in the opposite order. */
function turned(geometry: Geometry, side: 'x' | 'y', length: number): Geometry {
  const place = (point: Point): Point => ({ ...point, [side]: length - point[side] })
  switch (geometry.kind) {
    case 'point': {
      // A whole number is a pixel here, and not the edge between two of them.
      const pixel = Math.floor(geometry.point[side])
      const moved = length - 1 - pixel + (geometry.point[side] - pixel)
      return { ...geometry, point: { ...geometry.point, [side]: moved } }
    }
    case 'rectangle': {
      const extent = side === 'x' ? geometry.width : geometry.height
      return { ...geometry, [side]: length - geometry[side] - extent }
    }
    case 'ellipse':
      return { ...geometry, center: place(geometry.center) }
    case 'line-segment':
      return { ...geometry, start: place(geometry.start), end: place(geometry.end) }
    case 'polygon':
    case 'polyline':
      return { ...geometry, points: geometry.points.map(place) }
  }
}
