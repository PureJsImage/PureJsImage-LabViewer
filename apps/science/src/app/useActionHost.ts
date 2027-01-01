import type { ActionAbortSignal, JsonValue, WorkbenchActionHost } from '@pji-workbench/actions'
import type { DisplayMapping, RpcJsonObject } from '@pji-workbench/contracts'
import {
  type CommandContext,
  displayChannelsDescription,
  omeZarrDatasetDescription,
  omeZarrDatasetList,
  omeZarrNetworkDescription,
  omeZarrStorageDescription,
  omeZarrStoreDescription,
  workbenchActionRegistry,
} from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { rpcObject } from '@pji-workbench/workbench-core'
import {
  captureBoundedScreenPreview,
  createBoundedPngPreview,
} from '@pji-workbench/workbench-react'
import { useCallback, useMemo, useRef } from 'react'
import { downloadProject } from '../features/project/project-actions.js'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import type { useWorkbenchPreferences } from '../features/settings/useWorkbenchPreferences.js'
import type { ViewportRoi } from '../ScientificViewport.js'
import {
  abortSignal,
  boundedResultSummary,
  catalogOperation,
  json,
  modelDatasetSummary,
  modelSourceLocator,
} from './action-values.js'
import { createWorkbenchActionHost } from './create-workbench-action-host.js'
import type { ProjectDialogState } from './ProjectDialog.js'
import { matchesRoiPlane, PARTICLE_WHOLE_PLANE_ID, wholePlaneRoi } from './plane-regions.js'
import type { UrlDialogState } from './UrlDialog.js'
import type { AdvancedAnalysis } from './useAdvancedAnalysis.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { Measurements } from './useMeasurements.js'
import type { Messages } from './useMessages.js'
import type { Opening } from './useOpening.js'
import type { Panels } from './usePanels.js'
import type { ParticleAnalysis } from './useParticleAnalysis.js'
import type { Project } from './useProject.js'
import type { Results } from './useResults.js'
import type { Threshold } from './useThreshold.js'
import type { View } from './useView.js'
import type { ViewChanges } from './useViewChanges.js'
import type { WorkbenchServices } from './WorkbenchProviders.js'

/** One host for every action, so that buttons, shortcuts, scripts and the agent do the same. */
export function useActionHost({
  client,
  history,
  isCovered,
  measurements,
  messages,
  opening,
  panels,
  particles,
  advanced,
  project,
  projectDialog,
  results,
  scriptStore,
  session,
  settings,
  threshold,
  urlDialog,
  view,
  viewChanges,
}: {
  readonly client: ImagingWorkerClient
  readonly history: WorkspaceHistoryControls
  /** Something lies over the image, such as a paper. */
  readonly isCovered: boolean
  readonly measurements: Measurements
  readonly messages: Messages
  readonly opening: Opening
  readonly panels: Panels
  readonly particles: ParticleAnalysis
  readonly advanced: AdvancedAnalysis
  readonly project: Project
  readonly projectDialog: ProjectDialogState
  readonly results: Results
  readonly scriptStore: WorkbenchServices['scriptStore']
  readonly session: AnalysisSession
  readonly settings: ReturnType<typeof useWorkbenchPreferences>
  readonly threshold: Threshold
  readonly urlDialog: UrlDialogState
  readonly view: View
  readonly viewChanges: ViewChanges
}) {
  const { currentSnapshot, historyState } = history
  const workspace = historyState.snapshot
  const {
    createRoi,
    deleteRoi,
    executeAnalysisGraph,
    planeRois,
    runToolboxOperation,
    selectedOnPlane,
    selectRoi,
    updateRoi,
  } = measurements
  const { setLog } = messages
  const { fileInput, openSample, requestOmeZarrDirectory, requestOmeZarrZip } = opening
  const { openInspector, setInspectorTab, setPaletteOpen } = panels
  const {
    executeParticleAnalysisForAction,
    particleQualityForAction,
    particleSettings,
    planParticleAnalysisForAction,
  } = particles
  const { runNamedAnalysisForAction } = advanced
  const { newProject, performHistory, saveProject, visibleWorkspace } = project
  const { openProjectDialog } = projectDialog
  const { deletePipelineNode, readResultPage } = results
  const { activeResult, activity, analysisCatalog, analysisState, setPreviewEnabled } = session
  const { preferences, updatePreferences } = settings
  const { applyThreshold, planConnectedComponents, runConnectedComponents } = threshold
  const { openOmeZarrUrlDialog, openUrlDialog } = urlDialog
  const {
    analysisCalibration,
    analysisOverlay,
    calibratedOpened,
    component,
    displayMapping,
    hasDataset,
    opened,
    selection,
    source,
    viewportApi,
  } = view
  const { changeMapping, changeSelection, selectDataset, sourceDiagnostics } = viewChanges

  const createModelPreview = useCallback(
    async (input: JsonValue, actionSignal: ActionAbortSignal): Promise<JsonValue> => {
      const request = rpcObject(input)
      const scope = request?.['scope']
      const width = request?.['width']
      const height = request?.['height']
      if (
        (scope !== 'viewport' && scope !== 'screen') ||
        typeof width !== 'number' ||
        typeof height !== 'number'
      )
        throw new Error('Model preview input is invalid.')
      const nativeSignal = abortSignal(actionSignal)
      const preview =
        scope === 'screen'
          ? await captureBoundedScreenPreview({ width, height }, nativeSignal)
          : await (async () => {
              const api = viewportApi.current
              if (api === null) throw new Error('The specimen viewport is not mounted.')
              return createBoundedPngPreview(await api.exportPng(), { width, height }, nativeSignal)
            })()
      const attribution =
        scope === 'screen'
          ? ['User-approved browser screen capture']
          : source === undefined
            ? ['Local scientific viewport']
            : [`Rendered from ${source.source.name}`]
      return {
        scope,
        mapping: json(displayMapping),
        overlay: analysisOverlay?.output ?? null,
        agentArtifact: {
          kind: 'image',
          mimeType: preview.mimeType,
          width: preview.width,
          height: preview.height,
          bytes: preview.bytes,
          dataUrl: preview.dataUrl,
          attribution,
          projectRevision: workspace.revision,
        },
      }
    },
    [analysisOverlay?.output, displayMapping, source, workspace.revision, viewportApi],
  )

  const commandContext = useMemo<CommandContext>(
    () => ({
      hasDataset,
      hasResult: analysisState.execution !== undefined && activeResult.current !== undefined,
      canUndo: historyState.undo.length > 0,
      canRedo: historyState.redo.length > 0,
      isCovered,
    }),
    [
      analysisState.execution,
      hasDataset,
      isCovered,
      historyState.redo.length,
      historyState.undo.length,
      activeResult,
    ],
  )
  const actionHostRef = useRef<WorkbenchActionHost<CommandContext> | undefined>(undefined)
  const mappingRef = useRef(displayMapping)
  mappingRef.current = displayMapping
  const actionHost = useMemo(
    () =>
      createWorkbenchActionHost(
        workbenchActionRegistry,
        {
          openSample: async () => {
            await openSample()
          },
          requestLocalFiles: () => fileInput.current?.click(),
          requestRemoteUrl: openUrlDialog,
          requestOmeZarrRemoteUrl: openOmeZarrUrlDialog,
          requestOmeZarrDirectory,
          requestOmeZarrZip,
          newProject,
          openProjectBrowser: openProjectDialog,
          saveProject,
          exportProject: () => downloadProject(visibleWorkspace()),
          undo: () => performHistory('undo'),
          redo: () => performHistory('redo'),
          fitViewport: () => viewportApi.current?.fit(),
          oneToOneViewport: () => viewportApi.current?.oneToOne(),
          openAgentPanel: () => openInspector('agent'),
          previewThreshold: () => setPreviewEnabled(true),
          commitThreshold: applyThreshold,
          planConnectedComponents,
          runConnectedComponents,
          toggleTheme: () =>
            updatePreferences({ theme: preferences.theme === 'dark' ? 'light' : 'dark' }),
          openPalette: () => setPaletteOpen(true),
          cancelAnalysis: (reason) => activity.current.cancelAnalysis(reason),
          currentWorkspace: () => workspace,
          openedDataset: () => opened,
          currentSelection: () => selection,
          calibratedDataset: () => calibratedOpened,
          analysisCatalog: () => analysisCatalog,
          resolveCatalogOperation: catalogOperation,
          executeAnalysisGraph,
          wholePlaneRoi,
          runToolboxOperation,
          workspaceSummary: () =>
            json({
              id: workspace.project.id,
              title: workspace.project.title,
              revision: workspace.revision,
              sourceCount: workspace.sources.length,
              datasetCount: workspace.datasets.length,
              roiCount: planeRois.length,
              pinnedResultCount: workspace.pinnedResults.length,
              active: workspace.active ?? null,
            }),
          sourceList: () =>
            json(
              workspace.sources.slice(0, 32).map((reference) => ({
                id: reference.id,
                label: reference.label,
                bound: reference.bound,
                reader: reference.reader,
                locator: modelSourceLocator(reference.locator),
              })),
            ),
          datasetList: () => json(workspace.datasets.slice(0, 128).map(modelDatasetSummary)),
          datasetDescription: (input) => {
            const request = rpcObject(input)
            const datasetId = request?.['datasetId']
            const dataset = workspace.datasets.find(
              (candidate) => candidate.id === datasetId || candidate.datasetId === datasetId,
            )
            if (dataset === undefined) throw new Error('The requested dataset is unavailable.')
            return modelDatasetSummary(dataset)
          },
          roiList: () => {
            const latestWorkspace = currentSnapshot()
            return json(
              latestWorkspace.analysis.roiSet.rois
                .filter(
                  (r) => latestWorkspace.active && matchesRoiPlane(r, latestWorkspace.active.plane),
                )
                .slice(0, 256)
                .map((roi) => ({
                  id: roi.id,
                  name: roi.name ?? null,
                  kind: roi.geometry.kind,
                  geometry: roi.geometry,
                  coordinateSpace: roi.coordinateSpace,
                  selected: latestWorkspace.workflow.selectedRoiId === roi.id,
                })),
            )
          },
          analysisCatalogSummary: (input) => {
            const request = rpcObject(input)
            const offset =
              typeof request?.['offset'] === 'number' && Number.isSafeInteger(request['offset'])
                ? request['offset']
                : 0
            const limit =
              typeof request?.['limit'] === 'number' && Number.isSafeInteger(request['limit'])
                ? request['limit']
                : 128
            const includeCapabilities = request?.['includeCapabilities'] !== false
            if (analysisCatalog === undefined)
              return json({
                available: false,
                operations: [],
                capabilities: { operationDescriptors: [] },
                documentation: [],
                presets: [],
              })
            const allOperations = Array.isArray(
              analysisCatalog.capabilities['operationDescriptors'],
            )
              ? analysisCatalog.capabilities['operationDescriptors'].flatMap((candidate) => {
                  const operation = rpcObject(candidate)
                  return typeof operation?.['id'] === 'string' &&
                    typeof operation['version'] === 'number' &&
                    typeof operation['title'] === 'string'
                    ? [
                        {
                          id: operation['id'],
                          version: operation['version'],
                          title: operation['title'],
                        },
                      ]
                    : []
                })
              : []
            const operations = allOperations.slice(offset, offset + limit)
            return json({
              available: true,
              operations,
              totalOperations: allOperations.length,
              offset,
              hasMore: offset + operations.length < allOperations.length,
              capabilities: includeCapabilities
                ? analysisCatalog.capabilities
                : { operationDescriptors: operations },
              documentation: analysisCatalog.documentation.slice(offset, offset + limit),
              presets: analysisCatalog.presets.slice(offset, offset + limit),
            })
          },
          analysisDescription: (input) => {
            const request = rpcObject(input)
            const operationId = request?.['operationId']
            const operationVersion = request?.['operationVersion'] ?? 1
            if (typeof operationId !== 'string' || typeof operationVersion !== 'number')
              throw new Error('Analysis operation identity is invalid.')
            const operation = catalogOperation(analysisCatalog, operationId, operationVersion)
            if (operation === undefined) throw new Error('Analysis operation is unavailable.')
            return json(operation)
          },
          resultSummary: () => boundedResultSummary(analysisState),
          resultPage: readResultPage,
          viewportState: () =>
            json({
              mounted: viewportApi.current !== null,
              datasetId: workspace.active?.datasetReferenceId ?? null,
              selection: selection ?? null,
              component,
              displayMapping: mappingRef.current,
              roiId: selectedOnPlane?.id ?? null,
              overlay: analysisOverlay ?? null,
              camera: { available: false, reason: 'Camera coordinates are viewport-local.' },
            }),
          particleSettings: () => {
            const latestWorkspace = currentSnapshot()
            return json({
              settings: {
                ...particleSettings,
                roiId: particleSettings.roiId ?? PARTICLE_WHOLE_PLANE_ID,
              },
              roiSelection: {
                mode: particleSettings.roiId === undefined ? 'whole-plane' : 'area-roi',
                selectedRoiId: particleSettings.roiId ?? null,
                wholePlaneInputRule:
                  'Use settings.roiId particle-whole-plane. The action normalizes this reserved ID to the whole active plane.',
                availableAreaRois: latestWorkspace.analysis.roiSet.rois
                  .filter(
                    (r) =>
                      latestWorkspace.active && matchesRoiPlane(r, latestWorkspace.active.plane),
                  )
                  .filter(
                    ({ geometry }) =>
                      geometry.kind !== 'point' &&
                      geometry.kind !== 'line-segment' &&
                      geometry.kind !== 'polyline',
                  )
                  .slice(0, 128)
                  .map(({ id, name, geometry }) => ({
                    id,
                    name: name ?? null,
                    kind: geometry.kind,
                    geometry,
                  })),
              },
              guidance: {
                threshold:
                  'Try automatic methods first; manual bounds are dataset-value units, not display colors.',
                missedParticles:
                  'Inspect the labels preview, then consider polarity, threshold method, morphology, minimum object pixels, edge policy, and watershed.',
                touchingParticles:
                  'Watershed and minimum peak distance control separation of touching foreground objects.',
                reproducibility:
                  'Dry-run each candidate and use result summaries or table pages before judging only from the preview.',
              },
            })
          },
          planParticleAnalysis: planParticleAnalysisForAction,
          executeParticleAnalysis: executeParticleAnalysisForAction,
          particleQuality: particleQualityForAction,
          runNamedAnalysis: runNamedAnalysisForAction,
          createModelPreview,
          omeZarrStoreDescription: () => omeZarrStoreDescription(source, workspace),
          omeZarrDatasetList: () => omeZarrDatasetList(workspace),
          omeZarrDatasetDescription: (input) => {
            const request = rpcObject(input)
            const datasetId = request?.['datasetId']
            return omeZarrDatasetDescription(
              workspace,
              typeof datasetId === 'string' ? datasetId : undefined,
            )
          },
          omeZarrStorageDescription: () => omeZarrStorageDescription(workspace),
          omeZarrNetworkDescription: () => omeZarrNetworkDescription(sourceDiagnostics),
          displayChannels: () => displayChannelsDescription(mappingRef.current),
          setDisplayChannels: (input) => {
            const request = rpcObject(input)
            const colorModel = request?.['colorModel']
            const channels = request?.['channels']
            const next: DisplayMapping = {
              ...mappingRef.current,
              ...(colorModel === 'color' || colorModel === 'greyscale' ? { colorModel } : {}),
              ...(Array.isArray(channels)
                ? {
                    omeZarrChannels: channels as NonNullable<DisplayMapping['omeZarrChannels']>,
                  }
                : {}),
            }
            changeMapping(next)
            return displayChannelsDescription(next)
          },
          selectDataset: (input) => {
            const request = rpcObject(input)
            const datasetId = request?.['datasetId']
            if (typeof datasetId !== 'string') throw new Error('datasetId is required.')
            void selectDataset(datasetId)
            return json({ datasetId })
          },
          selectPlane: (input) => {
            if (selection === undefined) throw new Error('No dataset is open.')
            const request = rpcObject(input)
            const displayAxes = request?.['displayAxes']
            const fixedIndices = request?.['fixedIndices']
            const resolutionLevel = request?.['resolutionLevel']
            const next = {
              ...selection,
              ...(Array.isArray(displayAxes) && displayAxes.length === 2
                ? { displayAxes: [String(displayAxes[0]), String(displayAxes[1])] as const }
                : {}),
              ...(Array.isArray(fixedIndices)
                ? { fixedIndices: fixedIndices as typeof selection.fixedIndices }
                : {}),
              ...(typeof resolutionLevel === 'number' ? { resolutionLevel } : {}),
            }
            changeSelection(next)
            return json(next)
          },
          normalizeAnalysis: async (input, actionSignal) => {
            const request = rpcObject(input)
            const operationId = request?.['operationId']
            const operationVersion = request?.['operationVersion']
            const parameters = request?.['parameters']
            if (
              opened === undefined ||
              typeof operationId !== 'string' ||
              typeof operationVersion !== 'number' ||
              parameters === undefined
            )
              throw new Error('Analysis normalization input is invalid.')
            return json(
              await client.normalizeAnalysisParameters(
                {
                  datasetHandleId: opened.handleId,
                  generation: opened.generation,
                  operation: { id: operationId, version: operationVersion },
                  parameters,
                },
                abortSignal(actionSignal),
              ),
            )
          },
          dryRunAnalysis: async (input, actionSignal) => {
            const request = rpcObject(input)
            const graph = rpcObject(request?.['graph'])
            const roiId = request?.['roiId']
            if (
              opened === undefined ||
              graph === undefined ||
              (roiId !== undefined && typeof roiId !== 'string')
            )
              throw new Error('Analysis dry-run input is invalid.')
            const roi =
              typeof roiId === 'string' ? planeRois.find(({ id }) => id === roiId) : undefined
            if (typeof roiId === 'string' && roi === undefined)
              throw new Error('The requested analysis ROI is unavailable.')
            return json(
              await client.dryRunAnalysis(
                {
                  datasetHandleId: opened.handleId,
                  generation: opened.generation,
                  graph,
                  ...(roi === undefined ? {} : { roi: roi as unknown as RpcJsonObject }),
                  ...(analysisCalibration === undefined
                    ? {}
                    : { calibration: analysisCalibration }),
                },
                abortSignal(actionSignal),
              ),
            )
          },
          selectRoi: (input) => {
            const roiId = rpcObject(input)?.['roiId']
            if (typeof roiId !== 'string' || !planeRois.some(({ id }) => id === roiId))
              throw new Error('The requested ROI is unavailable.')
            selectRoi(roiId)
            return { selected: true, roiId }
          },
          removeRoi: (input) => {
            const roiId = rpcObject(input)?.['roiId']
            if (typeof roiId !== 'string' || !planeRois.some(({ id }) => id === roiId))
              throw new Error('The requested ROI is unavailable.')
            deleteRoi(roiId)
            return { removed: true, roiId }
          },
          removePipelineNode: (input) => {
            const nodeId = rpcObject(input)?.['nodeId']
            const graph = workspace.analysis.graph
            if (typeof nodeId !== 'string' || !graph.nodes.some(({ id }) => id === nodeId))
              throw new Error('The requested analysis node is unavailable.')
            if (
              graph.nodes.some((node) =>
                node.inputs.some(
                  (candidate) =>
                    candidate.source.kind === 'node' && candidate.source.nodeId === nodeId,
                ),
              )
            )
              throw new Error('Delete downstream analysis steps before deleting this step.')
            deletePipelineNode(nodeId)
            return { removed: true, nodeId }
          },
          selectPanel: (input) => {
            const panel = rpcObject(input)?.['panel']
            if (
              panel !== 'info' &&
              panel !== 'display' &&
              panel !== 'roi' &&
              panel !== 'analysis' &&
              panel !== 'agent'
            )
              throw new Error('The requested inspector panel is unavailable.')
            setInspectorTab(panel)
            return { selected: true, panel }
          },
          createRoi: async (input, actionSignal) => {
            actionSignal.throwIfAborted()
            const request = rpcObject(input)
            const kind = request?.['kind']
            const label = request?.['label']
            const x = request?.['x']
            const y = request?.['y']
            const width = request?.['width']
            const height = request?.['height']
            if (
              (kind !== 'rectangle' && kind !== 'ellipse') ||
              typeof label !== 'string' ||
              typeof x !== 'number' ||
              typeof y !== 'number' ||
              typeof width !== 'number' ||
              typeof height !== 'number'
            )
              throw new Error('ROI creation input is invalid.')
            const geometry: ViewportRoi['geometry'] =
              kind === 'rectangle'
                ? { kind, x, y, width, height }
                : {
                    kind,
                    center: { x: x + width / 2, y: y + height / 2 },
                    radiusX: width / 2,
                    radiusY: height / 2,
                  }
            const roi = await createRoi(geometry, label, abortSignal(actionSignal))
            if (roi === undefined) throw new Error('ROI creation failed validation.')
            return json({
              created: true,
              roi: {
                id: roi.id,
                name: roi.name ?? null,
                kind: roi.geometry.kind,
                geometry: roi.geometry,
                coordinateSpace: roi.coordinateSpace,
              },
              particleAnalysis: {
                settingsPatch: { roiId: roi.id },
                nextStep:
                  'Pass this exact roiId to analysis.particle.plan and then analysis.particle.execute. ROI creation alone does not rerun particle analysis.',
              },
            })
          },
          updateRoi: async (input, actionSignal) => {
            actionSignal.throwIfAborted()
            const request = rpcObject(input)
            const roiId = request?.['roiId']
            const name = rpcObject(request?.['patch'])?.['name']
            const roi = planeRois.find(({ id }) => id === roiId)
            if (roi === undefined || typeof name !== 'string')
              throw new Error('ROI update input is invalid.')
            if ((await updateRoi({ ...roi, name }, abortSignal(actionSignal))) === undefined)
              throw new Error('ROI update failed validation.')
            return { updated: true, roiId: roi.id, name }
          },
        },
        {
          store: scriptStore,
          registry: workbenchActionRegistry,
          currentHost: () => actionHostRef.current,
          appendScriptLog: (message) => setLog((current) => [...current, `Script · ${message}`]),
        },
      ),
    [
      newProject,
      analysisCalibration,
      client,
      openInspector,
      openSample,
      applyThreshold,
      analysisCatalog,
      calibratedOpened,
      analysisOverlay,
      analysisState,
      executeAnalysisGraph,
      executeParticleAnalysisForAction,
      particleQualityForAction,
      planParticleAnalysisForAction,
      runNamedAnalysisForAction,
      createModelPreview,
      changeMapping,
      changeSelection,
      opened,
      openOmeZarrUrlDialog,
      openProjectDialog,
      openUrlDialog,
      requestOmeZarrDirectory,
      requestOmeZarrZip,
      selectDataset,
      source,
      sourceDiagnostics,
      particleSettings.overlayView,
      particleSettings,
      planConnectedComponents,
      performHistory,
      preferences.theme,
      runToolboxOperation,
      readResultPage,
      deletePipelineNode,
      deleteRoi,
      createRoi,
      selectRoi,
      updateRoi,
      runConnectedComponents,
      saveProject,
      selection,
      component,
      scriptStore,
      updatePreferences,
      visibleWorkspace,
      workspace,
      planeRois,
      selectedOnPlane,
      currentSnapshot,
      activity,
      fileInput,
      setInspectorTab,
      setLog,
      setPaletteOpen,
      setPreviewEnabled,
      viewportApi,
    ],
  )
  actionHostRef.current = actionHost

  return { actionHost, commandContext } as const
}
