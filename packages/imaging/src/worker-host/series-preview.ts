import {
  SERIES_PAGE_SIZE,
  type SeriesPreview,
  type SeriesReadRequest,
  type SpectrumAxis,
  spectrumAxes,
} from '@pji-workbench/contracts'
import {
  type NormalizedScientificPlaneReadRequest,
  normalizeScientificPlaneReadRequest,
  normalizeScientificSeriesReadRequest,
  rasterSampleBytes,
  readRasterSample,
  readScientificSeriesFromPlane,
  type ScientificDataset,
  type ScientificDocument,
} from 'purejsimage/scientific'
import { datasetWithValues } from './file-values.js'
import { missingTest } from './missing-samples.js'

/** After this time a spectrum through the planes answers with the part that it has. */
const PART_MILLISECONDS = 100

export async function readSeriesPreview(
  document: ScientificDocument,
  signal: AbortSignal,
): Promise<SeriesPreview | undefined> {
  if (
    document.datasets.some(({ descriptor }) => descriptor.capabilities.planeReads.kind !== 'none')
  )
    return undefined
  const summary = document.datasets.find(
    ({ descriptor }) => descriptor.axes.length === 1 && spectrumAxes(descriptor).length === 1,
  )
  const axis = summary?.descriptor.axes[0]
  if (!summary || !axis?.length) return undefined
  return readDatasetSeries(
    document,
    { datasetId: summary.id, axisId: axis.id, component: 0, start: 0, fixedIndices: [] },
    signal,
  )
}

type SeriesSelection = Pick<
  SeriesReadRequest,
  'datasetId' | 'axisId' | 'component' | 'start' | 'fixedIndices'
>

/**
 * Read a single page without opening or evicting a display plane. Coordinate and sample arrays
 * together occupy at most 64 KiB per request. A page through many planes can end early. The
 * caller then asks again from the next sample.
 */
export async function readDatasetSeries(
  document: ScientificDocument,
  request: SeriesSelection,
  signal: AbortSignal,
  partMilliseconds = PART_MILLISECONDS,
): Promise<SeriesPreview> {
  const { datasetId, axisId, start } = request
  const summary = document.datasets.find(({ id }) => id === datasetId)
  if (!summary) throw new Error('This dataset is unavailable.')
  signal.throwIfAborted()
  const dataset = datasetWithValues(await document.openDataset(summary.id, { signal }))
  const { axes, components } = dataset.descriptor
  const axis = axes.find(({ id }) => id === axisId)
  const component = components[request.component]
  const way = spectrumAxes(dataset.descriptor).find((candidate) => candidate.axisId === axisId)
  if (!axis || !component || !way || start >= axis.length)
    throw new Error('The series axis, component or page is unavailable.')
  const y = new Float64Array(Math.min(SERIES_PAGE_SIZE, axis.length - start))
  const length =
    way.access === 'planes'
      ? await readThroughPlanes(dataset, request, way.plane, y, signal, partMilliseconds)
      : await readAlongAxis(dataset, request, way, y, signal)
  const isMissing = missingTest(dataset.descriptor, request.component)
  const x = new Float64Array(length)
  const coords = axis.coordinates
  for (let i = 0; i < length; i++) {
    x[i] =
      coords.type === 'linear'
        ? coords.origin + (start + i) * coords.step
        : coords.type === 'lookup'
          ? (coords.values[start + i] ?? Number.NaN)
          : start + i
    if (isMissing(y[i] ?? Number.NaN)) y[i] = Number.NaN
  }
  const calibrated = coords.type === 'linear' || coords.type === 'lookup'
  return {
    name: summary.name ?? summary.id,
    length: axis.length,
    xName: calibrated ? (axis.name ?? axis.id) : 'Sample index',
    xUnit: calibrated ? (axis.unit ?? '') : '',
    yName: component.name ?? component.id,
    yUnit: component.unit ?? '',
    x,
    y: length === y.length ? y : y.slice(0, length),
  }
}

/** The reader, or one row or column of a plane, gives the samples one after the other. */
async function readAlongAxis(
  dataset: ScientificDataset,
  { axisId, component, start, fixedIndices }: SeriesSelection,
  way: Extract<SpectrumAxis, { access: 'series' | 'row' }>,
  target: Float64Array,
  signal: AbortSignal,
): Promise<number> {
  const { length } = target
  const selection = { axisId, fixedIndices, start, length, signal }
  const blocks =
    way.access === 'row'
      ? readScientificSeriesFromPlane(dataset, way.plane, selection)
      : dataset.readSeries?.(normalizeScientificSeriesReadRequest(dataset.descriptor, selection))
  if (!blocks) throw new Error('The series axis, component or page is unavailable.')
  let next = 0
  for await (const block of blocks) {
    try {
      signal.throwIfAborted()
      if (block.start !== start + next || block.length <= 0 || block.length > length - next)
        throw new Error('Unexpected series block extent.')
      const { sampleType, channels, planar } = block.format
      const view = new DataView(block.data.buffer, block.data.byteOffset, block.data.byteLength)
      const bytes = rasterSampleBytes(sampleType)
      if (channels <= component || block.data.byteLength < bytes * channels * block.length)
        throw new Error('Invalid series block format.')
      const stride = bytes * (planar ? 1 : channels)
      const offset = bytes * component * (planar ? block.length : 1)
      for (let i = 0; i < block.length; i++)
        target[next++] = readRasterSample(block.data, view, offset + i * stride, sampleType)
    } finally {
      block.release?.()
    }
  }
  if (next !== length) throw new Error('Incomplete series preview.')
  return length
}

/** One pixel from each plane, in the order of the planes. Returns how many it read. */
async function readThroughPlanes(
  dataset: ScientificDataset,
  { axisId, component, start, fixedIndices }: SeriesSelection,
  displayAxes: readonly [string, string],
  target: Float64Array,
  signal: AbortSignal,
  partMilliseconds: number,
): Promise<number> {
  const at = new Map(fixedIndices.map((fixed) => [fixed.axisId, fixed.index]))
  if (at.size !== fixedIndices.length) throw new Error('A place names an axis twice.')
  const x = at.get(displayAxes[0]) ?? Number.NaN
  const y = at.get(displayAxes[1]) ?? Number.NaN
  const others = fixedIndices.filter((fixed) => !displayAxes.includes(fixed.axisId))
  const end = performance.now() + partMilliseconds
  let next = 0
  while (next < target.length) {
    const read = normalizeScientificPlaneReadRequest(dataset.descriptor, {
      displayAxes,
      fixedIndices: [...others, { axisId, index: start + next }],
      x,
      y,
      width: 1,
      height: 1,
      signal,
    })
    target[next] = await readPixel(dataset, read, component)
    signal.throwIfAborted()
    next++
    if (performance.now() >= end) break
  }
  return next
}

async function readPixel(
  dataset: ScientificDataset,
  request: NormalizedScientificPlaneReadRequest,
  component: number,
): Promise<number> {
  let value: number | undefined
  for await (const block of dataset.readPlane(request)) {
    try {
      const { data, format, stride } = block
      const { sampleType, channels, planar } = format
      if (
        value !== undefined ||
        channels <= component ||
        block.x !== request.x ||
        block.y !== request.y ||
        block.width !== 1 ||
        block.height !== 1
      )
        throw new Error('Unexpected block for one pixel.')
      const step = planar ? (block.planeStride ?? stride) : rasterSampleBytes(sampleType)
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
      value = readRasterSample(data, view, component * step, sampleType)
    } finally {
      block.release?.()
    }
  }
  if (value === undefined) throw new Error('Incomplete series preview.')
  return value
}
