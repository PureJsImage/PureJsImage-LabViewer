import type { JsonValue } from '@pji-workbench/actions'
import type {
  AnalysisCatalog,
  AnalysisDryRunResponse,
  AnalysisResultHandleId,
  AnalysisTableFilter,
  AnalysisTableSort,
  RpcJsonObject,
} from '@pji-workbench/contracts'
import {
  type AdvancedPlanState,
  ANALYSIS_OPERATIONS,
  type MaterialsPanelState,
  type ParticleWorkflowSettings,
  thresholdGraph,
} from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import type { ParticleQualityReport } from '@pji-workbench/materials-analysis'
import { ActivityController } from '@pji-workbench/workbench-core'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ViewportRoi } from '../ScientificViewport.js'
import { beginUxTask, measureUxNextPaint } from '../ux-instrumentation.js'
import type { Messages } from './useMessages.js'
import type { View } from './useView.js'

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
  const { analysisCalibration, component, opened, setAnalysisDataset, setAnalysisOverlay } = view
  const [threshold, setThreshold] = useState(128)
  const [thresholdMode, setThresholdMode] = useState<
    'greater-than' | 'greater-than-or-equal' | 'less-than' | 'less-than-or-equal'
  >('greater-than')
  const [connectivity, setConnectivity] = useState<4 | 8>(8)
  const [thresholdControlsOpen, setThresholdControlsOpen] = useState(false)
  const [connectedPlanReady, setConnectedPlanReady] = useState(false)
  const [analysisCatalog, setAnalysisCatalog] = useState<AnalysisCatalog>()
  const [analysisState, setAnalysisState] = useState<MaterialsPanelState>({
    busy: false,
    tableOffset: 0,
  })
  const [particleMessage, setParticleMessage] = useState<string>()
  const [particleDryRun, setParticleDryRun] = useState<AnalysisDryRunResponse>()
  const [particleDryRunIdentity, setParticleDryRunIdentity] = useState<string>()
  const [advancedPlan, setAdvancedPlan] = useState<AdvancedPlanState>()
  const [advancedMessage, setAdvancedMessage] = useState<string>()
  const [previewEnabled, setPreviewEnabled] = useState(false)
  const [tableFilter, setTableFilter] = useState<AnalysisTableFilter>()
  const [tableSort, setTableSort] = useState<AnalysisTableSort>()
  const activity = useRef(new ActivityController())
  const previewResult = useRef<AnalysisResultHandleId | undefined>(undefined)
  const activeResult = useRef<AnalysisResultHandleId | undefined>(undefined)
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
    activeResult.current = undefined
    for (const id of handles) if (id !== undefined) void releaseAnalysisHandle(id)
    setPreviewEnabled(false)
    setAnalysisOverlay(undefined)
    setAnalysisDataset(undefined)
    setAnalysisState({ busy: false, tableOffset: 0 })
    setTableFilter(undefined)
    setTableSort(undefined)
    setConnectedPlanReady(false)
    setAdvancedPlan(undefined)
    setAdvancedMessage(undefined)
    setParticleMessage(undefined)
    setParticleDryRun(undefined)
    setParticleDryRunIdentity(undefined)
    priorParticleRun.current = undefined
  }, [releaseAnalysisHandle, setAnalysisDataset, setAnalysisOverlay])

  const cancelPreview = useCallback(async (): Promise<void> => {
    setPreviewEnabled(false)
    activity.current.analysis?.abort(new DOMException('Threshold preview cancelled', 'AbortError'))
    activity.current.analysis = undefined
    const handle = previewResult.current
    previewResult.current = undefined
    setAnalysisOverlay((current) => (current?.resultHandleId === handle ? undefined : current))
    setAnalysisDataset((current) => (current?.resultHandleId === handle ? undefined : current))
    setAnalysisState((current) => ({
      ...current,
      busy: false,
      message: 'Preview cancelled. The committed project is unchanged.',
    }))
    await releaseAnalysisHandle(handle)
  }, [releaseAnalysisHandle, setAnalysisDataset, setAnalysisOverlay])

  const previewThreshold = useCallback(async (): Promise<void> => {
    if (opened === undefined) return
    measureUxNextPaint('threshold.preview')
    const finishUxTask = beginUxTask('threshold.preview')
    activity.current.analysis?.abort(new DOMException('Superseded threshold preview', 'AbortError'))
    const controller = new AbortController()
    activity.current.analysis = controller
    const previous = previewResult.current
    previewResult.current = undefined
    const graph = thresholdGraph({ component, threshold, mode: thresholdMode })
    setAnalysisState((current) => ({
      ...current,
      busy: true,
      message: 'Validating a bounded threshold preview…',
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
          message: String(normalized.issues[0]?.['message'] ?? 'Threshold parameters are invalid.'),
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
          message: 'Preview plan is invalid.',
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
      previewResult.current = execution.resultHandleId
      setAnalysisOverlay({ resultHandleId: execution.resultHandleId, output: 'mask' })
      setAnalysisState((current) => ({
        ...current,
        busy: false,
        message: `Preview ready in ${execution.elapsedMilliseconds.toFixed(1)} ms. No history entry was created.`,
      }))
    } catch (previewError) {
      if (!controller.signal.aborted) {
        setAnalysisState((current) => ({
          ...current,
          busy: false,
          message: `${previewError instanceof Error ? previewError.message : 'Preview failed.'} The committed project is unchanged.`,
        }))
      }
    } finally {
      finishUxTask()
    }
  }, [
    analysisCalibration,
    client,
    component,
    opened,
    releaseAnalysisHandle,
    threshold,
    thresholdMode,
    setAnalysisOverlay,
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
      .then(setAnalysisCatalog)
      .catch((catalogError: unknown) => {
        if (!controller.signal.aborted)
          appendLog(`Analysis catalog failed: ${String(catalogError)}`)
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
      activeResult.current = undefined
      if (trackedAbort !== undefined && activity.current.analysis === trackedAbort)
        trackedAbort.abort(new DOMException('Dataset changed', 'AbortError'))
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

  return {
    activeResult,
    activity,
    advancedMessage,
    advancedPlan,
    analysisCatalog,
    analysisState,
    cancelPreview,
    connectedPlanReady,
    connectivity,
    discardPlaneResults,
    measuredRegion,
    particleDryRun,
    particleDryRunIdentity,
    particleMessage,
    previewResult,
    priorParticleRun,
    releaseAnalysisHandle,
    setAdvancedMessage,
    setAdvancedPlan,
    setAnalysisState,
    setConnectedPlanReady,
    setConnectivity,
    setParticleDryRun,
    setParticleDryRunIdentity,
    setParticleMessage,
    setPreviewEnabled,
    setTableFilter,
    setTableSort,
    setThreshold,
    setThresholdControlsOpen,
    setThresholdMode,
    tableFilter,
    tableSort,
    threshold,
    thresholdControlsOpen,
    thresholdMode,
  } as const
}

export type AnalysisSession = ReturnType<typeof useAnalysisSession>
