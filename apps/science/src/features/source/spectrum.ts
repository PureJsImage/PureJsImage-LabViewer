import {
  type DatasetDescriptor,
  type OpenedSourceDescriptor,
  type PlaneSelection,
  SERIES_PAGE_SIZE,
  type SeriesReadRequest,
} from '@pji-workbench/contracts'
import type { SpectrumSelection } from '@pji-workbench/workspace'

export function isCompanion(dataset: DatasetDescriptor) {
  return dataset.axes.length === 1 && dataset.capabilities.seriesReads !== undefined
}

export function spectralAxes(dataset: DatasetDescriptor, plane: PlaneSelection) {
  const reads = dataset.capabilities.seriesReads
  if (!reads || plane.resolutionLevel !== 0) return []
  return dataset.axes.filter(
    (axis) =>
      axis.length > 1 &&
      (axis.kind === 'spectral' ||
        /^(energy|shift|wavelength|frequency|spectral)$/i.test(axis.id)) &&
      (plane.displayAxes.includes(axis.id) ||
        plane.fixedIndices.some((item) => item.axisId === axis.id)) &&
      (reads.kind === 'any-axis' || reads.axes.includes(axis.id)),
  )
}

export function pixelSpectrum(
  plane: PlaneSelection,
  axisId: string,
  x: number,
  y: number,
  previous?: SpectrumSelection,
): SpectrumSelection {
  const pinned =
    previous?.kind === 'pixel' && previous.axisId === axisId ? previous.pinned : undefined
  const sample =
    axisId === plane.displayAxes[0]
      ? x
      : axisId === plane.displayAxes[1]
        ? y
        : pinned && previous
          ? previous.sample
          : (plane.fixedIndices.find((item) => item.axisId === axisId)?.index ?? 0)
  return { kind: 'pixel', axisId, x, y, sample, ...(pinned ? { pinned } : {}) }
}

export function seriesRequest(
  source: OpenedSourceDescriptor,
  image: DatasetDescriptor,
  plane: PlaneSelection,
  component: number,
  spectrum: SpectrumSelection,
): SeriesReadRequest | undefined {
  const { sourceId, documentId, generation } = source
  const start = Math.floor(spectrum.sample / SERIES_PAGE_SIZE) * SERIES_PAGE_SIZE
  const base = { sourceId, documentId, generation, start }
  if (spectrum.kind === 'series') {
    const series = source.datasets.find((d) => d.id === spectrum.datasetId && isCompanion(d))
    const axis = series?.axes[0]
    if (!series || !axis) return
    return { ...base, datasetId: series.id, axisId: axis.id, component: 0, fixedIndices: [] }
  }
  const { axisId, x, y } = spectrum
  if (!spectralAxes(image, plane).some((a) => a.id === axisId)) return
  return {
    ...base,
    datasetId: image.id,
    axisId,
    component,
    fixedIndices: [
      ...plane.fixedIndices,
      { axisId: plane.displayAxes[0], index: x },
      { axisId: plane.displayAxes[1], index: y },
    ].filter((item) => item.axisId !== axisId),
  }
}
