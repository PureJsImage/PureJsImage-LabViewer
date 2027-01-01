import type { ActionAbortSignal, JsonValue } from '@pji-workbench/actions'
import type { RpcJsonObject } from '@pji-workbench/contracts'
import {
  type AdvancedPlanState,
  DEFAULT_FFT_WORKSPACE,
  DEFAULT_SURFACE_WORKSPACE,
  type FftWorkspaceSettings,
  fftWorkflowGraph,
  histogramGraph,
  lineProfileGraph,
  type StackWorkspaceSettings,
  type SurfaceWorkspaceSettings,
  stackAxisForSelection,
  stackWorkflowGraph,
  statisticsGraph,
  surfaceWorkflowGraph,
} from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { type BatchRecipeRow, runBatchRecipe } from '@pji-workbench/materials-analysis'
import type { WorkspaceSnapshot } from '@pji-workbench/workspace'
import { useCallback, useRef, useState } from 'react'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import { createScienceImagingWorkerClient } from '../imaging-client.js'
import type { ViewportRoi } from '../ScientificViewport.js'
import { boundedOutcomeSummary, boundedResultSummary, json } from './action-values.js'
import { wholePlaneRoi } from './plane-regions.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { Measurements } from './useMeasurements.js'
import type { View } from './useView.js'

/** FFT, stack and surface workflows, batches of files, and the named analyses for actions. */
export function useAdvancedAnalysis({
  client,
  history,
  measurements,
  session,
  view,
}: {
  readonly client: ImagingWorkerClient
  readonly history: WorkspaceHistoryControls
  readonly measurements: Measurements
  readonly session: AnalysisSession
  readonly view: View
}) {
  const workspace = history.historyState.snapshot
  const { executeAnalysisGraph, planeRois } = measurements
  const { activity, analysisState, setAdvancedMessage, setAdvancedPlan, setAnalysisState } = session
  const { analysisCalibration, calibratedOpened, component, opened, selection } = view
  const [batchRows, setBatchRows] = useState<readonly BatchRecipeRow<unknown>[]>([])
  const batchCancel = useRef<(() => void) | undefined>(undefined)
  const batchCancelItem = useRef<((itemId: string) => boolean) | undefined>(undefined)
  const priorCommittedResult = useRef<JsonValue>({ available: false })

  const advancedContextIdentity = JSON.stringify({
    datasetHandleId: opened?.handleId,
    generation: opened?.generation,
    selection,
    component,
  })
  const advancedPlanIdentity = (settings: unknown): string =>
    JSON.stringify({ context: advancedContextIdentity, settings })

  const advancedRoi = useCallback(
    (roiId: string): ViewportRoi | undefined => {
      if (opened === undefined || selection === undefined) return undefined
      if (roiId === 'whole-plane') return wholePlaneRoi(calibratedOpened ?? opened, selection)
      return planeRois.find(({ id }) => id === roiId)
    },
    [calibratedOpened, opened, selection, planeRois],
  )

  const planAdvanced = useCallback(
    async (
      kind: AdvancedPlanState['kind'],
      identity: string,
      graph: WorkspaceSnapshot['analysis']['graph'],
      roi?: ViewportRoi,
    ): Promise<void> => {
      if (opened === undefined) return
      activity.current.analysis?.abort(new DOMException('Superseded advanced plan', 'AbortError'))
      const controller = new AbortController()
      activity.current.analysis = controller
      setAdvancedPlan(undefined)
      setAdvancedMessage(`Planning ${kind} workflow…`)
      setAnalysisState((current) => ({ ...current, busy: true }))
      try {
        const dryRun = await client.dryRunAnalysis(
          {
            datasetHandleId: opened.handleId,
            generation: opened.generation,
            graph: graph as unknown as RpcJsonObject,
            ...(roi === undefined ? {} : { roi: roi as unknown as RpcJsonObject }),
            ...(analysisCalibration === undefined ? {} : { calibration: analysisCalibration }),
          },
          controller.signal,
        )
        controller.signal.throwIfAborted()
        setAdvancedPlan({ kind, identity, dryRun })
        setAdvancedMessage(
          dryRun.valid
            ? `${kind.toUpperCase()} plan admitted. Review memory/work and run when ready.`
            : `${kind.toUpperCase()} plan refused; the project is unchanged.`,
        )
        setAnalysisState((current) => ({ ...current, busy: false, dryRun }))
      } catch (planError) {
        if (!controller.signal.aborted)
          setAdvancedMessage(
            planError instanceof Error ? planError.message : 'Advanced planning failed.',
          )
        setAnalysisState((current) => ({ ...current, busy: false }))
      }
    },
    [
      analysisCalibration,
      client,
      opened,
      activity,
      setAdvancedMessage,
      setAdvancedPlan,
      setAnalysisState,
    ],
  )

  const fftGraphFor = useCallback(
    (settings: FftWorkspaceSettings) => {
      if (selection === undefined) return undefined
      const roi = advancedRoi(settings.roiId)
      if (roi?.geometry.kind !== 'rectangle') return undefined
      return {
        roi,
        graph: fftWorkflowGraph({
          selection,
          component,
          roi: roi.geometry,
          spectrumDisplay: settings.spectrumDisplay,
          radialBins: settings.radialBins,
          azimuthalBins: settings.azimuthalBins,
          azimuthalMinimumRadius: 0,
          azimuthalMaximumRadius: 1,
          peakThreshold: settings.peakThreshold,
          minimumPeakDistance: settings.minimumPeakDistance,
          maximumPeaks: settings.maximumPeaks,
          maskKind: settings.maskKind,
          minimumRadius: settings.minimumRadius,
          maximumRadius: settings.maximumRadius,
          notchX: settings.notchX,
          notchY: settings.notchY,
          notchRadius: settings.notchRadius,
        }),
      }
    },
    [advancedRoi, component, selection],
  )

  const stackGraphFor = useCallback(
    (settings: StackWorkspaceSettings) =>
      selection === undefined
        ? undefined
        : stackWorkflowGraph({ ...settings, selection, component }),
    [component, selection],
  )

  const surfaceGraphFor = useCallback(
    (settings: SurfaceWorkspaceSettings) => {
      if (selection === undefined) return undefined
      const roi = advancedRoi(settings.roiId)
      if (roi === undefined) return undefined
      return {
        roi,
        graph: surfaceWorkflowGraph({
          selection,
          component,
          correction: settings.correction,
          polynomialDegree: settings.polynomialDegree,
          histogramBins: settings.histogramBins,
          profileX0: settings.profileX0,
          profileY0: settings.profileY0,
          profileX1: settings.profileX1,
          profileY1: settings.profileY1,
          profileSamples: settings.profileSamples,
          grainMethod: settings.grainMethod,
          grainPolarity: settings.grainPolarity,
          grainLower: settings.grainLower,
          grainUpper: settings.grainUpper,
        }),
      }
    },
    [advancedRoi, component, selection],
  )

  const runNamedAnalysisForAction = useCallback(
    async (
      kind:
        | 'roi-statistics'
        | 'histogram'
        | 'line-profile'
        | 'fft'
        | 'surface-level'
        | 'stack-align'
        | 'result-compare',
      actionSignal: ActionAbortSignal,
    ): Promise<JsonValue> => {
      if (kind === 'result-compare') {
        return json({
          current: boundedResultSummary(analysisState),
          previous: priorCommittedResult.current,
          note: 'Compare bounded summaries and result IDs. Do not dump tables into chat.',
        })
      }
      if (opened === undefined || selection === undefined)
        throw new Error('Open a dataset before running this analysis.')
      const selectedRoi = planeRois.find(({ id }) => id === workspace.workflow.selectedRoiId)
      const roi = selectedRoi ?? wholePlaneRoi(calibratedOpened ?? opened, selection)
      const roiId = selectedRoi?.id ?? 'whole-plane'
      if (kind === 'roi-statistics' || kind === 'histogram' || kind === 'line-profile') {
        if (
          kind === 'line-profile' &&
          roi.geometry.kind !== 'line-segment' &&
          roi.geometry.kind !== 'polyline'
        )
          throw new Error('Line profile requires a line ROI.')
        const graph =
          kind === 'roi-statistics'
            ? statisticsGraph(selection, component)
            : kind === 'histogram'
              ? histogramGraph(selection, component)
              : lineProfileGraph(selection, component)
        const outcome = await executeAnalysisGraph(graph, {
          roi,
          commit: false,
          throwOnError: true,
          signal: actionSignal,
        })
        if (outcome === undefined) throw new Error('The measurement did not produce a result.')
        return boundedOutcomeSummary(outcome)
      }
      if (kind === 'fft') {
        const workflow = fftGraphFor({ ...DEFAULT_FFT_WORKSPACE, roiId })
        if (workflow === undefined) throw new Error('FFT requires a rectangular source ROI.')
        const outcome = await executeAnalysisGraph(workflow.graph, {
          roi: workflow.roi,
          commit: false,
          throwOnError: true,
          signal: actionSignal,
          surface: 'advanced',
        })
        if (outcome === undefined) throw new Error('FFT did not produce a result.')
        return boundedOutcomeSummary(outcome)
      }
      if (kind === 'surface-level') {
        const workflow = surfaceGraphFor({
          ...DEFAULT_SURFACE_WORKSPACE,
          roiId,
        })
        if (workflow === undefined) throw new Error('Surface leveling requires an area ROI.')
        const outcome = await executeAnalysisGraph(workflow.graph, {
          roi: workflow.roi,
          commit: true,
          throwOnError: true,
          signal: actionSignal,
          surface: 'advanced',
        })
        if (outcome === undefined) throw new Error('Surface leveling did not produce a result.')
        priorCommittedResult.current = boundedResultSummary(analysisState)
        return boundedOutcomeSummary(outcome)
      }
      const stackAxis = stackAxisForSelection(opened.dataset.axes, selection.displayAxes)
      if (stackAxis === undefined) throw new Error('Stack alignment requires a stack axis.')
      const graph = stackGraphFor({
        stackAxis: stackAxis.id,
        startIndex: 0,
        endIndex: Math.max(0, stackAxis.length - 1),
        mode: 'align',
        columns: 4,
        referenceIndex: 0,
        maximumShift: 16,
        minimumPeakRatio: 1.2,
        edgePolicy: 'crop-overlap',
        fillValue: 0,
      })
      if (graph === undefined) throw new Error('Stack alignment could not build a workflow.')
      const outcome = await executeAnalysisGraph(graph, {
        commit: true,
        throwOnError: true,
        signal: actionSignal,
        surface: 'advanced',
      })
      if (outcome === undefined) throw new Error('Stack alignment did not produce a result.')
      priorCommittedResult.current = boundedResultSummary(analysisState)
      return boundedOutcomeSummary(outcome)
    },
    [
      analysisState,
      calibratedOpened,
      component,
      executeAnalysisGraph,
      fftGraphFor,
      opened,
      selection,
      stackGraphFor,
      surfaceGraphFor,
      planeRois,
      workspace.workflow.selectedRoiId,
    ],
  )

  const runBatchFiles = useCallback(
    async (files: readonly File[], concurrency: number): Promise<void> => {
      if (files.length === 0) return
      const graph = workspace.analysis.graph
      if (graph.nodes.length === 0) {
        setAdvancedMessage('Commit a validated recipe graph before starting a file batch.')
        return
      }
      const encoded = new TextEncoder().encode(JSON.stringify(graph))
      const digest = await crypto.subtle.digest('SHA-256', encoded)
      const recipeHash = [...new Uint8Array(digest)]
        .map((value) => value.toString(16).padStart(2, '0'))
        .join('')
      const items = files.map((file, index) => ({
        id: `batch-${index}-${file.name}-${file.size}-${file.lastModified}`,
        sourceIdentity: `local-file:${file.name}:${file.size}:${file.lastModified}`,
        sourceName: file.name,
        input: file,
      }))
      setBatchRows([])
      setAdvancedMessage(
        `Running ${items.length} local batch items with concurrency ${concurrency}…`,
      )
      setAnalysisState((current) => ({ ...current, busy: true }))
      try {
        const runner = runBatchRecipe<
          File,
          Readonly<{
            sourceIdentity: string
            outputs: readonly Readonly<{ kind: string; name: string }>[]
          }>
        >(items, {
          runId: crypto.randomUUID(),
          recipeHash,
          concurrency,
          outputSourceIdentity: (output) => output.sourceIdentity,
          onRow(row) {
            setBatchRows((current) => {
              const index = items.findIndex(({ id }) => id === row.itemId)
              const next = [...current]
              next[index] = row
              return next.filter(
                (candidate): candidate is BatchRecipeRow<unknown> => candidate !== undefined,
              )
            })
          },
          async execute(item, signal) {
            const batchClient = createScienceImagingWorkerClient()
            try {
              await batchClient.initialize()
              const source = await batchClient.openLocal([item.input], item.input, 1, signal)
              const descriptor = source.datasets.find(
                (d) => d.capabilities.planeReads.kind !== 'none',
              )
              if (descriptor === undefined)
                throw new Error('Batch source has no scientific dataset.')
              const openedDataset = await batchClient.openDataset(
                source.documentId,
                descriptor.id,
                1,
                signal,
              )
              const roi = wholePlaneRoi(openedDataset, openedDataset.selection)
              const request = {
                datasetHandleId: openedDataset.handleId,
                generation: openedDataset.generation,
                graph: graph as unknown as RpcJsonObject,
                roi: roi as unknown as RpcJsonObject,
              }
              const dryRun = await batchClient.dryRunAnalysis(request, signal)
              if (!dryRun.valid) {
                const detail = dryRun.issues
                  .map((issue) => {
                    if (typeof issue === 'string') return issue
                    if (typeof issue === 'object' && issue !== null) {
                      if ('message' in issue) return String(issue['message'])
                      return JSON.stringify(issue)
                    }
                    return ''
                  })
                  .filter((message) => message.length > 0)
                  .slice(0, 3)
                  .join(' ')
                throw new Error(
                  detail.length > 0
                    ? `Recipe is not valid for this dataset. ${detail}`
                    : 'Recipe is not valid for this dataset.',
                )
              }
              const execution = await batchClient.executeAnalysis(request, signal)
              await batchClient.releaseAnalysis({
                datasetHandleId: openedDataset.handleId,
                generation: openedDataset.generation,
                resultHandleId: execution.resultHandleId,
              })
              return {
                sourceIdentity: JSON.stringify(source.identity),
                outputs: execution.outputs.map(({ kind, name }) => ({ kind, name })),
              }
            } finally {
              batchClient.dispose()
            }
          },
        })
        batchCancel.current = () => runner.cancelAll()
        batchCancelItem.current = (itemId) => runner.cancelItem(itemId)
        const result = await runner.result
        setBatchRows(result.rows)
        const succeeded = result.rows.filter(({ status }) => status === 'succeeded').length
        const failed = result.rows.filter(({ status }) => status === 'failed').length
        const cancelled = result.rows.filter(({ status }) => status === 'cancelled').length
        setAdvancedMessage(
          `Batch complete: ${succeeded} succeeded, ${failed} failed, ${cancelled} cancelled. Unrelated items remained isolated.`,
        )
      } catch (batchError) {
        setAdvancedMessage(batchError instanceof Error ? batchError.message : 'Batch setup failed.')
      } finally {
        batchCancel.current = undefined
        batchCancelItem.current = undefined
        setAnalysisState((current) => ({ ...current, busy: false }))
      }
    },
    [workspace.analysis.graph, setAdvancedMessage, setAnalysisState],
  )

  return {
    advancedContextIdentity,
    advancedPlanIdentity,
    batchCancel,
    batchCancelItem,
    batchRows,
    fftGraphFor,
    planAdvanced,
    runBatchFiles,
    runNamedAnalysisForAction,
    setBatchRows,
    stackGraphFor,
    surfaceGraphFor,
  } as const
}

export type AdvancedAnalysis = ReturnType<typeof useAdvancedAnalysis>
