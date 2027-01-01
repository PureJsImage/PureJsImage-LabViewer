import { AnalysisResults } from '@pji-workbench/domain-science'
import { Icon, IconButton, Panel, Tabs } from '@pji-workbench/ui'
import { BottomContent, bottomTabs } from '../features/pipeline/BottomContent.js'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import type { WorkbenchSettings } from '../features/settings/useWorkbenchPreferences.js'
import { DEFAULT_PREFERENCES, maximumBottomPanelHeight } from '../preferences.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { Messages } from './useMessages.js'
import type { Panels } from './usePanels.js'
import type { RegisteredMeasurement } from './useRegisteredMeasurement.js'
import type { Results } from './useResults.js'
import type { View } from './useView.js'

/** The panel under the image with results, charts and the log. */
export function BottomPanel({
  eds,
  history,
  messages,
  panels,
  results,
  session,
  settings,
  view,
}: {
  readonly eds: RegisteredMeasurement
  readonly history: WorkspaceHistoryControls
  readonly messages: Messages
  readonly panels: Panels
  readonly results: Results
  readonly session: AnalysisSession
  readonly settings: WorkbenchSettings
  readonly view: View
}) {
  const { historyState } = history
  const workspace = historyState.snapshot
  const { log, setError } = messages
  // A saved project can still name the histogram, which is in the Display tab now.
  const { setBottomOpen, setBottomTab, setInspectorTab } = panels
  const bottomTab = panels.bottomTab === 'histogram' ? 'results' : panels.bottomTab
  const {
    changeTableFilter,
    changeTablePage,
    changeTableSort,
    deletePipelineNode,
    downloadAnalysis,
    pinAnalysisResult,
    selectAnalysisLabel,
  } = results
  const { analysisState } = session
  const { preferences, updatePreferences } = settings
  const { calibratedOpened, opened } = view
  const highest = maximumBottomPanelHeight(window.innerHeight)
  const tall = preferences.bottomPanelHeight >= highest
  const analysisResults = (
    <AnalysisResults
      onExport={(scope, format) => {
        void downloadAnalysis(scope, format).catch((error: unknown) =>
          setError(
            error instanceof Error ? `Export failed. ${error.message}` : 'Analysis export failed.',
          ),
        )
      }}
      onFilter={changeTableFilter}
      onPage={changeTablePage}
      onPin={pinAnalysisResult}
      onSelectLabel={selectAnalysisLabel}
      onSort={changeTableSort}
      state={analysisState}
    />
  )
  return (
    <Panel className="bottom-panel" label="Analysis output">
      <div className="bottom-panel__header">
        <Tabs
          items={bottomTabs}
          label="Analysis output sections"
          onSelect={setBottomTab}
          selectedId={bottomTab}
        />
        <IconButton
          label={tall ? 'Make results smaller' : 'Make results larger'}
          onClick={() =>
            updatePreferences({
              bottomPanelHeight: tall ? DEFAULT_PREFERENCES.bottomPanelHeight : highest,
            })
          }
        >
          <Icon name={tall ? 'collapse' : 'expand'} size={16} />
        </IconButton>
        <IconButton label="Close results" onClick={() => setBottomOpen(false)}>
          <Icon name="close" size={16} />
        </IconButton>
      </div>
      <div className="bottom-content">
        <BottomContent
          analysisResults={bottomTab === 'results' && eds.results ? eds.results : analysisResults}
          analysisState={analysisState}
          history={historyState.undo}
          log={log}
          opened={calibratedOpened ?? opened}
          onDeleteNode={deletePipelineNode}
          onEditNode={() => setInspectorTab('analysis')}
          tab={bottomTab}
          workspace={workspace}
        />
      </div>
    </Panel>
  )
}
