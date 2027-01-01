import type {
  AxisDescriptor,
  DatasetDescriptor,
  OpenedSourceDescriptor,
  PlaneSelection,
  StructuredRpcError,
} from './index.js'

/** A spectrum that needs one read for each plane is offered up to this number of planes. */
export const MAX_SPECTRUM_PLANES = 4096

/**
 * An axis along which the Worker can read the spectrum of one pixel.
 * - `series`: the reader reads along the axis.
 * - `row`: the axis is one side of a plane, so one read of that plane is enough.
 * - `planes`: one pixel from each plane, so `length` reads.
 */
export type SpectrumAxis = Readonly<{ axisId: string; length: number }> &
  (
    | Readonly<{ access: 'series' }>
    | Readonly<{ access: 'row'; plane: readonly [horizontal: string, vertical: string] }>
    | Readonly<{ access: 'planes'; plane: readonly [horizontal: string, vertical: string] }>
  )

type SpectrumSource = Readonly<{
  axes: readonly Readonly<Pick<AxisDescriptor, 'id' | 'kind' | 'length'>>[]
  capabilities: Pick<
    DatasetDescriptor['capabilities'],
    'planeReads' | 'regionReads' | 'seriesReads'
  >
}>

function isSpectral({ id, kind }: Readonly<{ id: string; kind: string }>): boolean {
  return kind === 'spectral' || /^(energy|shift|wavelength|frequency|spectral)$/i.test(id)
}

/**
 * The axes along which a spectrum can be read, in the order of the file. The list is empty when
 * no spectrum is possible. This is the only place that decides it, for the Worker and the page.
 */
export function spectrumAxes({ axes, capabilities }: SpectrumSource): readonly SpectrumAxis[] {
  const { planeReads, regionReads, seriesReads } = capabilities
  return axes.flatMap(({ id: axisId, kind, length }): readonly SpectrumAxis[] => {
    // A dataset with one axis is a series of its own, whatever the axis is.
    if (axes.length > 1 && (length < 2 || !isSpectral({ id: axisId, kind }))) return []
    if (seriesReads?.kind === 'any-axis' || seriesReads?.axes.includes(axisId))
      return [{ axisId, length, access: 'series' }]
    if (!regionReads) return []
    const other = axes.find(({ id }) => id !== axisId)
    const pairs =
      planeReads.kind === 'ordered-axis-pairs'
        ? planeReads.pairs
        : planeReads.kind === 'any-axis-pair' && other
          ? [[axisId, other.id] as const]
          : []
    const row = pairs.find((pair) => pair.includes(axisId))
    if (row) return [{ axisId, length, access: 'row', plane: row }]
    const plane = pairs[0]
    return plane && length <= MAX_SPECTRUM_PLANES
      ? [{ axisId, length, access: 'planes', plane }]
      : []
  })
}

/** Which stored samples the file marks as missing. Numbers that JSON cannot hold are strings. */
export interface MissingSamples {
  readonly values?: readonly (number | string)[]
  /** One marker for each component, in the order of the components. */
  readonly componentValues?: readonly (number | string)[]
  /** Samples from `low` to `high` are missing, both ends included. */
  readonly range?: readonly [low: number | string, high: number | string]
  /** Samples outside this range are missing. */
  readonly validRange?: readonly [minimum: number | string, maximum: number | string]
}

export type AxisHeading = 'north' | 'east' | 'up'

/** What the Worker knows about a dataset beyond its descriptor. It is part of the metadata. */
export const DATASET_FACTS_METADATA_KEY = 'pji-workbench:dataset-facts'

export interface DatasetFacts {
  readonly missing?: MissingSamples
  /** Where larger coordinates of an axis lie, when the file says so. */
  readonly headings?: Readonly<Record<string, AxisHeading>>
  /** The last coordinate of long axes, because a descriptor holds only the first 256. */
  readonly lastCoordinates?: Readonly<Record<string, number>>
}

function datasetFacts({ metadata }: Pick<DatasetDescriptor, 'metadata'>): DatasetFacts {
  const facts = metadata?.[DATASET_FACTS_METADATA_KEY]
  return typeof facts === 'object' && facts !== null ? facts : {}
}

/**
 * Where the scale of an axis comes from. `print-resolution` is the size on paper, such as 271 dpi.
 * It is not a pixel size. `user` is a size that a person set in the Lab.
 */
export type ScaleOrigin = 'file' | 'print-resolution' | 'user' | 'none'

type ScaledAxis = Pick<AxisDescriptor, 'calibration' | 'coordinates' | 'unit'>

function hasUnit({ unit }: ScaledAxis): boolean {
  return unit !== undefined && !/^(|\[\]|px|pixels?)$/i.test(unit.trim())
}

// Resolution tags in inches come from programs for printing and scanning. Detectors write
// centimeters, and microscopes have calibration profiles of their own.
function isPrintResolution({ metadata }: Pick<DatasetDescriptor, 'metadata'>, axis: ScaledAxis) {
  const tiff = metadata?.['purejsimage:tiff']
  return (
    typeof tiff === 'object' &&
    tiff !== null &&
    'calibrationProfile' in tiff &&
    tiff.calibrationProfile === 'standard-tiff-calibration' &&
    [axis.calibration ?? []].flat().some(({ formula }) => formula?.startsWith('step_um=25400/'))
  )
}

export function axisScaleOrigin(
  dataset: Pick<DatasetDescriptor, 'metadata'>,
  axis: ScaledAxis,
): Exclude<ScaleOrigin, 'user'> {
  const { coordinates } = axis
  if (coordinates.type !== 'linear' && coordinates.type !== 'lookup') return 'none'
  // Without a unit, steps of one from zero only count the samples.
  if (
    coordinates.type === 'linear' &&
    coordinates.origin === 0 &&
    coordinates.step === 1 &&
    !hasUnit(axis)
  )
    return 'none'
  return isPrintResolution(dataset, axis) ? 'print-resolution' : 'file'
}

/** Dots per inch of an axis with a print resolution. Nothing for any other axis. */
export function printResolution(
  dataset: Pick<DatasetDescriptor, 'metadata'>,
  axis: ScaledAxis,
): number | undefined {
  return axis.coordinates.type === 'linear' && axisScaleOrigin(dataset, axis) === 'print-resolution'
    ? round(25_400 / Math.abs(axis.coordinates.step))
    : undefined
}

/**
 * The same dataset with print resolutions taken away, so that no length is ever made from one.
 * Everything that measures or draws a scale starts here. The metadata still tell the resolution.
 */
export function withoutPrintResolution<
  Dataset extends Pick<DatasetDescriptor, 'metadata'> & { readonly axes: readonly ScaledAxis[] },
>(dataset: Dataset): Dataset {
  const printed = (axis: ScaledAxis) => axisScaleOrigin(dataset, axis) === 'print-resolution'
  if (!dataset.axes.some(printed)) return dataset
  return {
    ...dataset,
    axes: dataset.axes.map((axis) => {
      if (!printed(axis)) return axis
      const { calibration: _calibration, unit: _unit, ...rest } = axis
      return { ...rest, coordinates: { type: 'index' } }
    }),
  }
}

const ACROSS = /^(x|lon|longitude|degrees?_east)$/i
const DOWN = /^(y|lat|latitude|degrees?_north)$/i

/** Where the names or the unit of a file put an axis of a picture. */
export function axisSide({
  id,
  name = '',
  unit = '',
}: Pick<AxisDescriptor, 'id' | 'name' | 'unit'>): 'across' | 'down' | undefined {
  const words = [id, name.trim(), unit.trim()]
  if (words.some((word) => ACROSS.test(word))) return 'across'
  return words.some((word) => DOWN.test(word)) ? 'down' : undefined
}

/** What a spectral axis measures, for words such as "at 131 frequencies". */
export type SpectralQuantity =
  | 'frequency'
  | 'wavelength'
  | 'wavenumber'
  | 'energy'
  | 'velocity'
  | 'voltage'
  | 'channel'

const QUANTITY_RULES: readonly (readonly [RegExp, SpectralQuantity])[] = [
  [/^[kMGT]?Hz$/, 'frequency'],
  [/eV\b/, 'energy'],
  [/^(1\/[cnµ]?m\b|[cnµ]?m(⁻¹|\^?-1)$)/, 'wavenumber'],
  [/^[ck]?m(\/s| ?s(⁻¹|\^?-1))$/, 'velocity'],
  [/^([pnµucm]?m|Å|angstrom)$/, 'wavelength'],
  [/^[mµk]?V$/, 'voltage'],
]

/** What an axis measures when it is a spectral one, and nothing for all others. */
export function quantityOf(axis: AxisDescriptor): SpectralQuantity | undefined {
  return isSpectral(axis) ? spectralQuantity(axis) : undefined
}

function spectralQuantity({ id, name, unit = '' }: AxisDescriptor): SpectralQuantity {
  const known = QUANTITY_RULES.find(([pattern]) => pattern.test(unit.trim()))
  if (known) return known[1]
  const label = `${id} ${name ?? ''}`
  return (
    (['frequency', 'wavelength', 'energy'] as const).find((word) =>
      label.toLowerCase().includes(word),
    ) ?? 'channel'
  )
}

/** The coordinates are distances from the reference pixel of the file, not sky coordinates. */
export function countsFromReferencePixel({
  calibration,
}: Pick<AxisDescriptor, 'calibration'>): boolean {
  return [calibration ?? []].flat().some(({ formula }) => formula === 'fits-pixel-scale-v1')
}

export interface AxisDescription {
  readonly id: string
  /** The name that the reader gives, such as "X offset" or "FREQ". */
  readonly name: string
  /** `curve` is the only axis of a dataset that is neither an image nor a spectrum. */
  readonly role: 'horizontal' | 'vertical' | 'spectral' | 'stack' | 'curve'
  readonly length: number
  /** Missing when the file has no unit. Unknown units stay as they are in the file. */
  readonly unit?: string
  readonly spacing: 'even' | 'uneven' | 'labels' | 'index'
  /** Distance of two samples in `unit`. Negative when the coordinates fall. Only for `even`. */
  readonly step?: number
  /** Coordinates of the first and the last sample. Missing for `labels` and `index`. */
  readonly first?: number
  readonly last?: number
  readonly direction?: 'increasing' | 'decreasing'
  /** Where larger coordinates lie, when the file says so. */
  readonly heading?: AxisHeading
  readonly scale: ScaleOrigin
  /** Dots per inch, only for `print-resolution`. */
  readonly dpi?: number
  /** Coordinates are distances from the reference pixel of the file, not sky coordinates. */
  readonly offsetFrom?: 'reference-pixel'
  /** Only for spectral axes. */
  readonly quantity?: SpectralQuantity
  /** Places in the file that the scale was read from. */
  readonly locators: readonly string[]
}

export type ImageContent =
  | Readonly<{ kind: 'one-image' }>
  /** `along` lists the axes with more than one plane. `planes` is the product of their lengths. */
  | Readonly<{ kind: 'stack'; planes: number; along: readonly string[] }>
  | Readonly<{
      kind: 'spectral-cube'
      axisId: string
      length: number
      quantity: SpectralQuantity
      planes: number
      along: readonly string[]
    }>

/** The first sentence of the Info tab. */
export type FileContent =
  | ImageContent
  /** `shown` is the image on the screen, one of `count`. */
  | Readonly<{ kind: 'several-images'; count: number; shown: ImageContent }>
  | Readonly<{ kind: 'spectrum-only'; spectra: number; length: number; quantity: SpectralQuantity }>
  /**
   * One value after the other along a length, a time or a count, such as a height profile.
   * `longest` is there when the curves have different lengths. Then `length` is the shortest.
   */
  | Readonly<{ kind: 'curve-only'; curves: number; length: number; longest?: number }>

export interface PixelSizeDescription {
  readonly origin: ScaleOrigin
  /** Size of a pixel in `unit`. Missing when the pixels have no common size that is known. */
  readonly x?: number
  readonly y?: number
  readonly unit?: string
  /** Print resolution in dots per inch. */
  readonly dpi?: readonly [horizontal: number, vertical: number]
}

export type NextAction = 'show-all-images' | 'read-spectrum' | 'set-pixel-size' | 'measure-region'

export interface FileDescription {
  readonly content: FileContent
  /** Horizontal, vertical, spectral, then the other axes with more than one sample. */
  readonly axes: readonly AxisDescription[]
  readonly values: Readonly<{
    sampleType: string
    /** One unit for each component. `undefined` means no unit in the file. */
    units: readonly (string | undefined)[]
    missing?: MissingSamples
  }>
  /** Left out when the image is not a picture in space, such as energy against time. */
  readonly pixelSize?: PixelSizeDescription
  /** The Lab draws the rows as stored. Most other programs start this format at the bottom. */
  readonly firstRow?: 'top-as-in-file'
  /** At most three, the most useful first. */
  readonly next: readonly NextAction[]
}

export interface ShownImage {
  readonly dataset: DatasetDescriptor
  readonly selection: Pick<PlaneSelection, 'displayAxes'>
}

const hasPlanes = ({ capabilities }: DatasetDescriptor): boolean =>
  capabilities.planeReads.kind !== 'none'

const round = (value: number): number => Number(value.toPrecision(9))

function describeAxis(
  dataset: DatasetDescriptor,
  axis: AxisDescriptor,
  role: AxisDescription['role'],
  userAxes: readonly string[],
): AxisDescription {
  const { id, name, length, unit, coordinates } = axis
  const scale: ScaleOrigin = userAxes.includes(id) ? 'user' : axisScaleOrigin(dataset, axis)
  const evidence = scale === 'user' ? [] : [axis.calibration ?? []].flat()
  const common = {
    id,
    name: name ?? id,
    role,
    length,
    scale,
    locators: evidence.map(({ locator }) => locator),
    ...(isSpectral(axis) ? { quantity: spectralQuantity(axis) } : {}),
  }
  if (scale === 'none')
    return { ...common, spacing: coordinates.type === 'labels' ? 'labels' : 'index' }
  const at = (index: number): number =>
    coordinates.type === 'linear'
      ? coordinates.origin + index * coordinates.step
      : coordinates.type === 'lookup'
        ? (coordinates.values[index] ?? Number.NaN)
        : index
  const { headings, lastCoordinates } = datasetFacts(dataset)
  const first = at(0)
  const last = scale === 'user' ? at(length - 1) : (lastCoordinates?.[id] ?? at(length - 1))
  const heading = headings?.[id]
  const dpi = scale === 'user' ? undefined : printResolution(dataset, axis)
  return {
    ...common,
    spacing: coordinates.type === 'linear' ? 'even' : 'uneven',
    ...(hasUnit(axis) && unit !== undefined ? { unit } : {}),
    ...(coordinates.type === 'linear' ? { step: coordinates.step } : {}),
    first,
    last,
    ...(last === first ? {} : { direction: last > first ? 'increasing' : 'decreasing' }),
    ...(heading === undefined ? {} : { heading }),
    ...(dpi === undefined ? {} : { dpi }),
    ...(scale !== 'user' && countsFromReferencePixel(axis)
      ? { offsetFrom: 'reference-pixel' }
      : {}),
  }
}

function imageContent(dataset: DatasetDescriptor, displayAxes: readonly string[]): ImageContent {
  const others = dataset.axes.filter(({ id, length }) => length > 1 && !displayAxes.includes(id))
  if (others.length === 0) return { kind: 'one-image' }
  const planes = others.reduce((product, { length }) => product * length, 1)
  const along = others.map(({ id }) => id)
  const spectral = others.find(isSpectral)
  return spectral
    ? {
        kind: 'spectral-cube',
        axisId: spectral.id,
        length: spectral.length,
        quantity: spectralQuantity(spectral),
        planes,
        along,
      }
    : { kind: 'stack', planes, along }
}

function pixelSize(
  horizontal: AxisDescription | undefined,
  vertical: AxisDescription | undefined,
): PixelSizeDescription {
  if (!horizontal?.unit || !vertical?.unit || horizontal.scale !== vertical.scale)
    return { origin: 'none' }
  const { scale: origin, unit } = horizontal
  if (horizontal.dpi !== undefined && vertical.dpi !== undefined)
    return { origin, dpi: [horizontal.dpi, vertical.dpi] }
  // Uneven coordinates are a scale too, but the pixels have no common size.
  if (horizontal.step === undefined || vertical.step === undefined || unit !== vertical.unit)
    return { origin }
  return { origin, x: Math.abs(horizontal.step), y: Math.abs(vertical.step), unit }
}

/**
 * Facts for the Info tab, without words. `shown` is the image on the screen. Leave it out for a
 * file that holds only spectra. `userAxes` are the axes whose scale a person set in the Lab.
 */
export function describeFile(
  { datasets, reader }: Pick<OpenedSourceDescriptor, 'datasets' | 'reader'>,
  shown?: ShownImage,
  userAxes: readonly string[] = [],
): FileDescription | undefined {
  const spectra = datasets.filter((d) => d.axes.length === 1 && spectrumAxes(d).length === 1)
  const dataset = shown?.dataset ?? spectra[0]
  if (!dataset) return undefined
  const [horizontal, vertical] = shown?.selection.displayAxes ?? []
  const roleOf = (axis: AxisDescriptor): AxisDescription['role'] => {
    if (axis.id === horizontal) return 'horizontal'
    if (axis.id === vertical) return 'vertical'
    if (isSpectral(axis)) return 'spectral'
    return shown === undefined ? 'curve' : 'stack'
  }
  const order = ['horizontal', 'vertical', 'spectral', 'stack', 'curve']
  const axes = dataset.axes
    .filter(({ id, length }) => length > 1 || !shown || id === horizontal || id === vertical)
    .map((axis) => describeAxis(dataset, axis, roleOf(axis), userAxes))
    .sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role))
  const { missing } = datasetFacts(dataset)
  const values = {
    sampleType: dataset.sampleType,
    units: dataset.components.map(({ unit }) => (unit?.trim() ? unit : undefined)),
    ...(missing === undefined ? {} : { missing }),
  }
  if (!shown) {
    const only = axes[0]
    if (!only) return undefined
    const { length, quantity } = only
    const lengths = spectra.map((curve) => curve.axes[0]?.length ?? 0)
    const shortest = lengths.reduce((least, next) => Math.min(least, next), length)
    const longest = lengths.reduce((most, next) => Math.max(most, next), length)
    const content: FileContent = quantity
      ? { kind: 'spectrum-only', spectra: spectra.length, length, quantity }
      : {
          kind: 'curve-only',
          curves: spectra.length,
          length: shortest,
          ...(longest === shortest ? {} : { longest }),
        }
    return { content, axes, values, next: [] }
  }
  const content = imageContent(dataset, shown.selection.displayAxes)
  const images = datasets.filter(hasPlanes).length
  const inSpace = shown.selection.displayAxes.every((id) =>
    dataset.axes.some((axis) => axis.id === id && (axis.kind === 'space' || axis.kind === 'index')),
  )
  const size = inSpace
    ? pixelSize(
        axes.find(({ role }) => role === 'horizontal'),
        axes.find(({ role }) => role === 'vertical'),
      )
    : undefined
  const next: NextAction[] = []
  if (images > 1) next.push('show-all-images')
  if (spectrumAxes(dataset).length > 0) next.push('read-spectrum')
  if (size?.origin === 'none' || size?.origin === 'print-resolution') next.push('set-pixel-size')
  if (next.length < 3) next.push('measure-region')
  return {
    content: images > 1 ? { kind: 'several-images', count: images, shown: content } : content,
    axes,
    values,
    ...(size === undefined ? {} : { pixelSize: size }),
    ...(reader.id === 'purejsimage/fits' ? { firstRow: 'top-as-in-file' } : {}),
    next,
  }
}

/** A gray picture is read as red, green and blue with the same values in all three. */
function isGrayPicture({ metadata }: Pick<OpenedSourceDescriptor, 'metadata'>): boolean {
  const image = metadata['image']
  return (
    typeof image === 'object' &&
    image !== null &&
    'colorSpace' in image &&
    image.colorSpace === 'gray' &&
    !('hasAlpha' in image && image.hasAlpha === true)
  )
}

/** The names of the channels that a person can choose between. Empty when there is only one. */
export function channelNames(
  source: Pick<OpenedSourceDescriptor, 'metadata'>,
  { components }: Pick<DatasetDescriptor, 'components'>,
): readonly string[] {
  return components.length < 2 || isGrayPicture(source)
    ? []
    : components.map(({ id, name }, index) => name ?? (id || `Channel ${index + 1}`))
}

/** Why a file did not open, with one code for each case that the page has words for. */
export type OpenFailure =
  | Readonly<{ code: 'unknown-kind' }>
  /** The reader knows the format. `reason` is the message of the library, in English. */
  | Readonly<{ code: 'unsupported-kind'; format: string; reason: string }>
  /**
   * `names` are the names that the reader looked for, in its order. One of them is enough to go
   * on. A file that needs several others gives the first one that is missing.
   */
  | Readonly<{ code: 'companion-missing'; names: readonly string[] }>
  | Readonly<{ code: 'companion-missing-unnamed' }>
  | Readonly<{ code: 'cut-off'; format?: string }>
  | Readonly<{ code: 'damaged'; format?: string; reason: string }>
  | Readonly<{
      code: 'too-large'
      reason: string
      allowed?: number
      required?: number
      unit?: string
    }>

/** The reason for a failed open, or nothing when the error is about something else. */
export function openFailureOf(error: Pick<StructuredRpcError, 'details'>): OpenFailure | undefined {
  // Only the Worker writes this field.
  return error.details?.['openFailure'] as OpenFailure | undefined
}
