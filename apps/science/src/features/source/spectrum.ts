import {
  type AxisDescriptor,
  type DatasetDescriptor,
  type OpenedSourceDescriptor,
  type PlaneSelection,
  SERIES_PAGE_SIZE,
  type SeriesReadRequest,
  spectrumAxes,
} from '@pji-workbench/contracts'
import type { SpectrumSelection } from '@pji-workbench/workspace'

export function isCompanion(dataset: DatasetDescriptor) {
  return dataset.axes.length === 1 && spectrumAxes(dataset).length === 1
}

export function spectralAxes(dataset: DatasetDescriptor, plane: PlaneSelection) {
  if (plane.resolutionLevel !== 0) return []
  const possible = spectrumAxes(dataset)
  return dataset.axes.filter((axis) => possible.some(({ axisId }) => axisId === axis.id))
}

/** The axis that "next plane" moves along: the one of the open spectrum, else the first one. */
export function steppedAxis(
  dataset: DatasetDescriptor,
  plane: PlaneSelection,
  spectrum: SpectrumSelection | undefined,
): AxisDescriptor | undefined {
  const axes = planeAxes(dataset, plane)
  return axes.find(({ id }) => spectrum?.kind === 'pixel' && spectrum.axisId === id) ?? axes[0]
}

/** The axes with more than one plane. */
export function planeAxes(
  dataset: DatasetDescriptor,
  plane: PlaneSelection,
): readonly AxisDescriptor[] {
  return dataset.axes.filter(
    (axis) =>
      planeCount(dataset, plane, axis) > 1 &&
      plane.fixedIndices.some(({ axisId }) => axisId === axis.id),
  )
}

/** How many planes an axis has at the resolution on the screen. */
export function planeCount(
  dataset: DatasetDescriptor,
  plane: PlaneSelection,
  axis: AxisDescriptor,
): number {
  const level = dataset.levels.find((item) => item.level === plane.resolutionLevel)
  return level?.axisLengths.find((item) => item.axisId === axis.id)?.length ?? axis.length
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
        : previous?.kind === 'pixel' && previous.axisId === axisId
          ? previous.sample
          : (plane.fixedIndices.find((item) => item.axisId === axisId)?.index ?? 0)
  return { kind: 'pixel', axisId, x, y, sample, ...(pinned ? { pinned } : {}) }
}

/** The spectrum of the pixel in the middle, to start with. `axisId` is the axis of the spectrum. */
export function middleSpectrum(
  image: DatasetDescriptor,
  plane: PlaneSelection,
  axisId: string,
  previous?: SpectrumSelection,
): SpectrumSelection {
  const [x, y] = plane.displayAxes.map((side) =>
    Math.floor((image.axes.find(({ id }) => id === side)?.length ?? 1) / 2),
  )
  return pixelSpectrum(plane, axisId, x ?? 0, y ?? 0, previous)
}

/** The page of an open spectrum follows when a step goes to another plane of its axis. */
export function atPlane(
  spectrum: SpectrumSelection,
  before: PlaneSelection,
  next: PlaneSelection,
): SpectrumSelection {
  if (spectrum.kind !== 'pixel') return spectrum
  const index = ({ fixedIndices }: PlaneSelection): number | undefined =>
    fixedIndices.find(({ axisId }) => axisId === spectrum.axisId)?.index
  const sample = index(next)
  return sample === undefined || sample === index(before) ? spectrum : { ...spectrum, sample }
}

/** The samples of a spectrum that the file holds by itself. */
export function seriesPageRequest(
  { datasets, documentId, generation, sourceId }: OpenedSourceDescriptor,
  { datasetId, sample }: Extract<SpectrumSelection, { kind: 'series' }>,
): SeriesReadRequest | undefined {
  const series = datasets.find((dataset) => dataset.id === datasetId && isCompanion(dataset))
  const axis = series?.axes[0]
  if (!series || !axis) return
  const start = Math.floor(sample / SERIES_PAGE_SIZE) * SERIES_PAGE_SIZE
  return {
    sourceId,
    documentId,
    generation,
    start,
    datasetId,
    axisId: axis.id,
    component: 0,
    fixedIndices: [],
  }
}

export function seriesRequest(
  source: OpenedSourceDescriptor,
  image: DatasetDescriptor,
  plane: PlaneSelection,
  component: number,
  spectrum: SpectrumSelection,
): SeriesReadRequest | undefined {
  if (spectrum.kind === 'series') return seriesPageRequest(source, spectrum)
  const { sourceId, documentId, generation } = source
  const start = Math.floor(spectrum.sample / SERIES_PAGE_SIZE) * SERIES_PAGE_SIZE
  const { axisId, x, y } = spectrum
  if (!spectralAxes(image, plane).some((a) => a.id === axisId)) return
  return {
    sourceId,
    documentId,
    generation,
    start,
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
