import { type CitationJson, isRecord, type OpenedSourceDescriptor } from '@pji-workbench/contracts'
import type { PixelSize } from '../measure/region-shape.js'

/** What a citation points into. The same four names stand on the screen and in every saved text. */
export const CITED_KINDS = ['Data file', 'Stored picture', 'Page region', 'Picture file'] as const
export type CitedKind = (typeof CITED_KINDS)[number]

/**
 * What the Lab adds to a saved citation. The library does not read or check it, so the Lab shows it
 * as not checked.
 */
export interface LabBlock {
  readonly kind: CitedKind
  /** The name of the region in the project. */
  readonly region?: string
  readonly pixelSize?: Readonly<{
    across: number
    down: number
    unit: string
    /** Left out when both axes have the same unit. */
    unitDown?: string
    from: 'file' | 'person'
  }>
  /** Who made an example file. */
  readonly credit?: string
}

const PICTURE_READERS: ReadonlySet<string> = new Set(
  ['avif', 'bmp', 'gif', 'jpeg', 'png', 'webp'].map((name) => `purejsimage/${name}`),
)

export function kindOf(source: OpenedSourceDescriptor): 'Data file' | 'Picture file' {
  return PICTURE_READERS.has(source.reader.id) ? 'Picture file' : 'Data file'
}

export function labPixelSize(
  { across, down }: PixelSize,
  from: 'file' | 'person',
): NonNullable<LabBlock['pixelSize']> {
  return {
    across: across.step,
    down: down.step,
    unit: across.unit,
    ...(across.unit === down.unit ? {} : { unitDown: down.unit }),
    from,
  }
}

const MAX_TEXT = 1_000
const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' && value.length <= MAX_TEXT ? value : undefined
const length = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined

function readPixelSize(value: unknown): LabBlock['pixelSize'] {
  if (!isRecord(value)) return undefined
  const across = length(value['across'])
  const down = length(value['down'])
  const unit = text(value['unit'])
  const unitDown = text(value['unitDown'])
  const from = value['from']
  if (across === undefined || down === undefined || unit === undefined) return undefined
  if (from !== 'file' && from !== 'person') return undefined
  return { across, down, unit, ...(unitDown === undefined ? {} : { unitDown }), from }
}

/** The block comes from a file, so anything can stand in it. A part that is not right is left out. */
export function readLabBlock(value: unknown): LabBlock | undefined {
  if (!isRecord(value)) return undefined
  const kind = CITED_KINDS.find((name) => name === value['kind'])
  if (kind === undefined) return undefined
  const region = text(value['region'])
  const credit = text(value['credit'])
  const pixelSize = readPixelSize(value['pixelSize'])
  return {
    kind,
    ...(region === undefined ? {} : { region }),
    ...(pixelSize === undefined ? {} : { pixelSize }),
    ...(credit === undefined ? {} : { credit }),
  }
}

/** The JSON of the library, unchanged, with one more block. `purejsimage cite` opens it. */
export function citationFileText(citation: CitationJson, lab: LabBlock): string {
  return `${JSON.stringify({ ...citation, lab }, null, 2)}\n`
}

/** `image_7-rectangle-1.citation.json` */
export function citationFileName(fileName: string, place: string): string {
  const stem = fileName.replace(/\.[^.]+$/u, '') || fileName
  const safe = (part: string) =>
    part
      .normalize('NFKC')
      .replace(/[^\p{L}\p{N}._-]+/gu, '-')
      .replace(/^[-.]+|[-.]+$/gu, '')
  return `${safe(stem) || 'file'}-${safe(place).toLowerCase() || 'place'}.citation.json`
}
