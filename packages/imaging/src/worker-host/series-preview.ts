import {
  SERIES_PAGE_SIZE,
  type SeriesPreview,
  type SeriesReadRequest,
} from '@pji-workbench/contracts'
import {
  normalizeScientificSeriesReadRequest,
  rasterSampleBytes,
  readRasterSample,
  type ScientificDocument,
} from 'purejsimage/scientific'

export async function readSeriesPreview(
  document: ScientificDocument,
  signal: AbortSignal,
): Promise<SeriesPreview | undefined> {
  if (
    document.datasets.some(({ descriptor }) => descriptor.capabilities.planeReads.kind !== 'none')
  )
    return undefined
  const summary = document.datasets.find(
    ({ descriptor }) =>
      descriptor.axes.length === 1 && descriptor.capabilities.seriesReads !== undefined,
  )
  const axis = summary?.descriptor.axes[0]
  if (!summary || !axis?.length) return undefined
  return readDatasetSeries(
    document,
    { datasetId: summary.id, axisId: axis.id, component: 0, start: 0, fixedIndices: [] },
    signal,
  )
}

// Read a single page without opening or evicting a display plane. Coordinate
// and sample arrays together occupy at most 64 KiB per request.
export async function readDatasetSeries(
  document: ScientificDocument,
  request: Pick<SeriesReadRequest, 'datasetId' | 'axisId' | 'component' | 'start' | 'fixedIndices'>,
  signal: AbortSignal,
): Promise<SeriesPreview> {
  const { datasetId, axisId, start, fixedIndices } = request
  const summary = document.datasets.find(({ id }) => id === datasetId)
  if (!summary) throw new Error('This dataset is unavailable.')
  signal.throwIfAborted()
  const dataset = await document.openDataset(summary.id, { signal })
  const { axes, components, noDataValue } = dataset.descriptor
  const axis = axes.find(({ id }) => id === axisId)
  const component = components[request.component]
  if (!axis || !component || !dataset.readSeries || start >= axis.length)
    throw new Error('The series axis, component or page is unavailable.')
  const length = Math.min(SERIES_PAGE_SIZE, axis.length - start)
  const selection = normalizeScientificSeriesReadRequest(dataset.descriptor, {
    axisId,
    fixedIndices,
    start,
    length,
    signal,
  })
  const x = new Float64Array(length)
  const y = new Float64Array(length)
  const coords = axis.coordinates
  for (let i = 0; i < length; i++) {
    x[i] =
      coords.type === 'linear'
        ? coords.origin + (start + i) * coords.step
        : coords.type === 'lookup'
          ? (coords.values[start + i] ?? Number.NaN)
          : start + i
  }
  let next = 0
  for await (const block of dataset.readSeries(selection)) {
    try {
      signal.throwIfAborted()
      if (block.start !== start + next || block.length <= 0 || block.length > length - next)
        throw new Error('Unexpected series block extent.')
      const { sampleType, channels, planar } = block.format
      const view = new DataView(block.data.buffer, block.data.byteOffset, block.data.byteLength)
      const bytes = rasterSampleBytes(sampleType)
      if (channels <= request.component || block.data.byteLength < bytes * channels * block.length)
        throw new Error('Invalid series block format.')
      const stride = bytes * (planar ? 1 : channels)
      const offset = bytes * request.component * (planar ? block.length : 1)
      for (let i = 0; i < block.length; i++) {
        const value = readRasterSample(block.data, view, offset + i * stride, sampleType)
        y[next++] = value === noDataValue ? Number.NaN : value
      }
    } finally {
      block.release?.()
    }
  }
  if (next !== length) throw new Error('Incomplete series preview.')
  const calibrated = coords.type === 'linear' || coords.type === 'lookup'
  return {
    name: summary.name ?? summary.id,
    length: axis.length,
    xName: calibrated ? (axis.name ?? axis.id) : 'Sample index',
    xUnit: calibrated ? (axis.unit ?? '') : '',
    yName: component.name ?? component.id,
    yUnit: component.unit ?? '',
    x,
    y,
  }
}
