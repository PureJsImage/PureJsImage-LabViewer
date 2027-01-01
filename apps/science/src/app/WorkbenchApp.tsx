import {
  type CommandContext,
  type CommandId,
  DEFAULT_SCIENCE_PROJECT_TITLE,
  scienceDomainProfile,
  scienceUiContributions,
} from '@pji-workbench/domain-science'
import { prepareInventoryFiles } from '@pji-workbench/imaging'
import { CommandPalette, Splitter, ThemeRoot } from '@pji-workbench/ui'
import {
  type DomainUiContributions,
  exampleScenariosForProfile,
  fileAcceptForProfile,
  type HeadlessDomainProfile,
  localSourceLocator,
  readersForProfile,
} from '@pji-workbench/workbench-core'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef } from 'react'
import type { PublicEnvironment } from '../environment.js'
import { useCitation } from '../features/citation/useCitation.js'
import { ExampleTask } from '../features/examples/ExampleTask.js'
import { useExamples } from '../features/examples/useExamples.js'
import { exportName } from '../features/export.js'
import { type ResizeConfig, startPanelResize } from '../features/layout/panel-resize.js'
import { createProject } from '../features/project/project-actions.js'
import { useWorkspaceHistory } from '../features/project/useWorkspaceHistory.js'
import { useScriptStudio } from '../features/scripts/useScriptStudio.js'
import { useWorkbenchPreferences } from '../features/settings/useWorkbenchPreferences.js'
import { maximumBottomPanelHeight, PREFERENCE_BOUNDS } from '../preferences.js'
import { initializeUxInstrumentation } from '../ux-instrumentation.js'
import { focusImage } from './areas.js'
import { CenterView } from './CenterView.js'
import { handleDialogKeyDown } from './dialog-keyboard.js'
import { HeaderBar } from './HeaderBar.js'
import { IdentityMismatchDialog } from './IdentityMismatchDialog.js'
import { later, loadLaterParts } from './later.js'
import { CrashCard, NoticeCard, ProblemCard } from './MessageCard.js'
import { ModeRail } from './ModeRail.js'
import { NavigatorPanel } from './NavigatorPanel.js'
import { ProjectDialog, useProjectDialog } from './ProjectDialog.js'
import { StartPage } from './StartPage.js'
import { StatusBar } from './StatusBar.js'
import { UrlDialog, useUrlDialog } from './UrlDialog.js'
import { useActionHost } from './useActionHost.js'
import { useAdvancedAnalysis } from './useAdvancedAnalysis.js'
import { useAnalysisSession } from './useAnalysisSession.js'
import { useCommands } from './useCommands.js'
import { useKeyboard } from './useKeyboard.js'
import { useMeasurements } from './useMeasurements.js'
import { useMessages } from './useMessages.js'
import { useOpening } from './useOpening.js'
import { usePanels } from './usePanels.js'
import { usePapers } from './usePapers.js'
import { useParticleAnalysis } from './useParticleAnalysis.js'
import { useProject } from './useProject.js'
import { useRebind } from './useRebind.js'
import { useRegisteredMeasurement } from './useRegisteredMeasurement.js'
import { useResults } from './useResults.js'
import { useScienceAgent } from './useScienceAgent.js'
import { useSpectrumFile } from './useSpectrumFile.js'
import { useThreshold } from './useThreshold.js'
import { useView } from './useView.js'
import { useViewChanges } from './useViewChanges.js'
import { WorkbenchProviders, type WorkbenchServices } from './WorkbenchProviders.js'
import { WorkbenchShell } from './WorkbenchShell.js'

const ExampleGallery = later(() =>
  import('../features/examples/ExampleGallery.js').then(({ ExampleGallery }) => ExampleGallery),
)
const InspectorPanel = later(() =>
  import('./InspectorPanel.js').then(({ InspectorPanel }) => InspectorPanel),
)
const BottomPanel = later(() => import('./BottomPanel.js').then(({ BottomPanel }) => BottomPanel))
const KeysDialog = lazy(() =>
  import('./KeysDialog.js').then(({ KeysDialog }) => ({ default: KeysDialog })),
)
const InventoryDialog = lazy(() => import('./InventoryDialog.js'))

const ScriptStudioSurface = lazy(() =>
  import('../features/scripts/ScriptStudioSurface.js').then(({ ScriptStudioSurface: Surface }) => ({
    default: Surface,
  })),
)

export function WorkbenchApp({
  environment,
  profile = scienceDomainProfile,
  ui = scienceUiContributions,
}: {
  readonly environment: PublicEnvironment
  readonly profile?: HeadlessDomainProfile<CommandContext>
  readonly ui?: DomainUiContributions
}) {
  return (
    <WorkbenchProviders>
      {(services) => (
        <WorkbenchRuntime environment={environment} profile={profile} services={services} ui={ui} />
      )}
    </WorkbenchProviders>
  )
}

function WorkbenchRuntime({
  environment,
  profile,
  ui,
  services: { client, preferenceStore, projectStore, scriptStore, runtime, reconciler },
}: {
  readonly environment: PublicEnvironment
  readonly profile: HeadlessDomainProfile<CommandContext>
  readonly ui: DomainUiContributions
  readonly services: WorkbenchServices
}) {
  const uxInstrumentationInitialized = useRef(false)
  if (!uxInstrumentationInitialized.current) {
    initializeUxInstrumentation(environment.appEnvironment === 'test')
    uxInstrumentationInitialized.current = true
  }
  if (window.__PJI_WORKBENCH_METRICS__ === undefined) {
    window.__PJI_WORKBENCH_METRICS__ = {
      reactRenders: 0,
      viewportFrames: 0,
      tilesTransferred: 0,
      tileBytesTransferred: 0,
      tilePixelsTransferred: 0,
      largestTilePixels: 0,
      sourceBytes: 0,
      datasetPixels: 0,
      firstTileMilliseconds: null,
      projectId: '',
      invocationIds: [],
    }
  }
  window.__PJI_WORKBENCH_METRICS__.reactRenders += 1
  const initialWorkspace = useMemo(() => createProject(DEFAULT_SCIENCE_PROJECT_TITLE), [])
  const history = useWorkspaceHistory(initialWorkspace)
  const { historyState } = history
  const workspace = historyState.snapshot
  const settings = useWorkbenchPreferences(preferenceStore)
  const { preferences, preferenceStyle, updatePreferences } = settings
  const workbenchRoot = useRef<HTMLDivElement>(null)
  const readers = useMemo(() => readersForProfile(profile), [profile])
  const fileAccept = useMemo(() => fileAcceptForProfile(profile), [profile])
  const enabledExamples = useMemo(() => exampleScenariosForProfile(profile), [profile])

  // React runs the effects of these hooks in the order of the calls, and some of them rely on it.
  // Add a hook where its effect belongs, and do not sort this list.
  const panels = usePanels(ui.defaultLayout, workbenchRoot)
  const spectrumFile = useSpectrumFile(client, panels.openInspector)
  const messages = useMessages()
  const scripts = useScriptStudio()
  const view = useView({
    client,
    messages,
    showHistogram: panels.inspectorTab === 'display',
    workspace,
  })
  const urlDialog = useUrlDialog()
  const projectDialog = useProjectDialog()
  const { analysisDataset, activeCalibration, component, hasDataset, opened, selection, source } =
    view

  const setRenderSettled = useCallback((settled: boolean): void => {
    workbenchRoot.current?.setAttribute('data-render-settled', settled ? 'true' : 'false')
  }, [])

  useEffect(() => {
    if (!hasDataset) setRenderSettled(true)
  }, [hasDataset, setRenderSettled])

  const session = useAnalysisSession({ client, messages, view })
  const measurements = useMeasurements({ client, history, messages, panels, session, view })
  const threshold = useThreshold({ client, history, measurements, panels, session, view })
  const particles = useParticleAnalysis({
    client,
    history,
    measurements,
    messages,
    scripts,
    session,
    view,
  })
  const advanced = useAdvancedAnalysis({ history, measurements, session, view })
  const results = useResults({ client, history, measurements, messages, session, view })
  const papers = usePapers({
    hasImage: hasDataset,
    messages,
    onChooseFile: () => opening.fileInput.current?.click(),
    panels,
    panelWidth: preferences.rightPanelWidth,
    session,
    spectrumFile,
    workbenchRoot,
  })
  // One view at a time covers the image: a paper, or a file with only spectra.
  const paper = papers.view ?? spectrumFile.view
  const { cancel: cancelPaper, close: closePaper } = papers
  const { close: closeSpectrum } = spectrumFile
  /** Nothing that lies over the image is a part of a project. */
  const uncover = useCallback((): void => {
    cancelPaper()
    closePaper()
    closeSpectrum()
  }, [cancelPaper, closePaper, closeSpectrum])
  const opening = useOpening({
    advanced,
    client,
    environment,
    history,
    measurements,
    messages,
    panels,
    papers,
    particles,
    runtime,
    scripts,
    session,
    spectrumFile,
    view,
  })
  const project = useProject({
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
    setProjectDialog: projectDialog.setProjectDialog,
    uncover,
    view,
  })
  const rebind = useRebind({
    client,
    history,
    messages,
    opening,
    panels,
    project,
    runtime,
    session,
    uncover,
    view,
  })
  const viewChanges = useViewChanges({
    client,
    history,
    messages,
    runtime,
    session,
    setRenderSettled,
    view,
  })
  const examples = useExamples({
    enabled: enabledExamples,
    measurements,
    messages,
    opening,
    paper,
    view,
    viewChanges,
  })
  // While a paper lies over the image, no command changes what nobody sees.
  const visible = paper ? { ...view, hasDataset: false } : view
  const { actionHost, commandContext } = useActionHost({
    advanced,
    client,
    history,
    isCovered: paper !== undefined,
    measurements,
    messages,
    opening,
    panels,
    particles,
    project,
    projectDialog,
    results,
    scriptStore,
    session,
    settings,
    threshold,
    urlDialog,
    view: visible,
    viewChanges,
  })
  const agent = useScienceAgent({
    actionHost,
    commandContext,
    measurements,
    particles,
    session,
    view,
    workspace,
  })
  const commands = useCommands({
    actionHost,
    commandContext,
    history,
    isCovered: paper !== undefined,
    messages,
    panels,
    session,
    view: visible,
  })

  const { planeRois, selectedOnPlane, selectRoi, setRoiTool } = measurements
  const { problem, readerNotice, setError, setReaderNotice } = messages
  const {
    fileInput,
    inventoryFile,
    openFiles,
    requestOmeZarrDirectory,
    requestOmeZarrZip,
    runOpen,
    setInventoryFile,
    setWorkerReady,
    status,
    workerReady,
  } = opening
  const {
    bottomOpen,
    exampleGalleryReturnFocus,
    filesOpen,
    galleryQuery,
    inspectorTab,
    keysOpen,
    openGallery,
    openInspector,
    paletteOpen,
    setBottomTab,
    setGalleryQuery,
    setKeysOpen,
    setPaletteOpen,
    setPaletteOperationId,
    showFormats,
  } = panels
  const { rebindSourceId, replayWorkspace } = project
  const { beginRebind, rebindFiles, rebindFolderInput, rebindInput } = rebind
  const { scriptArtifactId, scriptRecipe, scriptStudioOpen, setScriptStudioOpen } = scripts
  const { activeResult, analysisState, previewResult } = session
  const { executeAction, executeCommand, paletteCommands, scriptActionManifest, scriptInvoker } =
    commands

  window.__PJI_WORKBENCH_METRICS__.projectId = workspace.project.id
  window.__PJI_WORKBENCH_METRICS__.invocationIds = [
    ...new Set(
      [previewResult.current, activeResult.current].flatMap((id) =>
        id === undefined ? [] : [String(id)],
      ),
    ),
  ]

  const citation = useCitation()
  useKeyboard({
    hasPaper: paper !== undefined,
    measurements,
    opening,
    panels,
    root: workbenchRoot,
    session,
    view,
    viewChanges,
  })
  const hasView = hasDataset || paper !== undefined
  const hasProject = hasView || workspace.sources.length > 0
  const bottomShown = bottomOpen && hasProject
  const highest = maximumBottomPanelHeight(window.innerHeight)
  const navigatorReady = useCallback(
    () => workbenchRoot.current?.getAttribute('data-render-settled') === 'true',
    [],
  )

  const startResize = useCallback(
    (config: ResizeConfig, event: Parameters<typeof startPanelResize>[1]): void =>
      startPanelResize(config, event, preferences, updatePreferences),
    [preferences, updatePreferences],
  )

  const workbenchReady = workerReady && status === 'ready'
  // The first screen is there and the Worker has started. Safari has no requestIdleCallback.
  useEffect(() => {
    if (!workerReady) return
    if (typeof window.requestIdleCallback !== 'function') {
      const timer = window.setTimeout(loadLaterParts, 200)
      return () => window.clearTimeout(timer)
    }
    const idle = window.requestIdleCallback(loadLaterParts, { timeout: 2000 })
    return () => window.cancelIdleCallback(idle)
  }, [workerReady])
  const eds = useRegisteredMeasurement({
    client,
    opened,
    selected: selectedOnPlane,
    rois: planeRois,
    select: selectRoi,
    localGsf: source?.source.kind === 'local' && source.reader.id === 'purejsimage/gsf',
    ready: workbenchReady && !analysisState.busy,
    originalPlane:
      selection?.resolutionLevel === 0 &&
      selection.displayAxes[0] === 'x' &&
      selection.displayAxes[1] === 'y' &&
      !selection.fixedIndices.length &&
      component === 0 &&
      !activeCalibration &&
      !analysisDataset,
    open: (prepare) => {
      const files: File[] = []
      return runOpen(
        async (generation, signal) => {
          const image = await prepare(signal)
          signal.throwIfAborted()
          files.push(image)
          return client.openLocal(files, image, generation, signal)
        },
        () => localSourceLocator(files),
        false,
        client,
        files,
      )
    },
    inspect: () => {
      session.setAnalysisTask('eds')
      openInspector('analysis')
    },
    draw: () => {
      setRoiTool('rectangle')
      openInspector('roi')
    },
    exportName: (ending) => exportName(source?.source.name, ending),
    show: () => setBottomTab('results'),
  })
  const analysisSettled = !analysisState.busy && !eds.busy

  const message =
    status === 'crashed' ? (
      <CrashCard
        onRestart={() =>
          void client.restart().then(async () => {
            setWorkerReady(true)
            runtime.clearRuntime()
            await replayWorkspace(workspace, undefined)
          })
        }
      />
    ) : problem !== undefined ? (
      <ProblemCard
        onChooseAgain={() => fileInput.current?.click()}
        onClose={() => setError(undefined)}
        onFiles={openFiles}
        onRebind={
          hasView || rebindSourceId === undefined ? undefined : () => beginRebind(rebindSourceId)
        }
        onShowFormats={showFormats}
        problem={problem}
      />
    ) : readerNotice !== undefined ? (
      <NoticeCard onClose={() => setReaderNotice(undefined)} text={readerNotice} />
    ) : null

  return (
    <ThemeRoot className="workbench-theme" theme={preferences.theme}>
      <WorkbenchShell
        analysisSettled={analysisSettled}
        environment={environment.appEnvironment}
        rootRef={workbenchRoot}
        style={preferenceStyle}
        workbenchReady={workbenchReady}
      >
        {hasView ? (
          <button className="skip-link" onClick={() => focusImage(document)} type="button">
            Skip to the image
          </button>
        ) : null}
        {/* The results stand in a panel. This says them aloud when another one is open. */}
        <p aria-live="polite" className="visually-hidden">
          {panels.shownTab === 'analysis' || analysisState.busy ? '' : analysisState.message}
        </p>
        <HeaderBar
          commands={commands}
          fileAccept={fileAccept}
          heading={ui.shellHeading}
          history={history}
          opening={opening}
          panels={panels}
          paper={paper}
          project={project}
          projectDialog={projectDialog}
          rebind={rebind}
          theme={preferences.theme}
          urlDialog={urlDialog}
          view={view}
        />

        <input
          aria-label="Rebind local source files"
          className="visually-hidden"
          tabIndex={-1}
          multiple
          onChange={(event) => {
            const files = [...(event.target.files ?? [])]
            event.target.value = ''
            void rebindFiles(files)
          }}
          ref={rebindInput}
          type="file"
        />
        <input
          aria-label="Rebind local source folder"
          className="visually-hidden"
          tabIndex={-1}
          multiple
          type="file"
          ref={rebindFolderInput}
          {...{ webkitdirectory: '', directory: '' }}
          onChange={(event) => {
            const files = [...(event.target.files ?? [])]
            event.target.value = ''
            void rebindFiles(files)
          }}
        />

        <main className="workbench-main">
          <div className="workbench-primary">
            <ModeRail hasProject={hasProject} panels={panels} scripts={scripts} />
            {filesOpen ? (
              <>
                <NavigatorPanel
                  commands={commands}
                  history={history}
                  measurements={measurements}
                  opening={opening}
                  panels={panels}
                  paper={paper}
                  project={project}
                  projectDialog={projectDialog}
                  readers={readers}
                  rebind={rebind}
                  viewChanges={viewChanges}
                />
                <Splitter
                  label="Resize files"
                  minimum={PREFERENCE_BOUNDS.leftPanelWidth.minimum}
                  maximum={PREFERENCE_BOUNDS.leftPanelWidth.maximum}
                  onChange={(value) => updatePreferences({ leftPanelWidth: value })}
                  onPointerDown={(event) =>
                    startResize({ key: 'leftPanelWidth', axis: 'x', direction: 1 }, event)
                  }
                  value={preferences.leftPanelWidth}
                />
              </>
            ) : paper?.pages === undefined ? null : (
              <div className="page-strip">{paper.pages}</div>
            )}

            <CenterView
              citation={citation}
              client={client}
              commands={commands}
              eds={eds}
              hint={
                examples.task === undefined ? null : (
                  <ExampleTask onClose={examples.closeTask} task={examples.task} />
                )
              }
              history={history}
              measurements={measurements}
              message={message}
              navigatorReady={navigatorReady}
              onRenderSettled={setRenderSettled}
              onReplay={() => void replayWorkspace(workspace, undefined)}
              opening={opening}
              panels={panels}
              paper={paper}
              paperOpening={papers.opening}
              rebind={rebind}
              results={results}
              session={session}
              start={
                <StartPage
                  client={client}
                  content={ui.emptyState}
                  examples={examples}
                  onAction={executeAction}
                  onFiles={openFiles}
                  onFormats={showFormats}
                  onGallery={(trigger) => openGallery('', trigger)}
                  onOmeZarr={(kind) =>
                    kind === 'zip' ? requestOmeZarrZip() : requestOmeZarrDirectory()
                  }
                  onOpenCitation={() => fileInput.current?.click()}
                  onProject={(trigger) => {
                    projectDialog.projectDialogReturnFocus.current = trigger
                    executeCommand('workspace.openProject')
                  }}
                  onWebAddress={(trigger) => {
                    urlDialog.urlDialogReturnFocus.current = trigger
                    executeAction('source.open-remote')
                  }}
                />
              }
              startOpens={examples.attempt?.failed === false}
              view={view}
              viewChanges={viewChanges}
            />

            {hasView ||
            inspectorTab === 'agent' ||
            measurements.openedCitation.citation !== undefined ? (
              <>
                <Splitter
                  label="Resize inspector"
                  minimum={PREFERENCE_BOUNDS.rightPanelWidth.minimum}
                  maximum={PREFERENCE_BOUNDS.rightPanelWidth.maximum}
                  onChange={(value) => updatePreferences({ rightPanelWidth: value })}
                  onPointerDown={(event) =>
                    startResize({ key: 'rightPanelWidth', axis: 'x', direction: -1 }, event)
                  }
                  value={preferences.rightPanelWidth}
                />
                <InspectorPanel
                  advanced={advanced}
                  agent={agent}
                  client={client}
                  commands={commands}
                  eds={eds}
                  history={history}
                  measurements={measurements}
                  panels={panels}
                  paper={paper}
                  particles={particles}
                  session={session}
                  threshold={threshold}
                  view={view}
                  viewChanges={viewChanges}
                />
              </>
            ) : null}
          </div>

          {bottomShown ? (
            <>
              <Splitter
                label="Resize results panel"
                maximum={highest}
                minimum={PREFERENCE_BOUNDS.bottomPanelHeight.minimum}
                onChange={(value) => updatePreferences({ bottomPanelHeight: value })}
                onPointerDown={(event) =>
                  startResize({ key: 'bottomPanelHeight', axis: 'y', direction: -1 }, event)
                }
                orientation="horizontal"
                value={Math.min(highest, preferences.bottomPanelHeight)}
              />
              <BottomPanel
                advanced={advanced}
                eds={eds}
                history={history}
                messages={messages}
                panels={panels}
                particles={particles}
                results={results}
                session={session}
                settings={settings}
              />
            </>
          ) : null}
        </main>

        <StatusBar paper={paper} status={status} view={view} />
      </WorkbenchShell>

      {keysOpen ? (
        <Suspense fallback={null}>
          <KeysDialog onClose={() => setKeysOpen(false)} onKeyDown={handleDialogKeyDown} />
        </Suspense>
      ) : null}
      {inventoryFile ? (
        <Suspense fallback={<span role="status">Loading inventory…</span>}>
          <InventoryDialog
            file={inventoryFile}
            client={client}
            onClose={() => setInventoryFile(undefined)}
            onReplace={setInventoryFile}
            onOpen={async (input, group, index, signal) => {
              const files = prepareInventoryFiles(input, group)
              await runOpen(
                (generation, attempt) =>
                  client.openReviewed(files, group, index, generation, attempt),
                localSourceLocator(files),
                true,
                client,
                files,
                signal,
              )
            }}
          />
        </Suspense>
      ) : null}
      {urlDialog.urlDialog ? (
        <UrlDialog client={client} dialog={urlDialog} onOpen={runOpen} />
      ) : null}
      {projectDialog.projectDialog ? (
        <ProjectDialog
          dialog={projectDialog}
          onError={setError}
          project={project}
          projectStore={projectStore}
        />
      ) : null}
      <IdentityMismatchDialog history={history} rebind={rebind} session={session} />
      {galleryQuery !== undefined ? (
        <ExampleGallery
          client={client}
          examples={examples}
          initialQuery={galleryQuery}
          onClose={() => setGalleryQuery(undefined)}
          onOpenLinkedEds={() => {
            setGalleryQuery(undefined)
            void eds.openExample()
          }}
          returnFocusTo={exampleGalleryReturnFocus.current}
        />
      ) : null}
      {scriptStudioOpen ? (
        <Suspense
          fallback={
            <div className="url-dialog-backdrop" role="status">
              <p className="url-dialog">Loading the scripts…</p>
            </div>
          }
        >
          <ScriptStudioSurface
            actionManifest={scriptActionManifest}
            initialArtifactId={scriptArtifactId}
            invoker={scriptInvoker}
            onClose={() => setScriptStudioOpen(false)}
            onOpenPanel={setBottomTab}
            recipe={scriptRecipe}
            repository={scriptStore}
          />
        </Suspense>
      ) : null}
      <CommandPalette
        commands={paletteCommands}
        onClose={() => setPaletteOpen(false)}
        onRun={(id) => {
          if (id.startsWith('operation:')) {
            setPaletteOperationId(id.slice('operation:'.length))
            session.setAnalysisTask('operations')
            openInspector('analysis')
            return
          }
          executeCommand(id as CommandId)
        }}
        open={paletteOpen}
      />
    </ThemeRoot>
  )
}
