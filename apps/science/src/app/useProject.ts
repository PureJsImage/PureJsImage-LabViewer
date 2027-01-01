import type {
  AnalysisDryRunResponse,
  AnalysisExecutionResponse,
  AnalysisResultHandleId,
  OpenedDatasetDescriptor,
  RpcJsonObject,
} from '@pji-workbench/contracts'
import {
  connectedRegionRule,
  DEFAULT_SCIENCE_PROJECT_TITLE,
  foundObjectsNote,
  settingsOfGraph,
} from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { duplicateProjectSnapshot } from '@pji-workbench/workbench-core'
import {
  importWorkspaceProject,
  type ProjectId,
  type ProjectSummary,
  type SemanticSourceId,
  type SourceIdentityDecision,
  serializeWorkspaceProject,
  type WorkspaceSnapshot,
} from '@pji-workbench/workspace'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  createProject,
  LAST_PROJECT_KEY,
  snapshotWithVisibleWorkflow,
} from '../features/project/project-actions.js'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import type { ViewportRoi } from '../ScientificViewport.js'
import type { ProjectDialogState } from './ProjectDialog.js'
import { PARTICLE_WHOLE_PLANE_ID } from './plane-regions.js'
import { openedAgainNote, projectWithValues } from './saved-counts.js'
import {
  overlayOfSteps,
  planProblem,
  type SavedSteps,
  savedRegion,
  stepsNotRun,
} from './saved-steps.js'
import type { AdvancedAnalysis } from './useAdvancedAnalysis.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import { analysisOutputLabel } from './useMeasurements.js'
import type { Messages } from './useMessages.js'
import type { Opening } from './useOpening.js'
import type { Panels } from './usePanels.js'
import type { View } from './useView.js'
import type { WorkbenchServices } from './WorkbenchProviders.js'

/** True when two states differ only in regions, names or notes, so nothing has to be read again. */
function sameView(a: WorkspaceSnapshot, b: WorkspaceSnapshot): boolean {
  const view = ({
    active,
    analysis,
    calibrations,
    datasets,
    layers,
    sources,
  }: WorkspaceSnapshot): string =>
    JSON.stringify([
      active,
      analysis.graph,
      analysis.bindings,
      calibrations,
      datasets,
      layers,
      sources,
    ])
  return view(a) === view(b)
}

/** Saving, loading, importing and undoing a project. A replay opens its source again. */
export function useProject({
  advanced,
  client,
  history,
  messages,
  opening,
  panels,
  projectStore,
  reconciler,
  runtime,
  session,
  setProjectDialog,
  uncover,
  view,
}: {
  readonly advanced: AdvancedAnalysis
  readonly client: ImagingWorkerClient
  readonly history: WorkspaceHistoryControls
  readonly messages: Messages
  readonly opening: Opening
  readonly panels: Panels
  readonly projectStore: WorkbenchServices['projectStore']
  readonly reconciler: WorkbenchServices['reconciler']
  readonly runtime: WorkbenchServices['runtime']
  readonly session: AnalysisSession
  readonly setProjectDialog: ProjectDialogState['setProjectDialog']
  readonly uncover: () => void
  readonly view: View
}) {
  const { setBatchRows } = advanced
  const { currentSnapshot, historyState, replaceWorkspace, stepHistory } = history
  const workspace = historyState.snapshot
  const { appendLog, setError, setReaderNotice } = messages
  const { lastOpen, setStatus } = opening
  const { bottomTab, inspectorTab, chooseBottomTab, setInspectorTab } = panels
  const {
    activeResult,
    activity,
    discardPlaneResults,
    measuredRegion,
    previewResult,
    setAnalysisState,
    setConnectivity,
    setTableFilter,
    setTableSort,
    setThreshold,
    setThresholdMode,
  } = session
  const {
    openedRef,
    setAnalysisDataset,
    setAnalysisOverlay,
    setComponent,
    setMapping,
    setOpened,
    setSelection,
    setSource,
    viewNumber,
  } = view
  const [savedProjectJson, setSavedProjectJson] = useState<string>()
  const [recentProjects, setRecentProjects] = useState<readonly ProjectSummary[]>([])
  const [rebindSourceId, setRebindSourceId] = useState<SemanticSourceId>()
  const projectImportInput = useRef<HTMLInputElement>(null)

  const refreshRecentProjects = useCallback(async (): Promise<void> => {
    setRecentProjects(await projectStore.list())
  }, [projectStore])

  /** Runs the steps of a project that was read again, as long as its view stays. */
  const replaySteps = useCallback(
    async (snapshot: WorkspaceSnapshot, dataset: OpenedDatasetDescriptor): Promise<SavedSteps> => {
      const { graph } = snapshot.analysis
      const calibration = snapshot.calibrations.find(
        ({ datasetReferenceId: id }) => id === snapshot.active?.datasetReferenceId,
      )
      const controller = new AbortController()
      activity.current.analysis = controller
      const from = settingsOfGraph(graph)
      const start = viewNumber.only((): void => {
        setAnalysisState({ busy: true, tableOffset: 0, message: 'Running the saved steps…' })
        if (from?.task !== 'regions') return
        // The controls show what ran, so a person can change it and run it again.
        setThreshold(from.settings.threshold)
        setThresholdMode(from.settings.mode)
        setConnectivity(from.settings.connectivity)
      })
      const stop = viewNumber.only((): void => setAnalysisState({ busy: false, tableOffset: 0 }))
      const show = viewNumber.only(
        (
          dryRun: AnalysisDryRunResponse,
          execution: AnalysisExecutionResponse,
          roi: ViewportRoi | undefined,
        ) => {
          const { resultHandleId } = execution
          activeResult.current = resultHandleId
          const overlay = overlayOfSteps(graph)
          const derived =
            overlay === undefined
              ? execution.outputs.find(({ kind }) => kind === 'dataset')
              : undefined
          setAnalysisOverlay(overlay === undefined ? undefined : { resultHandleId, ...overlay })
          setAnalysisDataset(
            derived?.kind === 'dataset'
              ? {
                  resultHandleId,
                  output: derived.name,
                  label: analysisOutputLabel(derived.name, graph),
                  descriptor: derived.descriptor as unknown as OpenedDatasetDescriptor['dataset'],
                }
              : undefined,
          )
          const rule = connectedRegionRule(graph)
          const objectsNote = foundObjectsNote(graph)
          setAnalysisState({
            busy: false,
            dryRun,
            ...(rule === undefined ? {} : { connectedRegions: { rule } }),
            ...(objectsNote === undefined ? {} : { objectsNote }),
            ...(roi === undefined
              ? {}
              : {
                  region:
                    roi.id === PARTICLE_WHOLE_PLANE_ID ? 'Whole image' : (roi.name ?? 'Region'),
                }),
            execution,
            tableOffset: 0,
            message: `Replayed saved numerical analysis in ${execution.elapsedMilliseconds.toFixed(1)} ms.`,
          })
          appendLog(`Replayed ${graph.nodes.length} saved analysis steps.`)
        },
      )
      start()
      try {
        const roi = savedRegion(snapshot, dataset)
        const request = {
          datasetHandleId: dataset.handleId,
          generation: dataset.generation,
          graph: graph as unknown as RpcJsonObject,
          ...(calibration === undefined
            ? {}
            : {
                calibration: {
                  axisIds: calibration.axisIds,
                  unitsPerPixel: calibration.unitsPerPixel,
                  unit: calibration.unit,
                },
              }),
          ...(roi === undefined ? {} : { roi: roi as unknown as RpcJsonObject }),
        }
        const dryRun = await client.dryRunAnalysis(request, controller.signal)
        if (!dryRun.valid) throw new Error(planProblem(dryRun))
        show(dryRun, await client.executeAnalysis(request, controller.signal), roi)
        return { ran: true }
      } catch (error) {
        stop()
        return stepsNotRun(
          graph,
          controller.signal.aborted
            ? 'You stopped them.'
            : error instanceof Error
              ? error.message
              : 'The analysis did not work.',
        )
      }
    },
    [
      activeResult,
      activity,
      appendLog,
      client,
      setAnalysisDataset,
      setAnalysisOverlay,
      setAnalysisState,
      setConnectivity,
      setThreshold,
      setThresholdMode,
      viewNumber,
    ],
  )

  /** The saved steps run on the file, and a note says what is not as it was saved. */
  const openAgain = useCallback(
    async (
      snapshot: WorkspaceSnapshot,
      dataset: OpenedDatasetDescriptor,
      identity: SourceIdentityDecision | undefined,
      inValues: ReturnType<typeof projectWithValues>,
    ): Promise<void> => {
      const tell = viewNumber.only((steps?: SavedSteps): void =>
        setReaderNotice(openedAgainNote(identity, inValues, snapshot, steps)),
      )
      tell()
      if (snapshot.analysis.graph.nodes.length > 0) tell(await replaySteps(snapshot, dataset))
    },
    [replaySteps, setReaderNotice, viewNumber],
  )

  const replayWorkspace = useCallback(
    async (snapshot: WorkspaceSnapshot, previous: WorkspaceSnapshot | undefined): Promise<void> => {
      viewNumber.raise()
      // Opening a file, Esc and another project stop this.
      const turn = ++lastOpen.current
      const { signal } = activity.current.startOpen()
      const showNothing = viewNumber.only((): void => {
        setSource(undefined)
        setOpened(undefined)
        setSelection(undefined)
      })
      const fail = viewNumber.only((error: unknown): void =>
        setError(
          `${error instanceof Error ? error.message : 'Project replay failed'} Project history remains unchanged.`,
        ),
      )
      setStatus('opening')
      setError(undefined)
      setReaderNotice(undefined)
      setRebindSourceId(undefined)
      activity.current.analysis?.abort(new DOMException('Workspace replayed', 'AbortError'))
      activity.current.analysis = undefined
      measuredRegion.current = undefined
      const handles = [...new Set([previewResult.current, activeResult.current])].filter(
        (handle): handle is AnalysisResultHandleId => handle !== undefined,
      )
      previewResult.current = undefined
      activeResult.current = undefined
      const openedAtReplay = openedRef.current
      if (openedAtReplay !== undefined) {
        await Promise.all(
          handles.map((resultHandleId) =>
            client
              .releaseAnalysis({
                datasetHandleId: openedAtReplay.handleId,
                generation: openedAtReplay.generation,
                resultHandleId,
              })
              .catch(() => undefined),
          ),
        )
      }
      setAnalysisOverlay(undefined)
      setAnalysisDataset(undefined)
      setAnalysisState({ busy: false, tableOffset: 0 })
      setTableFilter(undefined)
      setTableSort(undefined)
      try {
        const result = await reconciler.reconcile(previous, snapshot, signal)
        signal.throwIfAborted()
        if (result.status === 'needs-rebind') {
          showNothing()
          // The image area asks for the file.
          setRebindSourceId(result.source?.id)
        } else if (result.status === 'identity-mismatch') {
          showNothing()
          fail(
            new Error(
              `${result.identity?.kind === 'mismatch' ? result.identity.message : 'Source identity mismatch'} Nothing was replayed.`,
            ),
          )
        } else if (result.status === 'ready') {
          const materialized = runtime.current
          if (materialized === undefined)
            throw new Error('The imaging runtime was not materialized.')
          setSource(materialized.source)
          setOpened(materialized.dataset)
          const inValues = projectWithValues(snapshot, materialized.dataset.dataset)
          const shown = inValues?.snapshot ?? snapshot
          if (inValues !== undefined) replaceWorkspace(shown)
          setSelection(shown.active?.plane)
          setComponent(shown.active?.component ?? 0)
          const layer = shown.layers.find(
            ({ datasetReferenceId }) => datasetReferenceId === shown.active?.datasetReferenceId,
          )
          setMapping(layer?.mapping ?? { mode: 'linear', range: 'auto' })
          activity.current.syncGeneration(materialized.source.generation)
          appendLog(
            `Replayed ${materialized.source.source.name} from project revision ${snapshot.revision}`,
          )
          await openAgain(shown, materialized.dataset, result.identity, inValues)
        } else showNothing()
      } catch (replayError) {
        if (signal.aborted) showNothing()
        else fail(replayError)
      } finally {
        if (turn === lastOpen.current) setStatus('ready')
      }
    },
    [
      appendLog,
      client,
      reconciler,
      replaceWorkspace,
      openAgain,
      runtime,
      activeResult,
      activity,
      lastOpen,
      measuredRegion,
      openedRef,
      previewResult,
      setAnalysisDataset,
      setAnalysisOverlay,
      setAnalysisState,
      setComponent,
      setError,
      setMapping,
      setOpened,
      setSelection,
      setSource,
      setStatus,
      setTableFilter,
      setTableSort,
      viewNumber,
      setReaderNotice,
    ],
  )

  const loadProject = useCallback(
    async (snapshot: WorkspaceSnapshot): Promise<void> => {
      const previous = currentSnapshot()
      uncover()
      replaceWorkspace(snapshot)
      setSavedProjectJson(serializeWorkspaceProject(snapshot))
      window.localStorage.setItem(LAST_PROJECT_KEY, snapshot.project.id)
      setInspectorTab(snapshot.workflow.inspector)
      chooseBottomTab(snapshot.workflow.bottom)
      setProjectDialog(false)
      await replayWorkspace(snapshot, previous)
    },
    [
      currentSnapshot,
      replaceWorkspace,
      replayWorkspace,
      chooseBottomTab,
      setInspectorTab,
      setProjectDialog,
      uncover,
    ],
  )

  const visibleWorkspace = useCallback(
    (): WorkspaceSnapshot =>
      snapshotWithVisibleWorkflow(currentSnapshot(), {
        inspector: inspectorTab,
        bottom: bottomTab,
      }),
    [bottomTab, currentSnapshot, inspectorTab],
  )
  const projectJson = useMemo(
    () =>
      serializeWorkspaceProject(
        snapshotWithVisibleWorkflow(workspace, {
          inspector: inspectorTab,
          bottom: bottomTab,
        }),
      ),
    [bottomTab, inspectorTab, workspace],
  )

  const saveProject = useCallback(async (): Promise<void> => {
    try {
      const saved = visibleWorkspace()
      await projectStore.save(saved)
      setSavedProjectJson(serializeWorkspaceProject(saved))
      window.localStorage.setItem(LAST_PROJECT_KEY, saved.project.id)
      await refreshRecentProjects()
      appendLog(`Saved ${saved.project.title}`)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save the project.')
    }
  }, [appendLog, projectStore, refreshRecentProjects, visibleWorkspace, setError])

  const saveProjectAs = useCallback(async (): Promise<void> => {
    try {
      const current = visibleWorkspace()
      const copy = importWorkspaceProject(JSON.stringify(duplicateProjectSnapshot(current)))
      replaceWorkspace(copy)
      setSavedProjectJson(undefined)
      await projectStore.save(copy)
      setSavedProjectJson(serializeWorkspaceProject(copy))
      window.localStorage.setItem(LAST_PROJECT_KEY, copy.project.id)
      await refreshRecentProjects()
      appendLog(`Saved a new copy as ${copy.project.title}`)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save a project copy.')
    }
  }, [appendLog, projectStore, refreshRecentProjects, replaceWorkspace, visibleWorkspace, setError])

  const newProject = useCallback((): void => {
    // A file that still opens and an analysis that still runs belong to the project before.
    activity.current.cancelOpen()
    uncover()
    discardPlaneResults()
    const previous = currentSnapshot()
    const snapshot = createProject(DEFAULT_SCIENCE_PROJECT_TITLE)
    replaceWorkspace(snapshot)
    viewNumber.raise()
    setSavedProjectJson(undefined)
    window.localStorage.removeItem(LAST_PROJECT_KEY)
    setSource(undefined)
    setOpened(undefined)
    setSelection(undefined)
    setMapping({ mode: 'linear', range: 'auto' })
    setComponent(0)
    setError(undefined)
    setReaderNotice(undefined)
    setRebindSourceId(undefined)
    setBatchRows([])
    void reconciler.reconcile(previous, snapshot).catch((releaseError: unknown) => {
      setError(
        `${releaseError instanceof Error ? releaseError.message : 'Runtime cleanup failed.'} The new project remains active.`,
      )
    })
  }, [
    activity,
    currentSnapshot,
    reconciler,
    replaceWorkspace,
    setBatchRows,
    setComponent,
    setError,
    setMapping,
    setOpened,
    setSelection,
    setSource,
    viewNumber,
    setReaderNotice,
    discardPlaneResults,
    uncover,
  ])

  const performHistory = useCallback(
    (direction: 'undo' | 'redo'): void => {
      const previous = currentSnapshot()
      const next = stepHistory(direction)
      if (next.snapshot === previous || sameView(next.snapshot, previous)) return
      void replayWorkspace(next.snapshot, previous)
    },
    [currentSnapshot, replayWorkspace, stepHistory],
  )

  const importProjectFile = useCallback(
    async (file: File | undefined): Promise<void> => {
      if (file === undefined) return
      try {
        const snapshot = importWorkspaceProject(await file.text())
        await projectStore.save(snapshot)
        await refreshRecentProjects()
        await loadProject(snapshot)
      } catch (importError) {
        setError(
          `${importError instanceof Error ? importError.message : 'Project import failed'} No project was changed or stored.`,
        )
      }
    },
    [loadProject, projectStore, refreshRecentProjects, setError],
  )

  useEffect(() => {
    let cancelled = false
    void refreshRecentProjects()
    const lastProjectId = window.localStorage.getItem(LAST_PROJECT_KEY)
    if (lastProjectId !== null) {
      void projectStore
        .load(lastProjectId as ProjectId)
        .then((snapshot) => {
          // A file that somebody opened in the meantime is newer than the last project.
          if (!cancelled && snapshot !== undefined && lastOpen.current === 0)
            return loadProject(snapshot)
          return undefined
        })
        .catch((loadError: unknown) => {
          if (!cancelled) {
            setError(
              `${loadError instanceof Error ? loadError.message : 'Unable to restore the last project.'} The workbench opened a new project instead.`,
            )
          }
        })
    }
    return () => {
      cancelled = true
    }
  }, [lastOpen, loadProject, projectStore, refreshRecentProjects, setError])

  return {
    importProjectFile,
    loadProject,
    newProject,
    openAgain,
    performHistory,
    projectImportInput,
    projectJson,
    rebindSourceId,
    recentProjects,
    replayWorkspace,
    savedProjectJson,
    saveProject,
    saveProjectAs,
    setRebindSourceId,
    visibleWorkspace,
  } as const
}

export type Project = ReturnType<typeof useProject>
