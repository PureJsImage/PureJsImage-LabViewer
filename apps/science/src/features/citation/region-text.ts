import { formatCount, type PlaneSelection } from '@pji-workbench/contracts'
import type { RegionGeometry } from '../../region-editing.js'
import { pixelOf, regionBounds, type ShapeFact } from '../measure/region-shape.js'
import { NO_NUMBER, noNumberText, type RegionValue } from '../measure/region-values.js'

interface CopiedFile {
  readonly kind: string
  readonly name: string
  readonly bytes: number
  readonly sha256?: string | undefined
}

/** Everything that the text of one region names. */
interface CopiedRegion {
  readonly geometry: RegionGeometry
  readonly facts: readonly ShapeFact[]
  readonly value?: RegionValue | undefined
  /** As the file writes it. The full number goes with it, and not with a prefix. */
  readonly unit?: string | undefined
  /** "20.25 pm per pixel, from the file". */
  readonly pixelSize?: string | undefined
  /** The image in the file and its plane, when there is more than one. */
  readonly plane: readonly string[]
  /** Left out for a source that is not one file. */
  readonly file?: CopiedFile | undefined
  /** What was measured when it is not the file itself. */
  readonly result?: string | undefined
  readonly source: string
  readonly version: string
}

const at = ({ x, y }: { readonly x: number; readonly y: number }) => `x ${tenth(x)}, y ${tenth(y)}`
const tenth = (value: number) => String(Number(value.toFixed(1)))

function shapeText(geometry: RegionGeometry): string {
  switch (geometry.kind) {
    case 'point':
      return `Point: ${at(pixelOf(geometry.point))}`
    case 'line-segment':
      return `Line: from ${at(geometry.start)} to ${at(geometry.end)} px`
    case 'polyline':
      return `Polyline: ${geometry.points.map(at).join('; ')} px`
    case 'rectangle': {
      const { x, y, width, height } = regionBounds(geometry) ?? geometry
      return `Rectangle: x ${x}, y ${y}, width ${width}, height ${height} px`
    }
    case 'ellipse':
      return `Ellipse: center ${at(geometry.center)}, width ${tenth(2 * geometry.radiusX)}, height ${tenth(2 * geometry.radiusY)} px`
    case 'polygon':
      return `Polygon: ${geometry.points.map(at).join('; ')} px`
  }
}

function numberText(
  geometry: RegionGeometry,
  value: RegionValue,
  unit: string | undefined,
): string {
  if (value.value === undefined) return noNumberText(value)
  const name = geometry.kind === 'point' ? 'Value' : 'Mean'
  const amount = `${name} ${value.value}${unit === undefined ? ' (no unit in the file)' : ` ${unit}`}`
  if (geometry.kind === 'point') return `${amount}.`
  const missing = value.missing === 0 ? 'none missing' : `${value.missing} ${NO_NUMBER}`
  return `${amount}, ${value.samples} samples, ${missing}.`
}

/** The planes of a stack count from 1, as on the screen. */
export function planeText(
  axes: readonly Readonly<{ id: string; name?: string; length: number }>[],
  { fixedIndices }: PlaneSelection,
): readonly string[] {
  return fixedIndices.flatMap(({ axisId, index }) => {
    const axis = axes.find(({ id }) => id === axisId)
    return axis === undefined || axis.length < 2
      ? []
      : [`${axis.name ?? axis.id} ${formatCount(index + 1)} of ${formatCount(axis.length)}`]
  })
}

/** One number with everything that is needed to find it again, for a notebook or a message. */
export function regionText(region: CopiedRegion): string {
  const { facts, file, geometry, pixelSize, plane, result, source, unit, value, version } = region
  // A point has its place already, and the places of the others stand in pixels.
  const sizes = facts.filter(
    ({ label }) =>
      ['Length', 'Area', 'Perimeter'].includes(label) ||
      // Without a pixel size the shape says it already.
      (label === 'Size' && pixelSize !== undefined),
  )
  const scaled = pixelSize === undefined ? '' : ` at ${pixelSize}`
  const shape = sizes
    .filter(({ label }) => !(geometry.kind === 'rectangle' && label === 'Area'))
    .map(({ detail, label, value: text }) =>
      label === 'Size'
        ? text
        : // The other details give the same length again in pixels.
          `${label} ${text}${label === 'Area' && detail !== undefined ? ` (${detail})` : ''}`,
    )
    .join(', ')
  return [
    value === undefined ? undefined : numberText(geometry, value, unit),
    `${shapeText(geometry)}, pixels count from 0.`,
    shape === '' ? undefined : `${shape}${scaled}.`,
    plane.length === 0 ? undefined : `Plane: ${plane.join(', ')}.`,
    result === undefined ? undefined : `Measured in a result of the Lab: ${result}.`,
    file === undefined
      ? `From ${source}.`
      : `${file.kind} ${file.name}, ${file.bytes} bytes${file.sha256 === undefined ? '' : `, SHA-256 ${file.sha256}`}.`,
    `Read with PureJsImage Lab, purejsimage ${version}.`,
  ]
    .filter((sentence) => sentence !== undefined)
    .join(' ')
}
