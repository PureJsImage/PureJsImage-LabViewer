import {
  formatCount,
  formatSize,
  formatValue,
  mapPixelSize,
  type OpenedDatasetDescriptor,
  type OpenedSourceDescriptor,
} from '@pji-workbench/contracts'
import type { CalibrationOverride } from '@pji-workbench/workspace'

/** What the open file is. The same names stand in every saved text. */
export type FileKind = 'Data file' | 'Picture file' | 'Paper'

const PICTURE_READERS: ReadonlySet<string> = new Set(
  ['avif', 'bmp', 'gif', 'jpeg', 'png', 'webp'].map((name) => `purejsimage/${name}`),
)

export function fileKind(source: OpenedSourceDescriptor): FileKind {
  return PICTURE_READERS.has(source.reader.id) ? 'Picture file' : 'Data file'
}

const NO_PIXEL_SIZE_TEXT = 'No pixel size found'

/** The size of one pixel in the units of the two axes on the screen: "20.25 pm per pixel". */
export function pixelSizeText(
  axes: OpenedDatasetDescriptor['dataset']['axes'],
  displayAxes: readonly [string, string],
): string | undefined {
  const [across, down] = displayAxes.map((displayed) => {
    const axis = axes.find(({ id }) => id === displayed)
    return axis?.coordinates.type === 'linear' && axis.unit !== undefined
      ? { step: Math.abs(axis.coordinates.step), unit: axis.unit }
      : undefined
  })
  if (across === undefined && down === undefined) return undefined
  const text = (axis: typeof across) =>
    axis === undefined ? 'no size' : formatValue(axis.step, axis.unit)
  // Two sizes that differ only behind the fourth digit are one size for a person.
  if (across?.unit === down?.unit && across?.step.toPrecision(4) === down?.step.toPrecision(4))
    return `${text(across)} per pixel`
  return across !== undefined && across.unit === down?.unit
    ? `${formatSize(across.step, down.step, across.unit)} per pixel`
    : `One pixel: ${text(across)} across, ${text(down)} down`
}

/**
 * "One pixel: 10′ × 10′ on the map". The Lab makes no length from it, because a degree is
 * not the same length everywhere.
 */
export function mapText({
  spatialReference,
}: Pick<OpenedDatasetDescriptor['dataset'], 'spatialReference'>): string | undefined {
  if (spatialReference === undefined) return undefined
  const size = mapPixelSize(spatialReference)
  if (size === undefined) return 'Map coordinates without a pixel size'
  const { across, down, unit } = size
  return `One pixel: ${formatSize(across, down, unit ?? 'map units')} on the map`
}

/** The size on paper, such as 271 dots per inch. It says nothing about the size of the object. */
export function printResolutionText(dpi: readonly [horizontal: number, vertical: number]): string {
  const [across, down] = dpi.map((value) => formatCount(Math.round(value)))
  return `Print resolution ${across === down ? across : `${across} × ${down}`} dpi`
}

/** The pixel size and where it comes from, for the line at the bottom. */
export function scaleText(
  size: string | undefined,
  origin: 'file' | 'result',
  calibration: CalibrationOverride | undefined,
  onMap?: string,
): string {
  if (size === undefined) return onMap ?? NO_PIXEL_SIZE_TEXT
  if (origin === 'result') return size
  return `${size}, ${calibration === undefined ? 'from the file' : 'set by you'}`
}
