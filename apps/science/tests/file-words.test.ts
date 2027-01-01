import {
  type AxisDescriptor,
  type DatasetDescriptor,
  describeFile,
  type OpenedSourceDescriptor,
  type PlaneSelection,
} from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'
import { pixelSizeText, printResolutionText } from '../src/app/open-file.js'
import { fileWords } from '../src/features/inspector/file-words.js'
import { headerFields } from '../src/features/inspector/header-fields.js'

interface AxisInput extends Partial<AxisDescriptor> {
  readonly step?: number
  readonly origin?: number
}

const axis = (
  id: string,
  length: number,
  { step, origin = 0, ...rest }: AxisInput = {},
): AxisDescriptor =>
  ({
    id,
    kind: 'space',
    length,
    coordinates: step === undefined ? { type: 'index' } : { type: 'linear', origin, step },
    ...(step === undefined ? {} : { calibration: [{ formula: 'cards', locator: `header:${id}` }] }),
    ...rest,
  }) as unknown as AxisDescriptor

const image = (
  axes: readonly AxisDescriptor[],
  rest: Partial<DatasetDescriptor> = {},
): DatasetDescriptor =>
  ({
    id: 'image',
    name: 'The image',
    sampleType: 'float32',
    axes,
    components: [{}],
    levels: [],
    capabilities: { planeReads: { kind: 'all-axis-pairs' } },
    ...rest,
  }) as unknown as DatasetDescriptor

const curve = (length: number, rest: Partial<AxisDescriptor> = {}): DatasetDescriptor =>
  image([axis('x', length, { step: 1, unit: 'm', ...rest })], {
    capabilities: {
      planeReads: { kind: 'none' },
      seriesReads: { kind: 'any-axis' },
    } as unknown as DatasetDescriptor['capabilities'],
  })

const file = (
  datasets: readonly DatasetDescriptor[],
  { format = 'FITS', id = 'fits', size = 1_370_880 } = {},
): OpenedSourceDescriptor =>
  ({
    source: { kind: 'local', name: 'file', size },
    reader: { id: `purejsimage/${id}`, version: '1', format },
    metadata: {},
    datasets,
  }) as unknown as OpenedSourceDescriptor

const plane = (dataset: DatasetDescriptor): PlaneSelection => ({
  displayAxes: ['x', 'y'],
  fixedIndices: dataset.axes
    .filter(({ id }) => id !== 'x' && id !== 'y')
    .map(({ id }) => ({ axisId: id, index: 0 })),
  resolutionLevel: 0,
})

function wordsOf(
  source: OpenedSourceDescriptor,
  {
    companions = 0,
    userAxes = [],
  }: { companions?: number | undefined; userAxes?: readonly string[] } = {},
) {
  const shown = source.datasets.find(({ capabilities }) => capabilities.planeReads.kind !== 'none')
  const dataset = shown ?? source.datasets[0]
  if (dataset === undefined) throw new Error('no dataset')
  const description = describeFile(
    source,
    shown && { dataset: shown, selection: plane(shown) },
    userAxes,
  )
  if (description === undefined) throw new Error('no description')
  const dpi = description.pixelSize?.dpi
  return fileWords({
    companions,
    dataset,
    description,
    pixelSize: dpi ? printResolutionText(dpi) : pixelSizeText(dataset.axes, ['x', 'y']),
    source,
  })
}

const offsets = (id: string, name: string) =>
  axis(id, 51, {
    name,
    unit: 'deg',
    step: 0.025 / 3600,
    calibration: [
      { formula: 'fits-pixel-scale-v1', locator: 'header:CDELT' },
    ] as unknown as AxisDescriptor['calibration'],
    origin: (-25 * 0.025) / 3600,
  })

describe('the words of the Info tab', () => {
  it('describes a cube with an axis of frequencies', () => {
    const cube = image(
      [
        offsets('x', 'X offset'),
        offsets('y', 'Y offset'),
        axis('FREQ', 131, {
          kind: 'spectral',
          unit: 'Hz',
          step: -244_097.1,
          origin: 349_455_867_190,
        }),
      ],
      { components: [{ unit: 'Jy/beam' }] as unknown as DatasetDescriptor['components'] },
    )
    expect(wordsOf(file([cube]))).toEqual({
      title: 'One image at 131 frequencies',
      about: 'FITS file, 1.4 MB. It needs no other file.',
      axes: [
        { id: 'x', name: 'X offset', length: '51 px', step: '0.025″ each' },
        { id: 'y', name: 'Y offset', length: '51 px', step: '0.025″ each' },
        { id: 'FREQ', name: 'Frequency', length: '131', step: '−244.1 kHz each' },
      ],
      axisNotes: [
        '349.45587 to 349.42413 GHz.',
        'Offsets are distances from the reference pixel of the file, positive to the right and down. They are not sky coordinates.',
        'First row at the top, as in the file.',
      ],
      values: [
        { label: 'Unit', value: 'Jy/beam' },
        { label: 'Numbers', value: '32-bit with decimals' },
        { label: 'Pixel size', value: '0.025″ per pixel', detail: 'from the file' },
      ],
    })
  })

  it('names the planes of a stack and the channels of the file', () => {
    const stack = image(
      [
        axis('x', 256, { unit: 'nm', step: 34.23 }),
        axis('y', 256, { unit: 'nm', step: 34.23 }),
        axis('z', 26, { name: 'Z', unit: 'nm', step: 144.5 }),
        axis('c', 2, {
          name: 'Channel',
          kind: 'channel',
          coordinates: { type: 'labels', values: ['DAPI', 'GFP'] },
        }),
      ],
      { sampleType: 'uint8' },
    )
    const words = wordsOf(file([stack], { format: 'TIFF', id: 'tiff' }), { companions: 2 })
    expect(words.title).toBe('52 planes along Z and Channel')
    expect(words.about).toBe('TIFF file, 1.4 MB. Opened together with 2 other files.')
    expect(words.axisNotes).toEqual(['Channel: DAPI, GFP.', 'Z from 0 to 3.61 µm.'])
    expect(words.values).toContainEqual({ label: 'Numbers', value: '8-bit whole numbers' })
  })

  it('says where a pixel size comes from, and when there is none', () => {
    const size = (dataset: DatasetDescriptor, userAxes: readonly string[] = []) =>
      wordsOf(file([dataset]), { userAxes }).values.find(({ label }) => label === 'Pixel size')
    expect(size(image([axis('x', 8), axis('y', 8)]))).toEqual({
      label: 'Pixel size',
      value: 'not found',
    })
    // A file with coordinates on a map has a scale, and the Lab says which.
    const map = wordsOf(
      file([
        image([axis('x', 8), axis('y', 8)], {
          spatialReference: {
            crs: { kind: 'geographic', name: 'WGS 84' },
            pixelInterpretation: 'pixel-is-area',
            pixelToModel: [0.25, 0, -180, 0, -0.25, 90],
          },
        }),
      ]),
    ).values
    expect(map).toContainEqual({
      label: 'Map coordinates',
      value: 'One pixel: 15′ × 15′ on the map',
      detail: 'WGS 84. Lengths stay in pixels.',
    })
    expect(JSON.stringify(map)).not.toContain('not found')
    const degrees = image([
      axis('x', 8, { unit: 'degrees_east', step: 0.25 }),
      axis('y', 8, { unit: 'degrees_north', step: -0.5 }),
    ])
    expect(size(degrees)).toEqual({
      label: 'Pixel size',
      value: 'One pixel: 15′ across, 30′ down',
      detail: 'from the file. Lengths stay in pixels.',
    })
    const scaled = image([
      axis('x', 8, { unit: 'nm', step: 20 }),
      axis('y', 8, { unit: 'nm', step: 20 }),
    ])
    expect(size(scaled, ['x', 'y'])).toEqual({
      label: 'Pixel size',
      value: '20 nm per pixel',
      detail: 'set by you',
    })
  })

  it('counts the images of a file and says which one is shown', () => {
    const flat = image([axis('x', 8), axis('y', 8)], { name: 'Height' })
    const words = wordsOf(file([flat, { ...flat, id: 'phase' }], { format: 'Nanonis file' }))
    expect(words.title).toBe('2 images in one file')
    expect(words.about).toBe(
      'Nanonis file, 1.4 MB. It needs no other file. On the screen: one image, Height.',
    )
  })

  it('describes files without an image', () => {
    const title = (...datasets: readonly DatasetDescriptor[]) => wordsOf(file(datasets)).title
    const spectrum = curve(1024, { id: 'energy', name: 'Energy', kind: 'spectral', unit: 'eV' })
    expect(title(spectrum)).toBe('A spectrum without an image')
    expect(title(spectrum, spectrum)).toBe('2 spectra without an image')
    expect(title(curve(512))).toBe('One curve with 512 values')
    expect(title(curve(512), curve(512), curve(512))).toBe('3 curves with 512 values each')
    expect(title(curve(512), curve(20))).toBe('2 curves with 20 to 512 values')
    expect(wordsOf(file([curve(512)])).about).toContain('The Lab shows it as a graph.')
  })

  it('tells stored counts and missing samples', () => {
    const counts = image([axis('x', 8), axis('y', 8)], {
      sampleType: 'int16',
      components: [
        { unit: 'nm', storedCounts: { scale: 0.1042, offset: 5 } },
      ] as unknown as DatasetDescriptor['components'],
      metadata: { 'pji-workbench:dataset-facts': { missing: { values: [-32768, 'NaN'] } } },
    })
    expect(wordsOf(file([counts])).values.slice(0, 3)).toEqual([
      { label: 'Unit', value: 'nm' },
      {
        label: 'Numbers',
        value: '16-bit whole numbers with a sign',
        detail: 'One count is 104.2 pm. Count 0 is 5 nm.',
      },
      { label: 'Missing samples', value: 'marked as −32\u2009768 and not a number' },
    ])
    // ENVI files write such markers. The rounded one would be another number.
    const marked = image([axis('x', 8), axis('y', 8)], {
      metadata: { 'pji-workbench:dataset-facts': { missing: { values: [-9999.9] } } },
    })
    expect(wordsOf(file([marked])).values).toContainEqual({
      label: 'Missing samples',
      value: 'marked as −9999.9',
    })
  })
})

describe('the fields of the file header', () => {
  it('keeps the names of the file, each field once, without the facts of the Lab', () => {
    expect(
      headerFields(
        { metadata: { fields: { XRes: '768', Title: 'Gold' }, hduCount: 1 } },
        {
          metadata: {
            'purejsimage:multidimensional-raster-dataset': {
              physicalSizeX: { value: 1 },
              sourceMetadata: { XRes: '768.0', CRPIX1: '26', BUNIT: 'K' },
            },
            'pji-workbench:dataset-facts': { headings: { y: 'up' } },
            'purejsimage:cog': { issues: [{ message: 'not tiled' }] },
            'purejsimage:fits': {
              cards: [
                { keyword: 'CRPIX1', kind: 'value', value: 26, comment: 'middle', raw: 'CRPIX1 =' },
                { keyword: 'END', kind: 'end', raw: 'END' },
              ],
            },
            'purejsimage:gatan': {
              tags: [
                {
                  path: [
                    { name: 'ImageList', occurrence: 0 },
                    { name: '', occurrence: 1 },
                    { name: 'Scale', occurrence: 0 },
                  ],
                  value: 2.5,
                },
              ],
            },
          },
        },
      ),
    ).toEqual([
      { label: 'XRes', value: '768' },
      { label: 'Title', value: 'Gold' },
      { label: 'hduCount', value: '1' },
      { label: 'CRPIX1', value: '26 / middle' },
      { label: 'ImageList.1.Scale', value: '2.5' },
      { label: 'BUNIT', value: 'K' },
    ])
  })
})
