import { describe, expect, it } from 'vitest'

import {
  type AxisDescriptor,
  axisScaleOrigin,
  axisSide,
  channelNames,
  DATASET_FACTS_METADATA_KEY,
  type DatasetDescriptor,
  describeFile,
  MAX_SPECTRUM_PLANES,
  openFailureOf,
  printResolution,
  spectrumAxes,
  withoutPrintResolution,
} from '../src/index.js'

type Axis = Partial<AxisDescriptor> & Pick<AxisDescriptor, 'id' | 'length'>

const scaled = (step: number, unit: string, origin = 0): Partial<AxisDescriptor> => ({
  unit,
  coordinates: { type: 'linear', origin, step },
})

function dataset(axes: readonly Axis[], more: Partial<DatasetDescriptor> = {}): DatasetDescriptor {
  const [first, second] = axes
  return {
    id: 'image',
    sampleType: 'uint16',
    axes: axes.map((axis) => ({
      kind: 'space' as const,
      coordinates: { type: 'index' as const },
      ...axis,
    })),
    components: [{ id: 'value', kind: 'scalar' }],
    levels: [],
    capabilities: {
      regionReads: true,
      resolutionLevels: false,
      planeReads:
        first && second
          ? { kind: 'ordered-axis-pairs', pairs: [[first.id, second.id]] }
          : { kind: 'none' },
      ...(second ? {} : { seriesReads: { kind: 'any-axis' } }),
    },
    ...more,
  } as DatasetDescriptor
}

const file = (...datasets: DatasetDescriptor[]) => ({
  datasets,
  reader: { id: 'purejsimage/test', version: '1', format: 'Test' },
})
const show = (shown: DatasetDescriptor, displayAxes: readonly [string, string] = ['x', 'y']) => ({
  dataset: shown,
  selection: { displayAxes },
})
const x: Axis = { id: 'x', length: 51 }
const y: Axis = { id: 'y', length: 40 }
const frequency: Axis = {
  id: 'axis-3',
  name: 'FREQ',
  kind: 'spectral',
  length: 131,
  ...scaled(-2, 'Hz', 1_000),
}

describe('channelNames', () => {
  const color = [
    { id: 'r', name: 'Red', kind: 'color' },
    { id: 'g', name: 'Green', kind: 'color' },
    { id: 'b', kind: 'color' },
  ] as unknown as DatasetDescriptor['components']
  const picture = (image: object) => ({ metadata: { codec: { format: 'jpeg' }, image } })

  it('has a name for each channel, and none when there is nothing to choose', () => {
    expect(channelNames(picture({ colorSpace: 'ycbcr' }), { components: color })).toEqual([
      'Red',
      'Green',
      'b',
    ])
    expect(channelNames({ metadata: {} }, { components: color.slice(0, 1) })).toEqual([])
  })

  it('does not call a gray picture red', () => {
    const gray = { colorSpace: 'gray', hasAlpha: false }
    expect(channelNames(picture(gray), { components: color })).toEqual([])
    // The fourth channel tells how transparent a pixel is, so there is a choice.
    expect(channelNames(picture({ ...gray, hasAlpha: true }), { components: color })).toHaveLength(
      3,
    )
  })
})

describe('spectrumAxes', () => {
  const ways = (descriptor: DatasetDescriptor) =>
    spectrumAxes(descriptor).map(({ axisId, access }) => [axisId, access])

  it('reads through the planes only when the reader cannot read along the axis', () => {
    const cube = dataset([x, y, frequency])
    expect(spectrumAxes(cube)).toEqual([
      { axisId: 'axis-3', length: 131, access: 'planes', plane: ['x', 'y'] },
    ])
    const { capabilities } = cube
    for (const seriesReads of [{ kind: 'any-axis' }, { kind: 'axes', axes: ['axis-3'] }] as const)
      expect(ways({ ...cube, capabilities: { ...capabilities, seriesReads } })).toEqual([
        ['axis-3', 'series'],
      ])
    const seriesReads = { kind: 'axes', axes: ['x'] } as const
    expect(ways({ ...cube, capabilities: { ...capabilities, seriesReads } })).toEqual([
      ['axis-3', 'planes'],
    ])
  })

  it('takes the spectrum from one plane when the axis is a side of it', () => {
    const shift: Axis = { id: 'shift', length: 1_015 }
    expect(spectrumAxes(dataset([shift, { id: 'z', length: 40 }]))).toEqual([
      { axisId: 'shift', length: 1_015, access: 'row', plane: ['shift', 'z'] },
    ])
  })

  it('offers no spectrum for stacks, single channels, regions or too many planes', () => {
    expect(ways(dataset([x, y, { id: 'z', length: 26 }]))).toEqual([])
    expect(ways(dataset([x, y, { ...frequency, length: 1 }]))).toEqual([])
    expect(ways(dataset([x, y, { ...frequency, length: MAX_SPECTRUM_PLANES }]))).toHaveLength(1)
    expect(ways(dataset([x, y, { ...frequency, length: MAX_SPECTRUM_PLANES + 1 }]))).toEqual([])
    const { capabilities, ...cube } = dataset([x, y, frequency])
    expect(ways({ ...cube, capabilities: { ...capabilities, regionReads: false } })).toEqual([])
  })
})

describe('describeFile', () => {
  const nm = scaled(0.5, 'nm')

  it('describes one image with a scale from the file', () => {
    const image = dataset([
      { ...x, ...nm },
      { ...y, ...nm },
    ])
    expect(describeFile(file(image), show(image))).toEqual({
      content: { kind: 'one-image' },
      axes: [
        {
          id: 'x',
          name: 'x',
          role: 'horizontal',
          length: 51,
          unit: 'nm',
          spacing: 'even',
          step: 0.5,
          first: 0,
          last: 25,
          direction: 'increasing',
          scale: 'file',
          locators: [],
        },
        expect.objectContaining({ id: 'y', role: 'vertical', last: 19.5 }),
      ],
      values: { sampleType: 'uint16', units: [undefined] },
      pixelSize: { origin: 'file', x: 0.5, y: 0.5, unit: 'nm' },
      next: ['measure-region'],
    })
  })

  it('describes a stack and asks for a pixel size that the file does not have', () => {
    const stack = dataset([x, y, { id: 'z', length: 26 }, { id: 't', kind: 'time', length: 3 }])
    const description = describeFile(file(stack), show(stack))
    expect(description?.content).toEqual({ kind: 'stack', planes: 78, along: ['z', 't'] })
    expect(description?.pixelSize).toEqual({ origin: 'none' })
    expect(description?.next).toEqual(['set-pixel-size', 'measure-region'])
    for (const unit of ['', 'px', 'pixel', '[]']) {
      const counted = dataset([
        { ...x, ...scaled(1, unit) },
        { ...y, ...scaled(1, unit) },
      ])
      expect(describeFile(file(counted), show(counted))?.pixelSize, unit).toEqual({
        origin: 'none',
      })
    }
  })

  it('describes a cube with a spectral axis', () => {
    const evidence = {
      kind: 'embedded',
      resourceId: 'cube.fits',
      locator: 'CRPIX1,CDELT1',
      formula: 'fits-pixel-scale-v1',
    } as const
    const cube = dataset([
      { ...x, ...scaled(0.01, 'deg', -0.25), calibration: evidence },
      { ...y, ...scaled(0.01, 'deg', -0.25), calibration: evidence },
      frequency,
    ])
    const fits = { ...file(cube), reader: { ...file().reader, id: 'purejsimage/fits' } }
    const description = describeFile(fits, show(cube))
    expect(description?.content).toEqual({
      kind: 'spectral-cube',
      axisId: 'axis-3',
      length: 131,
      quantity: 'frequency',
      planes: 131,
      along: ['axis-3'],
    })
    expect(description?.axes).toMatchObject([
      { role: 'horizontal', offsetFrom: 'reference-pixel', locators: ['CRPIX1,CDELT1'] },
      { role: 'vertical', offsetFrom: 'reference-pixel' },
      { role: 'spectral', step: -2, first: 1_000, last: 740, direction: 'decreasing' },
    ])
    expect(description?.firstRow).toBe('top-as-in-file')
    expect(description?.next).toEqual(['read-spectrum', 'measure-region'])
  })

  it('puts the most useful of several actions first and gives at most three', () => {
    const cube = dataset([x, y, frequency])
    const description = describeFile(file(cube, dataset([x, y]), dataset([x])), show(cube))
    expect(description?.content).toMatchObject({
      kind: 'several-images',
      count: 2,
      shown: { kind: 'spectral-cube' },
    })
    expect(description?.next).toEqual(['show-all-images', 'read-spectrum', 'set-pixel-size'])
  })

  it('tells a spectrum without an image from a profile', () => {
    const energy = dataset([{ id: 'energy', kind: 'spectral', length: 2_048, ...scaled(5, 'eV') }])
    expect(describeFile(file(energy))).toMatchObject({
      content: { kind: 'spectrum-only', spectra: 1, length: 2_048, quantity: 'energy' },
      next: [],
    })
    expect(describeFile(file(dataset([{ ...x, ...scaled(5, 'mm') }])))?.content).toEqual({
      kind: 'curve-only',
      curves: 1,
      length: 51,
    })
    const profile = (length: number) => dataset([{ ...x, length, ...scaled(5, 'mm') }])
    expect(describeFile(file(profile(512), profile(20), profile(512)))?.content).toEqual({
      kind: 'curve-only',
      curves: 3,
      length: 20,
      longest: 512,
    })
    expect(describeFile(file())).toBeUndefined()
  })

  it('knows a print resolution and never calls it a pixel size', () => {
    const inch = 25_400 / 271
    const tags = (dpiScale: string): Partial<AxisDescriptor> => ({
      ...scaled(inch, 'µm'),
      calibration: {
        kind: 'embedded',
        resourceId: 'petal.tif',
        locator: 'tiff:ifd:0/tags:282,296',
        formula: `step_um=${dpiScale}/XResolution`,
      },
    })
    const tiff = (scale: string, calibrationProfile = 'standard-tiff-calibration') =>
      dataset(
        [
          { ...x, ...tags(scale) },
          { ...y, ...tags(scale) },
        ],
        { metadata: { 'purejsimage:tiff': { calibrationProfile } } },
      )
    const scan = tiff('25400')
    const description = describeFile(file(scan), show(scan))
    expect(description?.pixelSize).toEqual({ origin: 'print-resolution', dpi: [271, 271] })
    expect(description?.next).toEqual(['set-pixel-size', 'measure-region'])
    // The size that a person set replaces it, although the file still has its tags.
    expect(describeFile(file(scan), show(scan), ['x', 'y'])).toMatchObject({
      axes: [{ scale: 'user', locators: [] }, { scale: 'user' }],
      pixelSize: { origin: 'user', x: inch, y: inch, unit: 'µm' },
      next: ['measure-region'],
    })
    for (const calibrated of [tiff('10000'), tiff('25400', 'metamorph')]) {
      expect(calibrated.axes.map((axis) => axisScaleOrigin(calibrated, axis))).toEqual([
        'file',
        'file',
      ])
      expect(calibrated.axes.map((axis) => printResolution(calibrated, axis))).toEqual([
        undefined,
        undefined,
      ])
      expect(withoutPrintResolution(calibrated)).toBe(calibrated)
    }
    // Nothing that measures gets a unit or a step from the tags of a scan.
    const measured = withoutPrintResolution(scan)
    expect(measured.axes.map(({ id, unit, coordinates }) => ({ id, unit, coordinates }))).toEqual([
      { id: 'x', unit: undefined, coordinates: { type: 'index' } },
      { id: 'y', unit: undefined, coordinates: { type: 'index' } },
    ])
    expect(scan.axes[0]?.unit).toBe('µm')
    expect(measured.metadata).toBe(scan.metadata)
  })

  it('passes on what the Worker found out', () => {
    const facts = {
      missing: { values: ['NaN', -32_768] },
      headings: { y: 'up' },
      lastCoordinates: { x: 9 },
    }
    const image = dataset(
      [
        { ...x, unit: 'm', coordinates: { type: 'lookup', values: [1, 2, 4] } },
        { ...y, ...scaled(1, 'm') },
      ],
      { metadata: { [DATASET_FACTS_METADATA_KEY]: facts } },
    )
    expect(describeFile(file(image), show(image))).toMatchObject({
      axes: [
        { spacing: 'uneven', first: 1, last: 9 },
        { spacing: 'even', heading: 'up' },
      ],
      values: { missing: facts.missing },
      pixelSize: { origin: 'file' },
    })
  })
})

it('finds the reason in the error of a failed open', () => {
  const openFailure = { code: 'companion-missing', names: ['scan.dat'] }
  expect(openFailureOf({ details: { openFailure } })).toEqual(openFailure)
  expect(openFailureOf({})).toBeUndefined()
})

describe('the side of an axis', () => {
  it('comes from the names and the unit that the file gives', () => {
    const side = (id: string, name?: string, unit?: string) =>
      axisSide({
        id,
        ...(name === undefined ? {} : { name }),
        ...(unit === undefined ? {} : { unit }),
      })
    expect(['x', 'X', 'lon', 'Longitude'].map((name) => side('axis1', name))).toEqual(
      Array(4).fill('across'),
    )
    expect(['y', 'lat', 'Latitude'].map((name) => side('axis0', name))).toEqual(
      Array(3).fill('down'),
    )
    expect(side('axis1', 'rlon', 'degrees_east')).toBe('across')
    expect(side('axis0', 'rlat', 'degrees_north')).toBe('down')
    expect(side('y')).toBe('down')
    expect(['axis0', 'z', 'time', 'qx', 'latent'].map((name) => side(name))).toEqual(
      Array(5).fill(undefined),
    )
  })
})
