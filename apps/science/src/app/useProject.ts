import type {
  AnalysisResultHandleId,
  OpenedDatasetDescriptor,
  RpcJsonObject,
} from '@pji-workbench/contracts'
import { connectedRegionRule, DEFAULT_SCIENCE_PROJECT_TITLE } from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { duplicateProjectSnapshot } from '@pji-workbench/workbench-core'
import {
  importWorkspaceProject,
  type ProjectId,
  type ProjectSummary,
  type SemanticSourceId,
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
import type { ProjectDialogState } from './ProjectDialog.js'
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
    JSON.stringify([active, analysis.graph, calibrations, datasets, layers, sources])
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
  readonly view: View
}) {
  const { setBatchRows } = advanced
  const { currentSnapshot, historyState, replaceWorkspace, stepHistory } = history
  const workspace = historyState.snapshot
  const { appendLog, setError, setReaderNotice } = messages
  const { setStatus } = opening
  const { bottomTab, inspectorTab, chooseBottomTab, setInspectorTab } = panels
  const {
    activeResult,
    activity,
    measuredRegion,
    previewResult,
    setAdvancedMessage,
    setAdvancedPlan,
    setAnalysisState,
    setConnectedPlanReady,
    setTableFilter,
    setTableSort,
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

  const replayWorkspace = useCallback(
    async (snapshot: WorkspaceSnapshot, previous: WorkspaceSnapshot | undefined): Promise<void> => {
      viewNumber.raise()
      setStatus('opening')
      setError(undefined)
      setReaderNotice(undefined)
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
      setConnectedPlanReady(false)
      try {
        const result = await reconciler.reconcile(previous, snapshot)
        if (result.status === 'needs-rebind') {
          setSource(undefined)
          setOpened(undefined)
          setSelection(undefined)
          setRebindSourceId(result.source?.id)
          setError(
            `${result.source?.label ?? 'The local source'} must be rebound. Select the original file; its identity will be checked before replay.`,
          )
        } else if (result.status === 'identity-mismatch') {
          setSource(undefined)
          setOpened(undefined)
          setSelection(undefined)
          setError(
            `${result.identity?.kind === 'mismatch' ? result.identity.message : 'Source identity mismatch'} Nothing was replayed.`,
          )
        } else if (result.status === 'ready') {
          const materialized = runtime.current
          if (materialized === undefined)
            throw new Error('The imaging runtime was not materialized.')
          setSource(materialized.source)
          setOpened(materialized.dataset)
          setSelection(snapshot.active?.plane)
          setComponent(snapshot.active?.component ?? 0)
          const layer = snapshot.layers.find(
            ({ datasetReferenceId }) => datasetReferenceId === snapshot.active?.datasetReferenceId,
          )
          setMapping(layer?.mapping ?? { mode: 'linear', range: 'auto' })
          activity.current.syncGeneration(materialized.source.generation)
          appendLog(
            `Replayed ${materialized.source.source.name} from project revision ${snapshot.revision}`,
          )
          setReaderNotice(
            result.identity?.kind === 'reader-updated' ? result.identity.message : undefined,
          )
          if (snapshot.analysis.graph.nodes.length > 0) {
            const calibration = snapshot.calibrations.find(
              ({ datasetReferenceId: id }) => id === snapshot.active?.datasetReferenceId,
            )
            const request = {
              datasetHandleId: materialized.dataset.handleId,
              generation: materialized.dataset.generation,
              graph: snapshot.analysis.graph as unknown as RpcJsonObject,
              ...(calibration === undefined
                ? {}
                : {
                    calibration: {
                      axisIds: calibration.axisIds,
                      unitsPerPixel: calibration.unitsPerPixel,
                      unit: calibration.unit,
                    },
                  }),
            }
            const dryRun = await client.dryRunAnalysis(request)
            if (!dryRun.valid)
              throw new Error('The saved analysis graph no longer produces a valid replay plan.')
            const execution = await client.executeAnalysis(request)
            activeResult.current = execution.resultHandleId
            const derived = execution.outputs.find(({ kind }) => kind === 'dataset')
            setAnalysisDataset(
              derived?.kind === 'dataset'
                ? {
                    resultHandleId: execution.resultHandleId,
                    output: derived.name,
                    label: analysisOutputLabel(derived.name, snapshot.analysis.graph),
                    descriptor: derived.descriptor as unknown as OpenedDatasetDescriptor['dataset'],
                  }
                : undefined,
            )
            const rule = connectedRegionRule(snapshot.analysis.graph)
            setAnalysisState({
              busy: false,
              dryRun,
              ...(rule === undefined ? {} : { connectedRegions: { rule } }),
              execution,
              tableOffset: 0,
              message: `Replayed saved numerical analysis in ${execution.elapsedMilliseconds.toFixed(1)} ms.`,
            })
            appendLog(`Replayed ${snapshot.analysis.graph.nodes.length} saved analysis steps.`)
          }
        } else {
          setSource(undefined)
          setOpened(undefined)
          setSelection(undefined)
        }
      } catch (replayError) {
        setError(
          `${replayError instanceof Error ? replayError.message : 'Project replay failed'} Project history remains unchanged.`,
        )
      } finally {
        setStatus('ready')
      }
    },
    [
      appendLog,
      client,
      reconciler,
      runtime,
      activeResult,
      activity,
      measuredRegion,
      openedRef,
      previewResult,
      setAnalysisDataset,
      setAnalysisOverlay,
      setAnalysisState,
      setComponent,
      setConnectedPlanReady,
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
    setAnalysisDataset(undefined)
    setAnalysisOverlay(undefined)
    setAnalysisState({ busy: false, tableOffset: 0 })
    setBatchRows([])
    setAdvancedPlan(undefined)
    setAdvancedMessage(undefined)
    void reconciler.reconcile(previous, snapshot).catch((releaseError: unknown) => {
      setError(
        `${releaseError instanceof Error ? releaseError.message : 'Runtime cleanup failed.'} The new project remains active.`,
      )
    })
  }, [
    currentSnapshot,
    reconciler,
    replaceWorkspace,
    setAdvancedMessage,
    setAdvancedPlan,
    setAnalysisDataset,
    setAnalysisOverlay,
    setAnalysisState,
    setBatchRows,
    setComponent,
    setError,
    setMapping,
    setOpened,
    setSelection,
    setSource,
    viewNumber,
    setReaderNotice,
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
          if (!cancelled && snapshot !== undefined) return loadProject(snapshot)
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
  }, [loadProject, projectStore, refreshRecentProjects, setError])

  return {
    importProjectFile,
    loadProject,
    newProject,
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
