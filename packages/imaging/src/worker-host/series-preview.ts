import type { SeriesPreview } from '@pji-workbench/contracts'
import {
  rasterSampleBytes,
  readRasterSample,
  type ScientificDocument,
} from 'purejsimage/scientific'

// A preview never promotes a spectrum to an image. Keep at most 64 KiB of
// coordinates and samples, even when the source contains millions of points.
const MAX_POINTS = 4096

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
  if (!summary) return undefined
  const dataset = await document.openDataset(summary.id, { signal })
  const { axes, components, noDataValue } = dataset.descriptor
  const axis = axes[0]
  const component = components[0]
  if (!axis || !component || !dataset.readSeries || axis.length === 0) return undefined
  const length = Math.min(MAX_POINTS, axis.length)
  const x = new Float64Array(length)
  const y = new Float64Array(length)
  const coords = axis.coordinates
  for (let i = 0; i < length; i++) {
    x[i] =
      coords.type === 'linear'
        ? coords.origin + i * coords.step
        : coords.type === 'lookup'
          ? (coords.values[i] ?? Number.NaN)
          : i
  }
  let next = 0
  for await (const block of dataset.readSeries({
    axisId: axis.id,
    fixedIndices: [],
    start: 0,
    length,
    signal,
  })) {
    try {
      signal.throwIfAborted()
      if (block.start !== next || block.length <= 0 || block.length > length - next)
        throw new Error('Unexpected series block extent.')
      const { sampleType, channels, planar } = block.format
      const view = new DataView(block.data.buffer, block.data.byteOffset, block.data.byteLength)
      const stride = rasterSampleBytes(sampleType) * (planar ? 1 : channels)
      for (let i = 0; i < block.length; i++) {
        const value = readRasterSample(block.data, view, i * stride, sampleType)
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
