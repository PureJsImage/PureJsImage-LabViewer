import type { DatasetDescriptor, OpenedSourceDescriptor } from '@pji-workbench/contracts'
import type { InfoFact } from './file-words.js'

/** More rows than this are of no use in a narrow panel, and slow. */
export const MAX_HEADER_FIELDS = 300
const MAX_VALUE_LENGTH = 300
const MAX_DEPTH = 6

const RASTER = 'purejsimage:multidimensional-raster-dataset'
/** Facts that the library and the Lab work out. They are no fields of the file. */
const DERIVED = /^(pji-workbench|purejsimage:(multidimensional-raster-dataset|cog)|omeZarr)/u
/** Where readers keep the fields. These names are not in the file. */
const CONTAINERS: ReadonlySet<string> = new Set(['fields', 'header', 'metadata'])

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const plainText = (value: unknown): string | undefined =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value).trim()
    : undefined

/** Readers give some fields as a record of their own: a FITS card, or a DigitalMicrograph tag. */
function namedField({
  comment,
  keyword,
  path,
  value,
}: Readonly<Record<string, unknown>>): readonly [name: string, value: unknown] | undefined {
  const card = plainText(keyword)
  if (card !== undefined) {
    const note = plainText(comment)
    return [card, [plainText(value), note].filter(Boolean).join(' / ')]
  }
  if (!Array.isArray(path) || value === undefined) return undefined
  const names = path.map((part: unknown) =>
    isRecord(part)
      ? plainText(part['name']) || plainText(part['occurrence']) || ''
      : (plainText(part) ?? ''),
  )
  return [names.join('.'), value]
}

function* fields(value: unknown, name: string, depth: number): Generator<InfoFact> {
  const text = plainText(value)
  if (text !== undefined) {
    if (text !== '' && name !== '')
      yield {
        label: name,
        value: text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH)}…` : text,
      }
    return
  }
  if (depth === 0) return
  const inside = (part: string): string => {
    const own = part.replace(/^purejsimage:/u, '')
    return name === '' ? own : `${name}.${own}`
  }
  if (Array.isArray(value)) {
    const texts = value.map(plainText)
    if (texts.every((item) => item !== undefined)) yield* fields(texts.join(', '), name, depth)
    else
      for (const [index, item] of value.entries()) {
        const named = isRecord(item) ? namedField(item) : undefined
        if (named === undefined) yield* fields(item, inside(String(index)), depth - 1)
        else yield* fields(named[1], named[0], depth - 1)
      }
  } else if (isRecord(value))
    for (const [key, item] of Object.entries(value))
      yield* fields(item, name === '' && CONTAINERS.has(key) ? '' : inside(key), depth - 1)
}

/** What the header of the file says, with its own names. Nothing is explained or changed. */
export function headerFields(
  { metadata }: Pick<OpenedSourceDescriptor, 'metadata'>,
  dataset: Pick<DatasetDescriptor, 'metadata'>,
): readonly InfoFact[] {
  const raster = dataset.metadata?.[RASTER]
  const found: InfoFact[] = []
  const names = new Set<string>()
  const seen = new Set<string>()
  const add = (part: unknown, isCopy: boolean): void => {
    for (const field of fields(part, '', MAX_DEPTH)) {
      // Readers give the same field for the file and for its image.
      const name = field.label.slice(field.label.lastIndexOf('.') + 1)
      const key = `${name}\n${field.value}`
      if (seen.has(key) || (isCopy && names.has(name))) continue
      seen.add(key)
      names.add(name)
      found.push(field)
    }
  }
  const own = (parts: Readonly<Record<string, unknown>> | undefined): void => {
    for (const [key, value] of Object.entries(parts ?? {}))
      if (!DERIVED.test(key)) add(key.startsWith('purejsimage:') ? value : { [key]: value }, false)
  }
  own(metadata)
  own(dataset.metadata)
  // The library writes these numbers anew, so a field from above is nearer to the file.
  if (isRecord(raster)) add(raster['sourceMetadata'], true)
  return found
}
