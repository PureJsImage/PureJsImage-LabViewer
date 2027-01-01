import {
  type AxisDescription,
  type DatasetDescriptor,
  type FileContent,
  type FileDescription,
  formatBytes,
  formatCount,
  formatExact,
  formatTicks,
  formatValue,
  type ImageContent,
  type MissingSamples,
  NO_UNIT_TEXT,
  type OpenedSourceDescriptor,
} from '@pji-workbench/contracts'
import { mapText } from '../../app/open-file.js'
import { axisName, QUANTITY_WORDS } from '../source/axis-words.js'

/** A name at the left, a value at the right, and a second line in small letters. */
export interface InfoFact {
  readonly label: string
  readonly value: string
  readonly detail?: string
}

/** What the Info tab says about a file, in the order in which a person asks. */
export interface FileWords {
  readonly title: string
  /** Sentences under the title. */
  readonly about: string
  readonly axes: readonly Readonly<{ id: string; name: string; length: string; step: string }>[]
  readonly axisNotes: readonly string[]
  readonly values: readonly InfoFact[]
}

type Names = ReadonlyMap<string, string>

const count = (number: number, one: string, many: string): string =>
  `${formatCount(number)} ${number === 1 ? one : many}`

const list = (words: readonly string[]): string =>
  words.length < 2
    ? (words[0] ?? '')
    : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1] ?? ''}`

function imageTitle(content: ImageContent, names: Names): string {
  if (content.kind === 'one-image') return 'One image'
  // A cube with another axis, such as time, has more planes than frequencies.
  if (content.kind === 'spectral-cube' && content.planes === content.length) {
    const [one, many] = QUANTITY_WORDS[content.quantity]
    return `One image ${content.quantity === 'channel' ? 'in' : 'at'} ${count(content.length, one, many)}`
  }
  return `${count(content.planes, 'plane', 'planes')} along ${list(content.along.map((id) => names.get(id) ?? id))}`
}

function contentTitle(content: FileContent, names: Names): string {
  switch (content.kind) {
    case 'several-images':
      return `${formatCount(content.count)} images in one file`
    case 'spectrum-only':
      return content.spectra === 1
        ? 'A spectrum without an image'
        : `${formatCount(content.spectra)} spectra without an image`
    case 'curve-only': {
      const { curves, length, longest } = content
      if (curves === 1) return `One curve with ${count(length, 'value', 'values')}`
      return longest === undefined
        ? `${formatCount(curves)} curves with ${count(length, 'value', 'values')} each`
        : `${formatCount(curves)} curves with ${formatCount(length)} to ${formatCount(longest)} values`
    }
    default:
      return imageTitle(content, names)
  }
}

/** "349.45587 to 349.42413 GHz", with the unit once. */
function rangeText({ first, last, length, step, unit }: AxisDescription): string | undefined {
  if (first === undefined || last === undefined || length < 2 || first === last) return undefined
  const { suffix, texts } = formatTicks([first, last], step ?? (last - first) / (length - 1), unit)
  return `${texts.join(' to ')}${suffix}`
}

function stepText({ scale, spacing, step, unit }: AxisDescription): string {
  if (spacing === 'uneven') return 'uneven steps'
  return step === undefined || scale === 'print-resolution' ? '' : `${formatValue(step, unit)} each`
}

const HEADINGS = {
  north: 'lie to the north',
  east: 'lie to the east',
  up: 'lie higher',
} as const

function axisNotes({ axes, firstRow }: FileDescription): readonly string[] {
  const others = axes.filter(({ role }) => role !== 'horizontal' && role !== 'vertical')
  const ranges = others.flatMap((axis) => {
    const range = rangeText(axis)
    if (range === undefined) return []
    return [others.length === 1 ? `${range}.` : `${axisName(axis)} from ${range}.`]
  })
  return [
    ...ranges,
    ...(axes.some(({ offsetFrom }) => offsetFrom === 'reference-pixel')
      ? [
          'Offsets are distances from the reference pixel of the file, positive to the right and down. They are not sky coordinates.',
        ]
      : []),
    ...axes.flatMap((axis) =>
      axis.heading === undefined
        ? []
        : [`Larger values of ${axisName(axis)} ${HEADINGS[axis.heading]}.`],
    ),
    ...(firstRow === undefined ? [] : ['First row at the top, as in the file.']),
  ]
}

/** The type of the numbers that the Lab reads. Some readers turn stored counts into decimals. */
function numberText(type: string): string {
  const parts = /^(u?)(int|float)(\d+)$/u.exec(type)
  if (parts === null) return type
  const [, unsigned, kind, bits] = parts
  if (kind === 'float') return `${bits}-bit with decimals`
  return `${bits}-bit whole numbers${unsigned === 'u' ? '' : ' with a sign'}`
}

const sampleText = (value: number | string): string => {
  const number = Number(value)
  if (value === '' || (Number.isNaN(number) && value !== 'NaN')) return String(value)
  // A rounded marker would be another number.
  return formatExact(number)
}

function missingText(missing: MissingSamples): string | undefined {
  const { componentValues, range, validRange, values } = missing
  const markers = [...new Set(values ?? componentValues ?? [])].map(sampleText)
  const parts = [
    ...(markers.length === 0 ? [] : [`marked as ${list(markers)}`]),
    ...(range === undefined ? [] : [`from ${sampleText(range[0])} to ${sampleText(range[1])}`]),
    ...(validRange === undefined
      ? []
      : [`all outside ${sampleText(validRange[0])} to ${sampleText(validRange[1])}`]),
  ]
  return parts.length === 0 ? undefined : parts.join(', ')
}

function unitText(
  { units }: FileDescription['values'],
  components: DatasetDescriptor['components'],
): string {
  const different = new Set(units)
  if (different.size <= 1) return units[0] ?? NO_UNIT_TEXT
  return units
    .map((unit, index) => `${components[index]?.name ?? index + 1}: ${unit ?? 'none'}`)
    .join(', ')
}

/** "One count is 0.1221 nm" for a file that stores counts and a scale for them. */
function countText(components: DatasetDescriptor['components']): string | undefined {
  const scales = new Set(
    components.map(({ storedCounts, unit }) => JSON.stringify([storedCounts, unit])),
  )
  const [first] = components
  if (first?.storedCounts === undefined || scales.size > 1) return undefined
  const { offset, scale } = first.storedCounts
  const one = `One count is ${formatValue(scale, first.unit)}.`
  return offset === 0 ? one : `${one} Count 0 is ${formatValue(offset, first.unit)}.`
}

const CHANNEL_NAMES = 6

/** Names that the file gives to its planes, such as channels. */
function labelNotes(
  axes: readonly AxisDescription[],
  dataset: DatasetDescriptor,
): readonly string[] {
  return axes.flatMap((axis) => {
    const labels = dataset.axes.find(({ id }) => id === axis.id)?.coordinates
    if (axis.spacing !== 'labels' || labels?.type !== 'labels') return []
    const names = labels.values.filter((label) => label !== '')
    if (names.length === 0) return []
    const shown = names.slice(0, CHANNEL_NAMES).join(', ')
    return [`${axisName(axis)}: ${shown}${axis.length > CHANNEL_NAMES ? ' and more' : ''}.`]
  })
}

export interface FileWordsInput {
  readonly source: OpenedSourceDescriptor
  readonly description: FileDescription
  /** The image on the screen, or the spectrum of a file without an image. */
  readonly dataset: DatasetDescriptor
  /** How many files were opened together with it. Not given for a folder or a web address. */
  readonly companions: number | undefined
  /** "20.25 pm per pixel" */
  readonly pixelSize: string | undefined
}

export function fileWords({
  companions,
  dataset,
  description,
  pixelSize,
  source,
}: FileWordsInput): FileWords {
  const { axes, content, values } = description
  const names = new Map(axes.map((axis) => [axis.id, axisName(axis)]))
  const { format } = source.reader
  const kind = /(file|document|container)$/iu.test(format) ? format : `${format} file`
  const about = [
    `${kind}, ${formatBytes(source.source.size)}.`,
    ...(companions === undefined
      ? []
      : companions === 0
        ? ['It needs no other file.']
        : [`Opened together with ${count(companions, 'other file', 'other files')}.`]),
    ...(content.kind === 'several-images'
      ? [
          `On the screen: ${imageTitle(content.shown, names).toLowerCase()}, ${dataset.name ?? dataset.id}.`,
        ]
      : []),
    ...((content.kind === 'spectrum-only' && content.spectra > 1) ||
    (content.kind === 'curve-only' && content.curves > 1)
      ? [`On the screen: ${dataset.name ?? dataset.id}.`]
      : []),
    ...(content.kind === 'curve-only' ? ['The Lab shows it as a graph.'] : []),
  ].join(' ')
  const missing = values.missing && missingText(values.missing)
  const counts = countText(dataset.components)
  return {
    title: contentTitle(content, names),
    about,
    axes: axes.map((axis) => ({
      id: axis.id,
      name: axisName(axis),
      length: `${formatCount(axis.length)}${axis.role === 'horizontal' || axis.role === 'vertical' ? ' px' : ''}`,
      step: stepText(axis),
    })),
    axisNotes: [...labelNotes(axes, dataset), ...axisNotes(description)],
    values: [
      { label: 'Unit', value: unitText(values, dataset.components) },
      {
        label: 'Numbers',
        value: numberText(values.sampleType),
        ...(counts === undefined ? {} : { detail: counts }),
      },
      ...(missing === undefined ? [] : [{ label: 'Missing samples', value: missing }]),
      ...scaleFacts(description, pixelSize, dataset),
    ],
  }
}

function scaleFacts(
  { axes, pixelSize: size }: FileDescription,
  text: string | undefined,
  dataset: DatasetDescriptor,
): readonly InfoFact[] {
  // Energy against time has no pixel size, but its axes can have a scale.
  if (size === undefined)
    return axes.some(({ scale }) => scale === 'file')
      ? [{ label: 'Scale', value: 'from the file' }]
      : []
  switch (size.origin) {
    case 'user':
      return [{ label: 'Pixel size', value: text ?? '', detail: 'set by you' }]
    case 'print-resolution':
      return [
        {
          label: 'Pixel size',
          value: 'not found',
          detail: `${text ?? 'It has a print resolution'}. That is the size on paper.`,
        },
      ]
    case 'none': {
      const onMap = mapText(dataset)
      if (onMap === undefined) return [{ label: 'Pixel size', value: 'not found' }]
      const { name } = dataset.spatialReference?.crs ?? {}
      return [
        {
          label: 'Map coordinates',
          value: onMap,
          detail: `${name === undefined ? '' : `${name}. `}Lengths stay in pixels.`,
        },
      ]
    }
    default:
      return [
        {
          label: 'Pixel size',
          value: text ?? 'changes along the image',
          // Degrees of latitude and of longitude are not one unit.
          detail: `from the file${size.unit === undefined ? '. Lengths stay in pixels.' : ''}`,
        },
      ]
  }
}
