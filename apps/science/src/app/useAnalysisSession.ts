import type { JsonValue } from '@pji-workbench/actions'
import type {
  AnalysisCatalog,
  AnalysisResultHandleId,
  AnalysisTableFilter,
  AnalysisTableSort,
  RpcJsonObject,
} from '@pji-workbench/contracts'
import {
  ANALYSIS_OPERATIONS,
  type AnalysisTaskId,
  type MaterialsPanelState,
  type ParticleWorkflowSettings,
  runTime,
  type ThresholdSettings,
  thresholdGraph,
} from '@pji-workbench/domain-science'
import { type ImagingWorkerClient, isStaleIdError } from '@pji-workbench/imaging'
import type { ParticleQualityReport } from '@pji-workbench/materials-analysis'
import { ActivityController } from '@pji-workbench/workbench-core'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ViewportRoi } from '../ScientificViewport.js'
import { beginUxTask, measureUxNextPaint } from '../ux-instrumentation.js'
import type { Messages } from './useMessages.js'
import type { View } from './useView.js'

/** What the image and the table show of a result. */
interface Shown {
  readonly dataset?: View['analysisDataset']
  readonly filter?: AnalysisTableFilter | undefined
  readonly overlay?: View['analysisOverlay']
  readonly sort?: AnalysisTableSort | undefined
}

/**
 * The results in the Worker that the screen shows, and everything that ends with them: a preview,
 * a plan, a page of a table. A dataset change releases them exactly once.
 */
export function useAnalysisSession({
  client,
  messages,
  view,
}: {
  readonly client: ImagingWorkerClient
  readonly messages: Messages
  readonly view: View
}) {
  const { appendLog } = messages
  const {
    analysisCalibration,
    analysisDataset,
    analysisOverlay,
    component,
    opened,
    setAnalysisDataset,
    setAnalysisOverlay,
  } = view
  const [threshold, setThreshold] = useState(128)
  const [thresholdMode, setThresholdMode] = useState<ThresholdSettings['mode']>('greater-than')
  const [connectivity, setConnectivity] = useState<4 | 8>(8)
  /** The open question of the Analysis tab. */
  const [analysisTask, setAnalysisTask] = useState<AnalysisTaskId | undefined>('values')
  const setThresholdControlsOpen = useCallback((open: boolean) => {
    if (open) setAnalysisTask('regions')
  }, [])
  const [analysisCatalog, setAnalysisCatalog] = useState<AnalysisCatalog>()
  const [analysisState, setAnalysisState] = useState<MaterialsPanelState>({
    busy: false,
    tableOffset: 0,
  })
  const [previewEnabled, setPreviewEnabled] = useState(false)
  const [tableFilter, setTableFilter] = useState<AnalysisTableFilter>()
  const [tableSort, setTableSort] = useState<AnalysisTableSort>()
  const activity = useRef(new ActivityController())
  const previewResult = useRef<AnalysisResultHandleId | undefined>(undefined)
  const activeResult = useRef<AnalysisResultHandleId | undefined>(undefined)
  const onScreen = useRef<Shown>({})
  useEffect(() => {
    onScreen.current = {
      dataset: analysisDataset,
      filter: tableFilter,
      overlay: analysisOverlay,
      sort: tableSort,
    }
  }, [analysisDataset, analysisOverlay, tableFilter, tableSort])
  const covered = useRef<Shown | undefined>(undefined)
  const [previewed, setPreviewed] =
    useState<Readonly<{ task: AnalysisTaskId | undefined; handle: AnalysisResultHandleId }>>()
  /** What is on the screen, or what a preview covers. */
  const shownWithoutPreview = useCallback((): Shown => covered.current ?? onScreen.current, [])
  const markPreview = useCallback(
    (task: AnalysisTaskId | undefined, handle: AnalysisResultHandleId, beneath: Shown): void => {
      previewResult.current = handle
      covered.current = beneath
      setPreviewed({ task, handle })
    },
    [],
  )
  const priorParticleRun = useRef<
    | Readonly<{
        result: JsonValue
        settings: ParticleWorkflowSettings
        quality: ParticleQualityReport | undefined
      }>
    | undefined
  >(undefined)
  // The drawn region behind the results on the screen. Its numbers are wrong once it changes.
  const measuredRegion = useRef<ViewportRoi | undefined>(undefined)

  const releaseAnalysisHandle = useCallback(
    async (
      handle: AnalysisResultHandleId | undefined,
      dataset = opened,
      workerClient = client,
    ): Promise<void> => {
      if (handle === undefined || dataset === undefined) return
      try {
        await workerClient.releaseAnalysis({
          datasetHandleId: dataset.handleId,
          generation: dataset.generation,
          resultHandleId: handle,
        })
      } catch (releaseError) {
        // Its file is closed, and the result with it.
        if (isStaleIdError(releaseError)) return
        appendLog(
          `Analysis result was already released: ${releaseError instanceof Error ? releaseError.message : 'stale handle'}`,
        )
      }
    },
    [appendLog, client, opened],
  )

  const discardPlaneResults = useCallback(() => {
    activity.current.cancelAnalysis('The active plane changed.')
    activity.current.clearAnalysis()
    measuredRegion.current = undefined
    const handles = new Set([previewResult.current, activeResult.current])
    previewResult.current = undefined
    covered.current = undefined
    activeResult.current = undefined
    for (const id of handles) if (id !== undefined) void releaseAnalysisHandle(id)
    setPreviewEnabled(false)
    setAnalysisOverlay(undefined)
    setAnalysisDataset(undefined)
    setAnalysisState({ busy: false, tableOffset: 0 })
    setTableFilter(undefined)
    setTableSort(undefined)
    priorParticleRun.current = undefined
  }, [releaseAnalysisHandle, setAnalysisDataset, setAnalysisOverlay])

  /** Takes a preview off the screen. What it covered is there again. */
  const uncover = useCallback((): AnalysisResultHandleId | undefined => {
    const handle = previewResult.current
    const beneath = covered.current
    previewResult.current = undefined
    covered.current = undefined
    setPreviewed(undefined)
    if (handle !== undefined && beneath !== undefined) {
      setAnalysisOverlay(beneath.overlay)
      setAnalysisDataset(beneath.dataset)
      setTableFilter(beneath.filter)
      setTableSort(beneath.sort)
    }
    setAnalysisState(({ task, ...current }) => ({
      ...(current.beneath ?? current),
      ...(task === undefined ? {} : { task }),
      busy: false,
    }))
    return handle
  }, [setAnalysisDataset, setAnalysisOverlay])

  const cancelPreview = useCallback(async (): Promise<void> => {
    setPreviewEnabled(false)
    activity.current.analysis?.abort(new DOMException('Threshold preview cancelled', 'AbortError'))
    activity.current.analysis = undefined
    const handle = uncover()
    setAnalysisState((current) => ({
      ...current,
      message: 'Preview closed. Nothing was changed.',
    }))
    await releaseAnalysisHandle(handle)
  }, [releaseAnalysisHandle, uncover])

  const previewThreshold = useCallback(async (): Promise<void> => {
    if (opened === undefined) return
    measureUxNextPaint('threshold.preview')
    const finishUxTask = beginUxTask('threshold.preview')
    activity.current.analysis?.abort(new DOMException('Superseded threshold preview', 'AbortError'))
    const controller = new AbortController()
    activity.current.analysis = controller
    const beneath = shownWithoutPreview()
    const previous = uncover()
    const graph = thresholdGraph({ component, threshold, mode: thresholdMode })
    setAnalysisState((current) => ({
      ...current,
      busy: true,
      task: 'regions',
      message: 'Looking for the values past the threshold…',
    }))
    try {
      if (previous !== undefined) await releaseAnalysisHandle(previous)
      controller.signal.throwIfAborted()
      const normalized = await client.normalizeAnalysisParameters(
        {
          datasetHandleId: opened.handleId,
          generation: opened.generation,
          operation: { id: ANALYSIS_OPERATIONS.threshold, version: 1 },
          parameters: graph.nodes[0]?.parameters ?? {},
        },
        controller.signal,
      )
      controller.signal.throwIfAborted()
      if (!normalized.valid) {
        setAnalysisState((current) => ({
          ...current,
          busy: false,
          message: String(
            normalized.issues[0]?.['message'] ?? 'This threshold does not fit the image.',
          ),
        }))
        return
      }
      const dryRun = await client.dryRunAnalysis(
        {
          datasetHandleId: opened.handleId,
          generation: opened.generation,
          graph: graph as unknown as RpcJsonObject,
          ...(analysisCalibration === undefined ? {} : { calibration: analysisCalibration }),
        },
        controller.signal,
      )
      controller.signal.throwIfAborted()
      setAnalysisState((current) => ({ ...current, dryRun }))
      if (!dryRun.valid) {
        setAnalysisState((current) => ({
          ...current,
          busy: false,
          message: String(
            dryRun.issues[0]?.['message'] ?? 'This threshold does not fit the image.',
          ),
        }))
        return
      }
      const execution = await client.executeAnalysis(
        {
          datasetHandleId: opened.handleId,
          generation: opened.generation,
          graph: graph as unknown as RpcJsonObject,
          ...(analysisCalibration === undefined ? {} : { calibration: analysisCalibration }),
        },
        controller.signal,
      )
      if (controller.signal.aborted) {
        await releaseAnalysisHandle(execution.resultHandleId)
        return
      }
      markPreview('regions', execution.resultHandleId, beneath)
      setAnalysisOverlay({ resultHandleId: execution.resultHandleId, output: 'mask' })
      setAnalysisState((current) => ({
        ...current,
        busy: false,
        message: `Preview ready in ${runTime(execution.elapsedMilliseconds)}. It is not saved.`,
      }))
    } catch (previewError) {
      if (!controller.signal.aborted) {
        setAnalysisState((current) => ({
          ...current,
          busy: false,
          message: `${previewError instanceof Error ? previewError.message : 'The preview did not work.'} Nothing was changed.`,
        }))
      }
    } finally {
      finishUxTask()
    }
  }, [
    analysisCalibration,
    client,
    component,
    markPreview,
    opened,
    releaseAnalysisHandle,
    shownWithoutPreview,
    threshold,
    thresholdMode,
    setAnalysisOverlay,
    uncover,
  ])

  useEffect(() => {
    if (!previewEnabled || opened === undefined) return
    const timer = window.setTimeout(() => void previewThreshold(), 250)
    return () => window.clearTimeout(timer)
  }, [opened, previewEnabled, previewThreshold])

  useEffect(() => {
    if (opened === undefined) {
      setAnalysisCatalog(undefined)
      return
    }
    const controller = new AbortController()
    void client
      .analysisCatalog(
        { datasetHandleId: opened.handleId, generation: opened.generation },
        controller.signal,
      )
      .then((catalog) => {
        if (!controller.signal.aborted) setAnalysisCatalog(catalog)
      })
      .catch((catalogError: unknown) => {
        if (!controller.signal.aborted)
          appendLog(
            `The list of operations did not load: ${catalogError instanceof Error ? catalogError.message : String(catalogError)}`,
          )
      })
    return () => controller.abort()
  }, [appendLog, client, opened])

  useEffect(() => {
    const trackedAbort = activity.current.analysis
    const trackedOpened = opened
    return () => {
      const preview = previewResult.current
      const active = activeResult.current
      previewResult.current = undefined
      covered.current = undefined
      activeResult.current = undefined
      if (trackedAbort !== undefined && activity.current.analysis === trackedAbort) {
        trackedAbort.abort(new DOMException('Dataset changed', 'AbortError'))
        activity.current.clearAnalysis()
      }
      if (trackedOpened !== undefined) {
        for (const handle of [preview, active]) {
          if (handle !== undefined) {
            void client
              .releaseAnalysis({
                datasetHandleId: trackedOpened.handleId,
                generation: trackedOpened.generation,
                resultHandleId: handle,
              })
              .catch(() => undefined)
          }
        }
      }
    }
  }, [client, opened])

  // Another image, a saved project or a new result can take the place of a preview.
  const previewedTask =
    previewed !== undefined &&
    [analysisDataset, analysisOverlay, analysisState.execution].some(
      (shown) => shown?.resultHandleId === previewed.handle,
    )
      ? previewed.task
      : undefined

  return {
    activeResult,
    activity,
    analysisCatalog,
    analysisState,
    analysisTask,
    cancelPreview,
    connectivity,
    discardPlaneResults,
    markPreview,
    measuredRegion,
    previewedTask,
    previewResult,
    priorParticleRun,
    releaseAnalysisHandle,
    setAnalysisState,
    setAnalysisTask,
    setConnectivity,
    setPreviewEnabled,
    setTableFilter,
    setTableSort,
    setThreshold,
    setThresholdControlsOpen,
    setThresholdMode,
    shownWithoutPreview,
    tableFilter,
    tableSort,
    threshold,
    thresholdMode,
  } as const
}

export type AnalysisSession = ReturnType<typeof useAnalysisSession>
