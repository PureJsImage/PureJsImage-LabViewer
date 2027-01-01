import { AnalysisResults } from '@pji-workbench/domain-science'
import { Icon, IconButton, Panel, Tabs } from '@pji-workbench/ui'
import { BottomContent, bottomTabs } from '../features/pipeline/BottomContent.js'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import type { useWorkbenchPreferences } from '../features/settings/useWorkbenchPreferences.js'
import {
  COLLAPSED_BOTTOM_PANEL_HEIGHT,
  DEFAULT_PREFERENCES,
  expandedBottomPanelHeight,
} from '../preferences.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { Messages } from './useMessages.js'
import type { Panels } from './usePanels.js'
import type { RegisteredMeasurement } from './useRegisteredMeasurement.js'
import type { Results } from './useResults.js'
import type { View } from './useView.js'

/** The panel under the image with results, charts and the log. */
export function BottomPanel({
  compactOutput,
  eds,
  history,
  messages,
  outputHeight,
  panels,
  results,
  session,
  settings,
  view,
}: {
  /** True while no file is open and nobody asked for the empty chart. */
  readonly compactOutput: boolean
  readonly eds: RegisteredMeasurement
  readonly history: WorkspaceHistoryControls
  readonly messages: Messages
  readonly outputHeight: number
  readonly panels: Panels
  readonly results: Results
  readonly session: AnalysisSession
  readonly settings: ReturnType<typeof useWorkbenchPreferences>
  readonly view: View
}) {
  const { historyState } = history
  const workspace = historyState.snapshot
  const { log, setError } = messages
  const { bottomTab, setBottomTab, setInspectorTab, setShowEmptyHistogram } = panels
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
  const { calibratedOpened, histogram, opened } = view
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
          onSelect={(tab) => {
            if (tab === 'histogram' && compactOutput) setShowEmptyHistogram(true)
            setBottomTab(tab)
          }}
          selectedId={bottomTab}
        />
        <IconButton
          disabled={outputHeight <= COLLAPSED_BOTTOM_PANEL_HEIGHT}
          label="Collapse results panel"
          onClick={() => {
            updatePreferences({
              bottomPanelHeight: COLLAPSED_BOTTOM_PANEL_HEIGHT,
            })
          }}
          type="button"
        >
          <Icon name="collapse" size={16} />
        </IconButton>
        <IconButton
          label="Expand results panel"
          onClick={() => {
            if (compactOutput) {
              setShowEmptyHistogram(true)
              if (preferences.bottomPanelHeight > COLLAPSED_BOTTOM_PANEL_HEIGHT) return
            }
            updatePreferences({
              bottomPanelHeight:
                preferences.bottomPanelHeight < DEFAULT_PREFERENCES.bottomPanelHeight
                  ? DEFAULT_PREFERENCES.bottomPanelHeight
                  : expandedBottomPanelHeight(window.innerHeight),
            })
          }}
          type="button"
        >
          <Icon name="expand" size={16} />
        </IconButton>
      </div>
      <div className="bottom-content" hidden={outputHeight <= COLLAPSED_BOTTOM_PANEL_HEIGHT}>
        <BottomContent
          analysisResults={bottomTab === 'results' && eds.results ? eds.results : analysisResults}
          analysisState={analysisState}
          histogram={histogram}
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
