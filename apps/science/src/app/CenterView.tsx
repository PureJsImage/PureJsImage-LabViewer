import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { Button } from '@pji-workbench/ui'
import type { ReactNode } from 'react'
import { PaperOpeningBar } from '../features/paper/usePaper.js'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import { pixelSpectrum } from '../features/source/spectrum.js'
import { ScientificViewport } from '../ScientificViewport.js'
import type { CitationView, PaperView } from './center-slots.js'
import { PlaneNavigator } from './PlaneNavigator.js'
import { SpectrumPanel } from './SpectrumPanel.js'
import { SourceMissing } from './StartPage.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { Commands } from './useCommands.js'
import type { Measurements } from './useMeasurements.js'
import type { Opening } from './useOpening.js'
import type { Panels } from './usePanels.js'
import type { Papers } from './usePapers.js'
import type { Rebind } from './useRebind.js'
import type { RegisteredMeasurement } from './useRegisteredMeasurement.js'
import type { Results } from './useResults.js'
import type { View } from './useView.js'
import type { ViewChanges } from './useViewChanges.js'
import { ViewBar } from './ViewBar.js'

/** The middle of the workbench: the image, a paper, or the page that leads to one. */
export function CenterView({
  citation,
  client,
  commands,
  eds,
  hint,
  history,
  measurements,
  message,
  navigatorReady,
  onRenderSettled: setRenderSettled,
  opening,
  panels,
  paper,
  paperOpening,
  rebind,
  results,
  session,
  start,
  startOpens,
  view,
  viewChanges,
}: {
  /** An opened citation. Its place is drawn on the image. */
  readonly citation: CitationView | undefined
  readonly client: ImagingWorkerClient
  readonly commands: Commands
  readonly eds: RegisteredMeasurement
  /** The first task of an example, over the image. */
  readonly hint: ReactNode
  readonly history: WorkspaceHistoryControls
  readonly measurements: Measurements
  /** The card at the bottom left. */
  readonly message: ReactNode
  readonly navigatorReady: () => boolean
  readonly onRenderSettled: (settled: boolean) => void
  readonly opening: Opening
  readonly panels: Panels
  /** An opened paper. It takes the place of the image and brings its own tools. */
  readonly paper: PaperView | undefined
  /** A paper on its way. The view before stays until its first page is drawn. */
  readonly paperOpening: Papers['opening']
  readonly rebind: Rebind
  readonly results: Results
  readonly session: AnalysisSession
  /** Shown while no file is open. */
  readonly start: ReactNode
  /** A card of the first screen shows by itself that its example opens. */
  readonly startOpens: boolean
  readonly view: View
  readonly viewChanges: ViewChanges
}) {
  const workspace = history.historyState.snapshot
  const {
    deleteRoi,
    handleCreateRoi,
    regionNotes,
    reshapeRoi,
    roiTool,
    selectedOnPlane,
    selectRoi,
    sizeOnScreen,
    visibleRois,
  } = measurements
  const { openFiles, openingName, status } = opening
  const { bottomOpen, bottomTab } = panels
  const { beginRebind } = rebind
  const { frequencyAnnotations, selectAnalysisLabel } = results
  const { activity, analysisState } = session
  const {
    analysisDataset,
    analysisOverlay,
    calibratedOpened,
    component,
    displayMapping,
    hasDataset,
    onTile,
    opened,
    pointerReadout,
    selection,
    setViewportApi,
    source,
    zoomReadout,
  } = view
  const {
    changeComponent,
    changeIndex,
    changeSpectrum,
    pageRequest,
    pinnedRequest,
    probeAxis,
    selectDataset,
    spectrum,
  } = viewChanges
  const hasView = hasDataset || paper !== undefined
  // A project that is read again has no image before.
  const replacing = status === 'opening' && openingName === undefined
  const cardOpens = startOpens && !hasView
  return (
    <section
      aria-label="Image viewport"
      className="viewport-panel"
      onDragOver={(event) => {
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      }}
      onDrop={(event) => {
        event.preventDefault()
        openFiles([...event.dataTransfer.files])
      }}
    >
      {paper !== undefined ? (
        <div className="viewport-toolbar">{paper.viewBar}</div>
      ) : hasDataset ? (
        <ViewBar commands={commands} measurements={measurements} panels={panels} view={view} />
      ) : null}
      {/* The start page and the image are two places. React must not turn one into the other. */}
      <div className="viewport-frame" key={hasView ? 'view' : 'start'}>
        <div className={`viewport-stage${hasView ? ' viewport-stage--has-data' : ''}`}>
          {replacing ? null : paper !== undefined ? (
            paper.page
          ) : hasDataset && opened !== undefined && selection !== undefined ? (
            <ScientificViewport
              key={source?.sourceId}
              probe={
                probeAxis && spectrum?.kind === 'pixel'
                  ? spectrum
                  : bottomOpen && bottomTab === 'results'
                    ? eds.marker
                    : undefined
              }
              pinnedProbe={probeAxis && spectrum?.kind === 'pixel' ? spectrum.pinned : undefined}
              onProbe={
                probeAxis
                  ? (x, y) => changeSpectrum(pixelSpectrum(selection, probeAxis.id, x, y, spectrum))
                  : undefined
              }
              analysisDataset={analysisDataset}
              analysisPoints={frequencyAnnotations}
              analysisBoundary={eds.outline}
              analysisOverlay={analysisOverlay}
              citation={citation}
              client={client}
              component={component}
              mapping={displayMapping}
              onReady={setViewportApi}
              onRenderSettled={setRenderSettled}
              onCreateRoi={handleCreateRoi}
              onUpdateRoi={reshapeRoi}
              onDeleteRoi={deleteRoi}
              onSelectRoi={selectRoi}
              onSelectLabel={selectAnalysisLabel}
              onTile={onTile}
              opened={calibratedOpened ?? opened}
              pointerReadout={pointerReadout}
              regionNotes={regionNotes}
              roiTool={roiTool}
              rois={visibleRois}
              selectedLabel={analysisState.selectedLabel}
              selectedRoiId={selectedOnPlane?.id}
              selection={selection}
              sizeOf={sizeOnScreen}
              zoomReadout={zoomReadout}
            />
          ) : workspace.sources.length > 0 ? (
            <SourceMissing onRebind={beginRebind} sources={workspace.sources} />
          ) : (
            start
          )}
          {paperOpening && !cardOpens ? <PaperOpeningBar opening={paperOpening} /> : null}
        </div>
        {status === 'opening' && !cardOpens ? (
          <div className="opening-notice" role="status">
            <span className="opening-notice__bar" />
            <span>Opening {openingName ?? 'the files of this project'}</span>
            <Button onClick={() => activity.current.cancelOpen()}>Cancel</Button>
          </div>
        ) : null}
        {message}
        {hasView ? hint : null}
      </div>
      {!replacing && !paper && source && opened && selection && !analysisDataset ? (
        <div className="viewer-controls">
          <PlaneNavigator
            key={JSON.stringify([
              opened.handleId,
              selection.displayAxes,
              selection.resolutionLevel,
            ])}
            source={source}
            image={opened.dataset}
            plane={selection}
            component={component}
            spectrum={spectrum}
            onDataset={selectDataset}
            onComponent={changeComponent}
            onSpectrum={changeSpectrum}
            onIndex={changeIndex}
            canAdvance={navigatorReady}
          />
          {pageRequest && spectrum ? (
            <SpectrumPanel
              key={JSON.stringify([pageRequest, pinnedRequest])}
              pinnedRequest={pinnedRequest}
              client={client}
              request={pageRequest}
              selection={spectrum}
              onChange={changeSpectrum}
              onSlice={selection.displayAxes.includes(pageRequest.axisId) ? undefined : changeIndex}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
