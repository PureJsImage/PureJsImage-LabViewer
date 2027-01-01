import type { ViewportRoi } from '../../ScientificViewport.js'
import { regionBounds, regionLength, shapeName } from './region-shape.js'
import type { RegionValue } from './region-values.js'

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
] as const

/** Quotes what needs it, and keeps a name from being read as a formula. */
function cell(value: number | string | undefined): string {
  if (typeof value !== 'string') return value === undefined ? '' : String(value)
  const text = /^[=+\-@\t\r]/u.test(value) ? `'${value}` : value
  return /[",\n\r]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/** All regions of the plane with all digits, one in each line. */
export function regionsCsv(
  regions: readonly Readonly<{ region: ViewportRoi; value: RegionValue | undefined }>[],
  unit: string | undefined,
): string {
  const rows = regions.map(({ region, value }) => {
    const { geometry } = region
    const bounds = regionBounds(geometry)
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
