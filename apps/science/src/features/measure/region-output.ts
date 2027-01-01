import type { ViewportRoi } from '../../ScientificViewport.js'
import {
  commonUnit,
  type PixelSize,
  regionArea,
  regionBounds,
  regionLength,
  shapeName,
} from './region-shape.js'
import { countedPixels, type RegionValue } from './region-values.js'

const COLUMNS = [
  'Region',
  'Shape',
  'Mean or value',
  'Minimum',
  'Maximum',
  'Standard deviation',
  'Samples',
  'Missing',
  'Unit',
  'Length (px)',
  'x (px)',
  'y (px)',
  'Width (px)',
  'Height (px)',
  // Added later. The columns before keep their names and their places for old scripts.
  'Area (px²)',
  'Area from',
  'Standard deviation divided by',
  'File',
  'Plane',
  'Channel',
  'Pixel size x',
  'Unit x',
  'Pixel size y',
  'Unit y',
  'Width',
  'Height',
  'Length',
  'Length unit',
  'Area',
  'Area unit',
] as const

/** What is the same for all regions of the file that is saved. */
export interface MeasuredPlace {
  readonly file: string
  /** "Z 3 of 26" */
  readonly plane: string
  readonly channel: string | undefined
  /** The unit of the values. */
  readonly unit: string | undefined
  readonly size: PixelSize | undefined
}

/** Quotes what needs it, and keeps a name from being read as a formula. */
function cell(value: number | string | undefined): string {
  if (typeof value !== 'string') return value === undefined ? '' : String(value)
  const text = /^[=+\-@\t\r]/u.test(value) ? `'${value}` : value
  return /[",\n\r]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/** All regions of the plane with all digits, one in each line. */
export function regionsCsv(
  regions: readonly Readonly<{ region: ViewportRoi; value: RegionValue | undefined }>[],
  { channel, file, plane, size, unit }: MeasuredPlace,
): string {
  const common = commonUnit(size)
  const rows = regions.map(({ region, value }) => {
    const { geometry } = region
    const bounds = regionBounds(geometry)
    const length = regionLength(geometry, common)
    const area = regionArea(geometry, value && countedPixels(value))
    return [
      region.name ?? region.id,
      shapeName(geometry.kind),
      value?.value,
      value?.minimum,
      value?.maximum,
      value?.deviation,
      value?.samples,
      value?.missing,
      value?.value === undefined ? undefined : unit,
      regionLength(geometry),
      bounds?.x,
      bounds?.y,
      bounds?.width,
      bounds?.height,
      area?.pixels,
      area && (area.isCounted ? 'counted pixels' : 'outline'),
      value?.deviation === undefined ? undefined : 'number of samples',
      file,
      plane,
      channel,
      size?.across.step,
      size?.across.unit,
      size?.down.step,
      size?.down.unit,
      bounds && size && bounds.width * size.across.step,
      bounds && size && bounds.height * size.down.step,
      common && length,
      length === undefined ? undefined : common?.unit,
      area && common && area.pixels * common.x * common.y,
      area && common && `${common.unit}²`,
    ]
  })
  return `${[COLUMNS, ...rows].map((row) => row.map(cell).join(',')).join('\n')}\n`
}

/** Gives the browser one text file to save. */
export function saveText(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // The download starts with the click. The address is free after it.
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

/**
 * Copies a text that is made first. The promise goes to the clipboard at once, because a browser
 * allows it only in the click itself.
 */
export async function copyText(make: () => Promise<string>): Promise<void> {
  const text = make()
  if (typeof ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function') {
    const blob = text.then((value) => new Blob([value], { type: 'text/plain' }))
    // The copy fails with its own reason.
    blob.catch(() => undefined)
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })])
    return
  }
  await navigator.clipboard.writeText(await text)
}
