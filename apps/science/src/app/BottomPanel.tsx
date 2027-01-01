import { AnalysisResults } from '@pji-workbench/domain-science'
import { Icon, IconButton, Panel, type TabItem, Tabs } from '@pji-workbench/ui'
import { Steps } from '../features/pipeline/Steps.js'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import type { WorkbenchSettings } from '../features/settings/useWorkbenchPreferences.js'
import { DEFAULT_PREFERENCES, maximumBottomPanelHeight } from '../preferences.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { Messages } from './useMessages.js'
import { type BottomTab, type Panels, shownBottomTab } from './usePanels.js'
import type { RegisteredMeasurement } from './useRegisteredMeasurement.js'
import type { Results } from './useResults.js'

const tabs = [
  { id: 'results', label: 'Results' },
  { id: 'pipeline', label: 'Steps' },
] as const satisfies readonly TabItem<BottomTab>[]

/** The panel under the image: the results, and the steps that led to them. */
export function BottomPanel({
  eds,
  history,
  messages,
  panels,
  results,
  session,
  settings,
}: {
  readonly eds: RegisteredMeasurement
  readonly history: WorkspaceHistoryControls
  readonly messages: Messages
  readonly panels: Panels
  readonly results: Results
  readonly session: AnalysisSession
  readonly settings: WorkbenchSettings
}) {
  const { historyState } = history
  const workspace = historyState.snapshot
  const { log, setError } = messages
  const { setBottomOpen, setBottomTab, setInspectorTab } = panels
  const shownTab = shownBottomTab(panels.bottomTab)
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
          items={tabs}
          label="Analysis output sections"
          onSelect={setBottomTab}
          selectedId={shownTab}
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
        {shownTab === 'pipeline' ? (
          <Steps
            history={historyState.undo}
            log={log}
            onDeleteNode={deletePipelineNode}
            onShowAnalysis={() => setInspectorTab('analysis')}
            workspace={workspace}
          />
        ) : (
          (eds.results ?? analysisResults)
        )}
      </div>
    </Panel>
  )
}
