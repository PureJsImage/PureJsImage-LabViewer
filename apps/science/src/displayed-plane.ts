import type {
  AnalysisOverlayView,
  AnalysisResultHandleId,
  AxisDescriptor,
  OpenedDatasetDescriptor,
  PlaneSelection,
  RenderTile,
  RenderTileRequest,
} from '@pji-workbench/contracts'
import { ImagingRpcError, type ImagingWorkerClient } from '@pji-workbench/imaging'
import type { Bounds } from '@pji-workbench/viewport'

export interface AnalysisOverlaySelection {
  readonly resultHandleId: AnalysisResultHandleId
  readonly output: string
  readonly view?: AnalysisOverlayView
  readonly tableOutput?: string
}

export interface AnalysisDatasetSelection extends AnalysisOverlaySelection {
  readonly descriptor: OpenedDatasetDescriptor['dataset']
}

export interface DisplayedPlane {
  readonly dataset: OpenedDatasetDescriptor['dataset']
  readonly selection: PlaneSelection
  readonly bounds: Bounds
  readonly requestTile: (
    tile: Pick<RenderTileRequest, 'tileId' | 'component' | 'mapping' | 'region' | 'priority'>,
    signal: AbortSignal,
  ) => Promise<RenderTile>
}

function axisLength(
  dataset: OpenedDatasetDescriptor['dataset'],
  axis: AxisDescriptor,
  level: number,
): number {
  return (
    dataset.levels
      .find((candidate) => candidate.level === level)
      ?.axisLengths.find(({ axisId }) => axisId === axis.id)?.length ?? axis.length
  )
}

/** The plane on the screen: the opened file, or the image that an analysis made from it. */
export function displayedPlane(
  client: ImagingWorkerClient,
  opened: OpenedDatasetDescriptor,
  selection: PlaneSelection,
  analysis: AnalysisDatasetSelection | undefined,
): DisplayedPlane {
  const dataset = analysis?.descriptor ?? opened.dataset
  const axes = new Set(dataset.axes.map(({ id }) => id))
  const displayed: PlaneSelection = {
    ...selection,
    ...(analysis === undefined ||
    dataset.levels.some(({ level }) => level === selection.resolutionLevel)
      ? {}
      : { resolutionLevel: dataset.levels[0]?.level ?? 0 }),
    fixedIndices: selection.fixedIndices.filter(({ axisId }) => axes.has(axisId)),
  }
  const [horizontal, vertical] = displayed.displayAxes.map((axisId) =>
    dataset.axes.find(({ id }) => id === axisId),
  )
  if (horizontal === undefined || vertical === undefined)
    throw new Error('The selected display axes are missing from the dataset descriptor.')
  return {
    dataset,
    selection: displayed,
    bounds: {
      x: 0,
      y: 0,
      width: axisLength(dataset, horizontal, displayed.resolutionLevel),
      height: axisLength(dataset, vertical, displayed.resolutionLevel),
    },
    requestTile: async (tile, signal) => {
      const request = {
        ...tile,
        datasetHandleId: opened.handleId,
        generation: opened.generation,
        displayAxes: displayed.displayAxes,
        fixedIndices: displayed.fixedIndices,
        resolutionLevel: displayed.resolutionLevel,
      }
      const result = await (analysis === undefined
        ? client.requestTile(request, signal)
        : client.requestAnalysisDatasetTile(
            { ...request, resultHandleId: analysis.resultHandleId, output: analysis.output },
            signal,
          ))
      const metrics = window.__PJI_WORKBENCH_METRICS__
      metrics.tilesTransferred += 1
      metrics.tileBytesTransferred += result.rgba.byteLength + result.values.byteLength
      metrics.tilePixelsTransferred += result.width * result.height
      metrics.largestTilePixels = Math.max(metrics.largestTilePixels, result.width * result.height)
      return result
    },
  }
}

/** True when the Worker was busy or replaced the request, so the same tile can work later. */
export function canRetryTile(error: unknown): boolean {
  return (
    error instanceof ImagingRpcError &&
    error.detail.retryable &&
    (error.detail.code === 'ABORTED' || error.detail.code === 'LIMIT_EXCEEDED')
  )
}
