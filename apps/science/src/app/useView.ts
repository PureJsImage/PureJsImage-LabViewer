import {
  type DisplayMapping,
  type OpenedDatasetDescriptor,
  type OpenedSourceDescriptor,
  type PlaneSelection,
  type RenderTile,
  withoutPrintResolution,
} from '@pji-workbench/contracts'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import type { CalibrationOverride, WorkspaceSnapshot } from '@pji-workbench/workspace'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  AnalysisDatasetSelection,
  AnalysisOverlaySelection,
  ScientificViewportApi,
} from '../ScientificViewport.js'
import { useDisplayRange } from './useDisplayRange.js'
import type { Messages } from './useMessages.js'
import { createViewNumber } from './view-number.js'

/** The open dataset with the pixel size that lengths are made from: of the file, or of a person. */
function withPixelSize(
  opened: OpenedDatasetDescriptor | undefined,
  calibration: CalibrationOverride | undefined,
): OpenedDatasetDescriptor | undefined {
  if (opened === undefined) return undefined
  const dataset = withoutPrintResolution(opened.dataset)
  if (calibration === undefined) return dataset === opened.dataset ? opened : { ...opened, dataset }
  return {
    ...opened,
    dataset: {
      ...dataset,
      axes: dataset.axes.map((axis) => {
        const index = calibration.axisIds.indexOf(axis.id)
        if (index < 0) return axis
        const magnitude = calibration.unitsPerPixel[index]
        if (magnitude === undefined) return axis
        const direction = axis.coordinates.type === 'linear' && axis.coordinates.step < 0 ? -1 : 1
        return {
          ...axis,
          unit: calibration.unit,
          coordinates: {
            type: 'linear' as const,
            origin: axis.coordinates.type === 'linear' ? axis.coordinates.origin : 0,
            step: magnitude * direction,
          },
        }
      }),
    },
  }
}

/**
 * What the image area shows: the open dataset, its plane, component and contrast, or the result of
 * an analysis over it.
 */
export function useView({
  client,
  messages,
  workspace,
}: {
  readonly client: ImagingWorkerClient
  readonly messages: Messages
  readonly workspace: WorkspaceSnapshot
}) {
  const { appendLog, setError, setLog } = messages
  const [viewNumber] = useState(createViewNumber)
  const [source, setSource] = useState<OpenedSourceDescriptor>()
  const [opened, setOpened] = useState<OpenedDatasetDescriptor>()
  const [selection, setSelection] = useState<PlaneSelection>()
  const [component, setComponent] = useState(0)
  const [mapping, setMapping] = useState<DisplayMapping>({ mode: 'linear', range: 'auto' })
  const [histogram, setHistogram] = useState<readonly number[]>([])
  const [analysisOverlay, setAnalysisOverlay] = useState<AnalysisOverlaySelection>()
  const [analysisDataset, setAnalysisDataset] = useState<
    AnalysisDatasetSelection & { readonly label: string }
  >()
  const openedRef = useRef<OpenedDatasetDescriptor | undefined>(undefined)
  const viewportApi = useRef<ScientificViewportApi | null>(null)
  const openedAt = useRef(0)
  const displayedRasterKey =
    analysisDataset === undefined
      ? 'source'
      : `analysis:${analysisDataset.resultHandleId}:${analysisDataset.output}`
  // biome-ignore lint/correctness/useExhaustiveDependencies: another image needs its own contrast.
  useEffect(() => {
    setMapping({ mode: 'linear', range: 'auto' })
  }, [displayedRasterKey])
  const displayMapping = useDisplayRange(
    client,
    opened,
    selection,
    analysisDataset,
    component,
    mapping,
  )
  openedRef.current = opened
  const hasDataset = opened !== undefined && selection !== undefined
  const datasetName = opened?.dataset.name ?? opened?.dataset.id
  const activeCalibration = workspace.calibrations.find(
    ({ datasetReferenceId: id }) => id === workspace.active?.datasetReferenceId,
  )
  const calibratedOpened = useMemo(
    () => withPixelSize(opened, activeCalibration),
    [activeCalibration, opened],
  )
  const analysisCalibration =
    activeCalibration === undefined
      ? undefined
      : {
          axisIds: activeCalibration.axisIds,
          unitsPerPixel: activeCalibration.unitsPerPixel,
          unit: activeCalibration.unit,
        }

  const onTile = useCallback(
    (tile: RenderTile, first: boolean): void => {
      if (!first) return
      setHistogram(tile.histogram)
      if (window.__PJI_WORKBENCH_METRICS__.firstTileMilliseconds !== null) return
      const elapsed = performance.now() - openedAt.current
      window.__PJI_WORKBENCH_METRICS__.firstTileMilliseconds = elapsed
      setLog((current) => [
        ...current.slice(-20),
        `${new Date().toLocaleTimeString()} · First tile in ${elapsed.toFixed(1)} ms`,
      ])
    },
    [setLog],
  )

  const setViewportApi = useCallback((api: ScientificViewportApi | null): void => {
    viewportApi.current = api
  }, [])

  const exportViewportPng = useCallback(async (): Promise<void> => {
    const api = viewportApi.current
    if (api === null) return
    let blob: Blob
    try {
      blob = await api.exportPng()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The picture could not be saved.')
      return
    }
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'purejsimage-rendered-view.png'
    anchor.click()
    URL.revokeObjectURL(url)
    appendLog(
      `Exported rendered PNG with ${mapping.mode} display mapping; source pixels were unchanged.`,
    )
  }, [appendLog, mapping.mode, setError])

  return {
    activeCalibration,
    analysisCalibration,
    analysisDataset,
    analysisOverlay,
    calibratedOpened,
    component,
    datasetName,
    displayMapping,
    exportViewportPng,
    hasDataset,
    histogram,
    onTile,
    opened,
    openedAt,
    openedRef,
    selection,
    setAnalysisDataset,
    setAnalysisOverlay,
    setComponent,
    setHistogram,
    setMapping,
    setOpened,
    setSelection,
    setSource,
    setViewportApi,
    source,
    viewNumber,
    viewportApi,
  } as const
}

export type View = ReturnType<typeof useView>
