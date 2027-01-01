import type { ActionAbortSignal } from '@pji-workbench/actions'
import type {
  AnalysisDryRunResponse,
  AnalysisExecutionResponse,
  AnalysisOverlayView,
  AnalysisResultHandleId,
  AnalysisSeriesExport,
  AnalysisTableFilter,
  AnalysisTablePage,
  AnalysisTableSort,
  OpenedDatasetDescriptor,
  RpcJsonObject,
} from '@pji-workbench/contracts'
import { formatCount } from '@pji-workbench/contracts'
import {
  analysisPageRows,
  appendDatasetAnalysisGraph,
  connectedRegionRule,
  formatRoughnessHeadline,
  foundObjectsNote,
  histogramGraph,
  isCenterPeak,
  lineProfileGraph,
  type MaterialsPanelState,
  operationTitle,
  type ResultSettings,
  resultWord,
  runTime,
  settingsOfGraph,
  TABLE_PAGE_ROWS,
  toolboxOperationGraph,
} from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import type { WorkspaceSnapshot } from '@pji-workbench/workspace'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useOpenedCitation } from '../features/citation/useOpenedCitation.js'
import { useRegionCitations } from '../features/citation/useRegionCitations.js'
import { MAX_EXPORT_ROWS } from '../features/export.js'
import { atLevel, inFullImage } from '../features/measure/image-level.js'
import { nextRegionName, regionInPixels } from '../features/measure/region-shape.js'
import { useMarkWords } from '../features/measure/useMarkWords.js'
import { useRegionValues } from '../features/measure/useRegionValues.js'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import type { RoiTool, ViewportRoi } from '../ScientificViewport.js'
import { beginUxTask, measureUxNextPaint } from '../ux-instrumentation.js'
import { abortSignal, type ToolboxOperation } from './action-values.js'
import { matchesRoiPlane, PARTICLE_WHOLE_PLANE_ID } from './plane-regions.js'
import { stepsMutations } from './saved-steps.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import { useEvidence } from './useEvidence.js'
import type { Messages } from './useMessages.js'
import type { Panels } from './usePanels.js'
import type { View } from './useView.js'

export interface AnalysisGraphOutcome {
  readonly dryRun: AnalysisDryRunResponse
  readonly execution: AnalysisExecutionResponse
  readonly table?: AnalysisTablePage
  readonly tableOutput?: string
  readonly message: string
}

/** The parts of a result that the Results panel shows beside its summary. */
type ResultParts = Pick<
  MaterialsPanelState,
  'distribution' | 'hasCenter' | 'seriesExports' | 'table' | 'tableOutput' | 'tableRows'
>

// The results that have a plot of their own.
const SERIES = new Set([
  'sizeDistribution',
  'distribution',
  'radialProfile',
  'azimuthalProfile',
  'surfaceProfile',
  'profile',
  'histogram',
  'heightHistogram',
])

export function analysisOutputLabel(
  output: string,
  graph: WorkspaceSnapshot['analysis']['graph'],
): string {
  switch (output) {
    case 'magnitude':
      return 'FFT magnitude'
    case 'power':
      return 'FFT power'
    case 'frequencyMask':
      return 'frequency mask'
    case 'corrected': {
      const source = graph.outputs.find(({ name }) => name === output)?.source
      if (source?.kind !== 'node') return 'surface height'
      const parameters = graph.nodes.find(({ id }) => id === source.nodeId)?.parameters
      if (parameters && typeof parameters === 'object' && 'correction' in parameters) {
        return parameters['correction'] === 'none' ? 'raw surface' : 'leveled surface'
      }
      return 'surface height'
    }
    case 'grainMask':
      return 'grain mask'
    default:
      return resultWord(output).toLowerCase()
  }
}

/** The regions of the plane on the screen, and the analysis runs that measure them. */
export function useMeasurements({
  client,
  history,
  messages,
  panels,
  session,
  view,
}: {
  readonly client: ImagingWorkerClient
  readonly history: WorkspaceHistoryControls
  readonly messages: Messages
  readonly panels: Panels
  readonly session: AnalysisSession
  readonly view: View
}) {
  const evidence = useEvidence()
  const { applyProjectMutation, currentSnapshot, historyState } = history
  const workspace = historyState.snapshot
  const { appendLog, setError } = messages
  const { openInspector, setBottomTab, setInspectorTab } = panels
  const {
    activeResult,
    activity,
    cancelPreview,
    discardPlaneResults,
    markPreview,
    measuredRegion,
    releaseAnalysisHandle,
    setAnalysisState,
    setTableFilter,
    setTableSort,
    shownWithoutPreview,
  } = session
  const {
    analysisCalibration,
    analysisDataset,
    component,
    opened,
    selection,
    setAnalysisDataset,
    setAnalysisOverlay,
    shownLevel,
    viewNumber,
  } = view
  const planeRois = useMemo(
    () =>
      workspace.analysis.roiSet.rois.filter((roi) => selection && matchesRoiPlane(roi, selection)),
    [selection, workspace.analysis.roiSet.rois],
  )
  const selectedRegion = workspace.analysis.roiSet.rois.find(
    (r) => r.id === workspace.workflow.selectedRoiId,
  )
  const selectedOnPlane =
    selectedRegion && planeRois.includes(selectedRegion) ? selectedRegion : undefined
  const [roiTool, setRoiTool] = useState<RoiTool>('select')
  // For one open image. The form of another one starts closed.
  const [sizeFormOf, setSizeFormOf] = useState<string>()
  const measuredRegions = useMemo(
    () =>
      planeRois.flatMap((roi) => {
        const region = opened && regionInPixels(roi, opened.dataset.axes)
        return region === undefined ? [] : [region]
      }),
    [opened, planeRois],
  )
  /** What the image area draws: the regions in the pixels of the level on the screen. */
  const visibleRois = useMemo(
    () =>
      measuredRegions
        .filter((roi) => roi.presentation?.style?.['visible'] !== false)
        .map((roi) =>
          shownLevel === undefined ? roi : { ...roi, geometry: atLevel(roi.geometry, shownLevel) },
        ),
    [measuredRegions, shownLevel],
  )
  // A region on top of a result is measured in that result, so its graph is needed again.
  const resultGraphs = useRef(new Map<string, WorkspaceSnapshot['analysis']['graph']>())
  const graphOf = useCallback((handle: string) => resultGraphs.current.get(handle), [])
  const values = useRegionValues({
    client,
    graphOf,
    regions: measuredRegions,
    selected: measuredRegions.find(({ id }) => id === selectedOnPlane?.id),
    view,
  })
  const { regionNotes, sizeOnScreen } = useMarkWords(view, measuredRegions, values)
  const citations = useRegionCitations({ client, evidence, values, view })
  const openedCitation = useOpenedCitation({ client, evidence, view })
  const hasCitation = openedCitation.citation !== undefined
  const { source } = view
  // The answer about an opened citation stays in front, also when its file opens.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new image shows another tab.
  useEffect(() => {
    if (hasCitation) openInspector('roi')
  }, [hasCitation, openInspector, source])

  const loadTablePage = useCallback(
    async (
      execution: AnalysisExecutionResponse,
      offset: number,
      filter: AnalysisTableFilter | undefined,
      sort: AnalysisTableSort | undefined,
      dataset = opened,
      workerClient = client,
    ): Promise<AnalysisTablePage | undefined> => {
      const output = execution.outputs.find(
        (candidate) => candidate.kind === 'result' && candidate.summary['kind'] === 'table',
      )
      if (dataset === undefined || output === undefined) return undefined
      return workerClient.requestAnalysisTablePage({
        datasetHandleId: dataset.handleId,
        generation: dataset.generation,
        resultHandleId: execution.resultHandleId,
        output: output.name,
        offset,
        limit: TABLE_PAGE_ROWS,
        ...(filter === undefined ? {} : { filter }),
        ...(sort === undefined ? {} : { sort }),
      })
    },
    [client, opened],
  )

  /** The first page of the table and the plots of a result. */
  const loadResultParts = useCallback(
    async (
      execution: AnalysisExecutionResponse,
      signal?: AbortSignal,
      dataset = opened,
      workerClient = client,
    ): Promise<ResultParts> => {
      if (dataset === undefined) return {}
      const table = await loadTablePage(execution, 0, undefined, undefined, dataset, workerClient)
      const tableOutput = execution.outputs.find(
        (candidate) => candidate.kind === 'result' && candidate.summary['kind'] === 'table',
      )?.name
      const seriesExports = await Promise.all(
        execution.outputs
          .filter(({ kind, name }) => kind === 'result' && SERIES.has(name))
          .map(async ({ name }) => ({
            name,
            data: (await workerClient.requestAnalysisSeriesExport(
              {
                datasetHandleId: dataset.handleId,
                generation: dataset.generation,
                resultHandleId: execution.resultHandleId,
                output: name,
                maxRows: MAX_EXPORT_ROWS,
              },
              signal,
            )) as AnalysisSeriesExport,
          })),
      )
      const distribution = seriesExports.find(
        ({ name }) => name === 'sizeDistribution' || name === 'distribution',
      )?.data
      return {
        ...(table === undefined ? {} : { table, tableRows: table.totalRows }),
        // The peaks come with the highest first, and that is the center when it is there.
        ...(tableOutput === 'peaks' && table && analysisPageRows(table).some(isCenterPeak)
          ? { hasCenter: true as const }
          : {}),
        ...(tableOutput === undefined ? {} : { tableOutput }),
        ...(distribution === undefined ? {} : { distribution }),
        ...(seriesExports.length === 0 ? {} : { seriesExports }),
      }
    },
    [client, loadTablePage, opened],
  )

  const executeAnalysisGraph = useCallback(
    async (
      graph: WorkspaceSnapshot['analysis']['graph'],
      options: {
        readonly roi?: ViewportRoi
        readonly overlay?: string
        readonly overlayView?: AnalysisOverlayView
        readonly overlayTableOutput?: string
        readonly commit?: boolean
        readonly preview?: boolean
        readonly throwOnError?: boolean
        /** The settings of the form that started this. */
        readonly from?: ResultSettings
        readonly dataset?: OpenedDatasetDescriptor
        readonly workerClient?: ImagingWorkerClient
        readonly signal?: ActionAbortSignal
        /** What a person must know about the result of a prepared example. */
        readonly note?: string
      } = {},
    ): Promise<AnalysisGraphOutcome | undefined> => {
      const target = options.dataset ?? opened
      const targetClient = options.workerClient ?? client
      if (target === undefined) {
        if (options.throwOnError === true)
          throw new Error('No opened dataset is available for analysis.')
        return undefined
      }
      const shown = shownWithoutPreview()
      const cancellation = cancelPreview()
      const controller = new AbortController()
      const externalSignal = abortSignal(options.signal)
      externalSignal?.throwIfAborted()
      const abortFromExternal = (): void =>
        controller.abort(externalSignal?.reason ?? new DOMException('Aborted', 'AbortError'))
      externalSignal?.addEventListener('abort', abortFromExternal, { once: true })
      activity.current.analysis = controller
      let uncommittedResult: AnalysisResultHandleId | undefined
      const from = options.from ?? settingsOfGraph(graph)
      // A run that ends without a result gives back what was on the screen.
      const before = { ...shown, region: measuredRegion.current }
      const endWithout = (ended: 'cancelled' | 'failed' | 'refused', message: string): void => {
        if (options.preview !== true) {
          measuredRegion.current = before.region
          if (before.dataset?.resultHandleId === activeResult.current)
            setAnalysisDataset(before.dataset)
          if (before.overlay?.resultHandleId === activeResult.current)
            setAnalysisOverlay(before.overlay)
        }
        setAnalysisState((current) => ({ ...current, busy: false, ended, message }))
      }
      if (options.preview !== true) {
        measuredRegion.current = currentSnapshot().analysis.roiSet.rois.find(
          ({ id }) => id === options.roi?.id,
        )
        setAnalysisOverlay(undefined)
        setAnalysisDataset(undefined)
      }
      setAnalysisState(({ ended: _ended, task: _task, ...current }) => ({
        ...current,
        busy: true,
        message: 'Checking these settings…',
        ...(from === undefined ? {} : { task: from.task }),
      }))
      try {
        await cancellation
        controller.signal.throwIfAborted()
        const request = {
          datasetHandleId: target.handleId,
          generation: target.generation,
          graph: graph as unknown as RpcJsonObject,
          ...(analysisCalibration === undefined ? {} : { calibration: analysisCalibration }),
          ...(options.roi === undefined ? {} : { roi: options.roi as unknown as RpcJsonObject }),
        }
        const dryRun = await targetClient.dryRunAnalysis(request, controller.signal)
        controller.signal.throwIfAborted()
        setAnalysisState((current) => ({ ...current, dryRun }))
        if (!dryRun.valid) {
          const validationMessage = 'These settings do not fit this image. Nothing was changed.'
          endWithout('refused', validationMessage)
          if (options.throwOnError === true) throw new Error(validationMessage)
          return undefined
        }
        setAnalysisState((current) => ({ ...current, message: 'Working…' }))
        const execution = await targetClient.executeAnalysis(request, controller.signal)
        uncommittedResult = execution.resultHandleId
        controller.signal.throwIfAborted()
        const parts = await loadResultParts(execution, controller.signal, target, targetClient)
        const { table, tableOutput } = parts
        controller.signal.throwIfAborted()
        // A preview before this one was closed above.
        const previous = options.preview === true ? undefined : activeResult.current
        if (options.preview === true) markPreview(from?.task, execution.resultHandleId, shown)
        else activeResult.current = execution.resultHandleId
        uncommittedResult = undefined
        // Nothing waits here. A cancel could take away the result before and not show this one.
        void releaseAnalysisHandle(previous, target, targetClient)
        if (options.commit === true) {
          // One step of Undo.
          const gesture = Symbol('steps')
          for (const mutation of stepsMutations(graph, options.roi))
            applyProjectMutation(mutation, gesture)
        }
        const derivedDataset =
          options.overlay === undefined
            ? execution.outputs.find(({ kind }) => kind === 'dataset')
            : undefined
        if (derivedDataset !== undefined) resultGraphs.current.set(execution.resultHandleId, graph)
        setAnalysisDataset(
          derivedDataset?.kind === 'dataset'
            ? {
                resultHandleId: execution.resultHandleId,
                output: derivedDataset.name,
                label: analysisOutputLabel(derivedDataset.name, graph),
                descriptor:
                  derivedDataset.descriptor as unknown as OpenedDatasetDescriptor['dataset'],
              }
            : undefined,
        )
        const counted =
          table !== undefined && (tableOutput === undefined || tableOutput === 'objects')
            ? table.totalRows
            : undefined
        const connectedRegions = connectedRegionRule(graph)
        const objectsNote = counted === 0 ? undefined : foundObjectsNote(graph)
        const roughness = formatRoughnessHeadline(execution)
        const completionMessage =
          options.preview === true
            ? `Preview ready in ${runTime(execution.elapsedMilliseconds)}. It is not saved.`
            : counted === undefined
              ? roughness === undefined
                ? `Analysis completed in ${runTime(execution.elapsedMilliseconds)}.`
                : `Surface roughness · ${roughness} in ${runTime(execution.elapsedMilliseconds)}.`
              : counted === 0
                ? connectedRegions === undefined
                  ? 'No objects were found. When they touch the edge, set "Cut off by the edge" to "Count".'
                  : 'No pixel passed the threshold, so there is no region.'
                : `Found ${formatCount(counted)} ${connectedRegions === undefined ? 'object' : 'connected region'}${counted === 1 ? '' : 's'} in ${runTime(execution.elapsedMilliseconds)}.`
        // The next result can have other columns.
        setTableFilter(undefined)
        setTableSort(undefined)
        setAnalysisState((current) => ({
          busy: false,
          execution,
          dryRun,
          tableOffset: 0,
          ...parts,
          region:
            options.roi === undefined || options.roi.id === PARTICLE_WHOLE_PLANE_ID
              ? 'Whole image'
              : (options.roi.name ?? 'Region'),
          ...(from === undefined ? {} : { from, task: from.task }),
          ...(options.preview === true ? { preview: true, beneath: current } : {}),
          ...(objectsNote === undefined ? {} : { objectsNote }),
          ...(connectedRegions === undefined
            ? {}
            : {
                connectedRegions: {
                  rule: connectedRegions,
                  ...(options.note === undefined ? {} : { note: options.note }),
                },
              }),
          message: completionMessage,
        }))
        setAnalysisOverlay(
          options.overlay === undefined
            ? undefined
            : {
                resultHandleId: execution.resultHandleId,
                output: options.overlay,
                ...(options.overlayView === undefined ? {} : { view: options.overlayView }),
                ...(options.overlayTableOutput === undefined
                  ? {}
                  : { tableOutput: options.overlayTableOutput }),
              },
        )
        setBottomTab(graph.outputs.some(({ name }) => name === 'profile') ? 'profile' : 'results')
        appendLog(
          `${options.preview === true ? 'Previewed' : 'Ran'} ${graph.nodes
            .map(({ label, operation }) => operationTitle(operation.id, label))
            .join(' → ')}`,
        )
        return {
          dryRun,
          execution,
          ...(table === undefined ? {} : { table }),
          ...(tableOutput === undefined ? {} : { tableOutput }),
          message: completionMessage,
        }
      } catch (executionError) {
        if (uncommittedResult !== undefined)
          await releaseAnalysisHandle(uncommittedResult, target, targetClient)
        // A newer run has a message of its own.
        if (controller.signal.aborted) {
          if (activity.current.analysis === controller)
            endWithout('cancelled', 'Cancelled. Nothing was changed.')
        } else
          endWithout(
            'failed',
            `${executionError instanceof Error ? executionError.message : 'The analysis did not work.'} Nothing was changed.`,
          )
        if (options.throwOnError === true) throw executionError
        return undefined
      } finally {
        externalSignal?.removeEventListener('abort', abortFromExternal)
      }
    },
    [
      appendLog,
      applyProjectMutation,
      cancelPreview,
      client,
      currentSnapshot,
      loadResultParts,
      opened,
      releaseAnalysisHandle,
      analysisCalibration,
      activeResult,
      activity,
      measuredRegion,
      markPreview,
      shownWithoutPreview,
      setAnalysisDataset,
      setAnalysisOverlay,
      setAnalysisState,
      setBottomTab,
      setTableFilter,
      setTableSort,
    ],
  )

  const runToolboxOperation = useCallback(
    async (
      operation: ToolboxOperation,
      parameters: RpcJsonObject,
      mode: 'preview' | 'apply',
      signal?: ActionAbortSignal,
    ): Promise<void> => {
      if (selection === undefined) throw new Error('No dataset plane is selected.')
      try {
        const graph = toolboxOperationGraph({
          operation,
          parameters,
          selection,
          baseGraph: workspace.analysis.graph,
        })
        await executeAnalysisGraph(graph, {
          preview: mode === 'preview',
          commit: mode === 'apply',
          throwOnError: true,
          from: { task: 'operations' },
          ...(signal === undefined ? {} : { signal }),
        })
      } catch (operationError) {
        setAnalysisState((current) => ({
          ...current,
          task: 'operations',
          message: operationError instanceof Error ? operationError.message : 'This did not work.',
        }))
        throw operationError
      }
    },
    [executeAnalysisGraph, selection, workspace.analysis.graph, setAnalysisState],
  )

  const createRoi = useCallback(
    async (
      geometry: ViewportRoi['geometry'],
      name = nextRegionName(
        geometry.kind,
        currentSnapshot().analysis.roiSet.rois.map((roi) => roi.name),
      ),
      signal?: AbortSignal,
    ): Promise<ViewportRoi | undefined> => {
      if (opened === undefined || selection === undefined) return undefined
      const id = `roi-${crypto.randomUUID()}`
      let roi: ViewportRoi | undefined
      // Another file or plane can come while the Worker checks the region. It does not belong there.
      const add = viewNumber.only((checked: ViewportRoi) => {
        roi = checked
        // One region is one step to undo.
        const step = Symbol('new region')
        applyProjectMutation({ kind: 'roi.add', roi: checked }, step)
        applyProjectMutation({ kind: 'roi.select', roiId: checked.id }, step)
        // Somebody may have chosen the next tool while this region was being saved.
        setRoiTool((chosen) => (chosen === roiTool ? 'select' : chosen))
      })
      const normalized = await client.normalizeRoi(
        {
          datasetHandleId: opened.handleId,
          generation: opened.generation,
          roi: {
            schemaVersion: 1,
            id,
            name,
            axisIds: selection.displayAxes,
            fixedIndices: selection.fixedIndices,
            coordinateSpace: 'pixel',
            geometry,
            presentation: { style: { visible: true } },
          } as unknown as RpcJsonObject,
        },
        signal,
      )
      if (!normalized.valid || normalized.roi === undefined) {
        setError(String(normalized.issues[0]?.['message'] ?? 'This region is not valid.'))
        return undefined
      }
      add(normalized.roi as unknown as ViewportRoi)
      return roi
    },
    [
      applyProjectMutation,
      client,
      currentSnapshot,
      opened,
      roiTool,
      selection,
      setError,
      viewNumber,
    ],
  )

  const updateRoi = useCallback(
    async (
      roi: ViewportRoi,
      signal?: AbortSignal,
      select = false,
    ): Promise<ViewportRoi | undefined> => {
      if (opened === undefined) return undefined
      const normalized = await client.normalizeRoi(
        {
          datasetHandleId: opened.handleId,
          generation: opened.generation,
          roi: roi as unknown as RpcJsonObject,
        },
        signal,
      )
      if (normalized.valid && normalized.roi !== undefined) {
        const nextRoi = normalized.roi as unknown as ViewportRoi
        const { analysis, workflow } = currentSnapshot()
        const current = analysis.roiSet.rois.find(({ id }) => id === roi.id)
        if (current === undefined) return undefined
        // Leaving a name field without a change is not a step to undo.
        if (JSON.stringify(current) === JSON.stringify(nextRoi)) return current
        const step = Symbol('changed region')
        if (select && workflow.selectedRoiId !== roi.id)
          applyProjectMutation({ kind: 'roi.select', roiId: roi.id }, step)
        applyProjectMutation({ kind: 'roi.update', roiId: roi.id, roi: nextRoi }, step)
        return nextRoi
      }
      return undefined
    },
    [applyProjectMutation, client, currentSnapshot, opened],
  )

  const selectRoi = useCallback(
    (roiId?: string): void => {
      if (currentSnapshot().workflow.selectedRoiId === roiId) return
      applyProjectMutation({ kind: 'roi.select', ...(roiId === undefined ? {} : { roiId }) })
    },
    [applyProjectMutation, currentSnapshot],
  )

  const deleteRoi = useCallback(
    (roiId: string): void => {
      applyProjectMutation({ kind: 'roi.remove', roiId })
    },
    [applyProjectMutation],
  )

  const handleCreateRoi = useCallback(
    async (geometry: ViewportRoi['geometry']): Promise<void> => {
      measureUxNextPaint('roi.create')
      const finish = beginUxTask('roi.create')
      const fail = viewNumber.only(setError)
      try {
        // The numbers stand in this tab. It opens before the region is saved. Afterwards it could
        // take away another tab that was clicked in the meantime.
        setInspectorTab('roi')
        await createRoi(inFullImage(geometry, shownLevel))
      } catch (error) {
        fail(error instanceof Error ? error.message : 'The region could not be saved.')
      } finally {
        finish()
      }
    },
    [createRoi, setError, setInspectorTab, shownLevel, viewNumber],
  )

  /** A point on one pixel, in front in Measure. A point that is there already is used again. */
  const markPixel = useCallback(
    async (x: number, y: number): Promise<void> => {
      openInspector('roi')
      const point = { x: x + 0.5, y: y + 0.5 }
      const there = measuredRegions.find(
        ({ geometry }) =>
          geometry.kind === 'point' && geometry.point.x === point.x && geometry.point.y === point.y,
      )
      if (there === undefined) await handleCreateRoi({ kind: 'point', point })
      else applyProjectMutation({ kind: 'roi.select', roiId: there.id })
    },
    [applyProjectMutation, handleCreateRoi, measuredRegions, openInspector],
  )

  const reshapeRoi = useCallback(
    async (roiId: string, geometry: ViewportRoi['geometry']): Promise<void> => {
      const stored = currentSnapshot().analysis.roiSet.rois.find(({ id }) => id === roiId)
      const roi = stored && opened && regionInPixels(stored, opened.dataset.axes)
      if (roi === undefined) return
      // The file can close while the Worker checks the region. Then nobody misses it.
      const fail = viewNumber.only(setError)
      try {
        const next = inFullImage(geometry, shownLevel, roi.geometry)
        if ((await updateRoi({ ...roi, geometry: next }, undefined, true)) === undefined)
          fail('The region could not be changed.')
      } catch (error) {
        fail(error instanceof Error ? error.message : 'The region could not be changed.')
      }
    },
    [currentSnapshot, opened, updateRoi, setError, shownLevel, viewNumber],
  )

  useEffect(() => {
    const measured = measuredRegion.current
    if (measured === undefined) return
    const current = workspace.analysis.roiSet.rois.find(({ id }) => id === measured.id)
    if (JSON.stringify(current?.geometry) !== JSON.stringify(measured.geometry))
      discardPlaneResults()
  }, [discardPlaneResults, workspace.analysis.roiSet.rois, measuredRegion])

  const measureSelectedRoi = useCallback(
    (kind: 'histogram' | 'profile'): void => {
      if (selection === undefined) return
      const roi = planeRois.find(({ id }) => id === workspace.workflow.selectedRoiId)
      if (roi === undefined) return
      const graph =
        kind === 'histogram'
          ? histogramGraph(selection, component)
          : lineProfileGraph(selection, component)
      try {
        const canReuseAnalysis =
          analysisDataset !== undefined && workspace.analysis.graph.outputs.length === 1
        if (!canReuseAnalysis && analysisDataset !== undefined) {
          setAnalysisDataset(undefined)
          setAnalysisOverlay(undefined)
        }
        const activeGraph =
          canReuseAnalysis && analysisDataset !== undefined
            ? appendDatasetAnalysisGraph(workspace.analysis.graph, graph, analysisDataset.output)
            : graph
        void executeAnalysisGraph(activeGraph, { roi, commit: false, from: { task: 'values' } })
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'This region could not be measured.'
        setAnalysisState((current) => ({ ...current, busy: false, task: 'values', message }))
      }
    },
    [
      analysisDataset,
      component,
      executeAnalysisGraph,
      selection,
      workspace.analysis.graph,
      planeRois,
      workspace.workflow.selectedRoiId,
      setAnalysisDataset,
      setAnalysisOverlay,
      setAnalysisState,
    ],
  )

  return {
    citations,
    createRoi,
    deleteRoi,
    executeAnalysisGraph,
    handleCreateRoi,
    loadResultParts,
    loadTablePage,
    markPixel,
    measuredRegions,
    measureSelectedRoi,
    openedCitation,
    planeRois,
    reshapeRoi,
    roiTool,
    runToolboxOperation,
    selectedOnPlane,
    selectedRegion,
    selectRoi,
    setRoiTool,
    /** The form for the pixel size, in the Measure tab. */
    sizeForm: {
      isOpen: opened !== undefined && sizeFormOf === opened.handleId,
      setOpen: (isOpen: boolean) => setSizeFormOf(isOpen ? opened?.handleId : undefined),
    },
    updateRoi,
    values,
    visibleRois,
    regionNotes,
    sizeOnScreen,
  } as const
}

export type Measurements = ReturnType<typeof useMeasurements>
