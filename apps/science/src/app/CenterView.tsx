import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { Button } from '@pji-workbench/ui'
import type { ReactNode } from 'react'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import { pixelSpectrum } from '../features/source/spectrum.js'
import { ScientificViewport } from '../ScientificViewport.js'
import { PlaneNavigator } from './PlaneNavigator.js'
import { SpectrumPanel } from './SpectrumPanel.js'
import { SourceMissing } from './StartPage.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { Commands } from './useCommands.js'
import type { Measurements } from './useMeasurements.js'
import type { Opening } from './useOpening.js'
import type { Panels } from './usePanels.js'
import type { Rebind } from './useRebind.js'
import type { RegisteredMeasurement } from './useRegisteredMeasurement.js'
import type { Results } from './useResults.js'
import type { View } from './useView.js'
import type { ViewChanges } from './useViewChanges.js'
import { ViewBar } from './ViewBar.js'

/** The middle of the workbench: the image, or the page that leads to one. */
export function CenterView({
  client,
  commands,
  eds,
  history,
  measurements,
  navigatorReady,
  onRenderSettled: setRenderSettled,
  opening,
  panels,
  rebind,
  results,
  session,
  start,
  view,
  viewChanges,
}: {
  readonly client: ImagingWorkerClient
  readonly commands: Commands
  readonly eds: RegisteredMeasurement
  readonly history: WorkspaceHistoryControls
  readonly measurements: Measurements
  readonly navigatorReady: () => boolean
  readonly onRenderSettled: (settled: boolean) => void
  readonly opening: Opening
  readonly panels: Panels
  readonly rebind: Rebind
  readonly results: Results
  readonly session: AnalysisSession
  /** Shown while no file is open. */
  readonly start: ReactNode
  readonly view: View
  readonly viewChanges: ViewChanges
}) {
  const workspace = history.historyState.snapshot
  const {
    deleteRoi,
    handleCreateRoi,
    reshapeRoi,
    roiTool,
    selectedOnPlane,
    selectRoi,
    visibleRois,
  } = measurements
  const { openFiles, status } = opening
  const { bottomTab } = panels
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
    selection,
    setViewportApi,
    source,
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
      <ViewBar commands={commands} view={view} />
      <div className={`viewport-stage${hasDataset ? ' viewport-stage--has-data' : ''}`}>
        {status === 'opening' ? (
          <div className="source-opening" role="status">
            <span className="source-opening__bar" />
            <strong>Opening source in the imaging Worker…</strong>
            <span>The current workspace stays available until opening succeeds.</span>
            <Button onClick={() => activity.current.cancelOpen()}>Cancel</Button>
          </div>
        ) : hasDataset && opened !== undefined && selection !== undefined ? (
          <ScientificViewport
            probe={
              probeAxis && spectrum?.kind === 'pixel'
                ? spectrum
                : bottomTab === 'results'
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
            roiTool={roiTool}
            rois={visibleRois}
            selectedLabel={analysisState.selectedLabel}
            selectedRoiId={selectedOnPlane?.id}
            selection={selection}
          />
        ) : workspace.sources.length > 0 ? (
          <SourceMissing onRebind={beginRebind} sources={workspace.sources} />
        ) : (
          start
        )}
      </div>
      {status !== 'opening' && source && opened && selection && !analysisDataset ? (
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
