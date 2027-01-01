import {
  AnalysisResults,
  type MaterialsPanelState,
  type ResultSettings,
} from '@pji-workbench/domain-science'
import { Button, Icon, IconButton, Menu, Panel, type TabItem, Tabs } from '@pji-workbench/ui'
import { Steps } from '../features/pipeline/Steps.js'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import type { WorkbenchSettings } from '../features/settings/useWorkbenchPreferences.js'
import { DEFAULT_PREFERENCES, maximumBottomPanelHeight } from '../preferences.js'
import '../styles/results.css'
import type { AdvancedAnalysis } from './useAdvancedAnalysis.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { Messages } from './useMessages.js'
import { type BottomTab, type Panels, shownBottomTab } from './usePanels.js'
import type { ParticleAnalysis } from './useParticleAnalysis.js'
import type { RegisteredMeasurement } from './useRegisteredMeasurement.js'
import type { Results } from './useResults.js'

const tabs = [
  { id: 'results', label: 'Results' },
  { id: 'pipeline', label: 'Steps' },
] as const satisfies readonly TabItem<BottomTab>[]

/** What a person can do with a result: go back to its settings, or take it along. */
function ResultActions({
  onSettings,
  results,
  setError,
  state,
}: {
  readonly onSettings: () => void
  readonly results: Results
  readonly setError: Messages['setError']
  readonly state: MaterialsPanelState
}) {
  const save = (scope: 'selected' | 'all', format: 'csv' | 'json') => (): void => {
    results
      .downloadAnalysis(scope, format)
      .catch((error: unknown) =>
        setError(
          error instanceof Error
            ? `The file was not saved. ${error.message}`
            : 'The file was not saved.',
        ),
      )
  }
  const hasRows = state.execution?.outputs.some(({ kind }) => kind === 'result') === true
  const pages = state.table !== undefined && state.table.totalRows > state.table.rowCount
  return (
    <div className="result-actions">
      <Button onClick={onSettings} title="Show the settings that made this result" variant="ghost">
        <Icon name="sliders" size={16} /> <span>Settings</span>
      </Button>
      {hasRows ? (
        <Button onClick={save('all', 'csv')} variant="ghost">
          <Icon name="download" size={16} /> <span>Export CSV</span>
        </Button>
      ) : null}
      <Menu
        items={[
          ...(pages
            ? [
                {
                  id: 'page-csv',
                  label: 'Export this page as CSV',
                  onSelect: save('selected', 'csv'),
                },
              ]
            : []),
          ...(hasRows
            ? [{ id: 'all-json', label: 'Export JSON', onSelect: save('all', 'json') }]
            : []),
          ...(state.table === undefined
            ? []
            : [
                {
                  id: 'copy',
                  label: pages ? 'Copy this page' : 'Copy the table',
                  onSelect: results.copyTablePage,
                },
              ]),
          {
            id: 'keep',
            label: 'Keep in project',
            onSelect: results.pinAnalysisResult,
            separated: hasRows,
          },
        ]}
        label="More"
      />
    </div>
  )
}

/** The panel under the image: the results, and the steps that led to them. */
export function BottomPanel({
  advanced,
  eds,
  history,
  messages,
  panels,
  particles,
  results,
  session,
  settings,
}: {
  readonly advanced: AdvancedAnalysis
  readonly eds: RegisteredMeasurement
  readonly history: WorkspaceHistoryControls
  readonly messages: Messages
  readonly panels: Panels
  readonly particles: ParticleAnalysis
  readonly results: Results
  readonly session: AnalysisSession
  readonly settings: WorkbenchSettings
}) {
  const { historyState } = history
  const { log, setError } = messages
  const { openInspector, setBottomOpen, setBottomTab } = panels
  const shownTab = shownBottomTab(panels.bottomTab)
  const { activity, analysisState } = session
  const { preferences, updatePreferences } = settings
  const highest = maximumBottomPanelHeight(window.innerHeight)
  const tall = preferences.bottomPanelHeight >= highest

  /** The form of a result, with the settings that made it. */
  const showSettings = (from: ResultSettings | undefined): void => {
    if (from === undefined) {
      setBottomTab('pipeline')
      return
    }
    switch (from.task) {
      case 'particles':
        particles.setParticleSettings(from.settings)
        break
      case 'regions':
        session.setThreshold(from.settings.threshold)
        session.setThresholdMode(from.settings.mode)
        session.setConnectivity(from.settings.connectivity)
        break
      case 'surface':
        advanced.setSurfaceSettings(from.settings)
        break
      case 'frequencies':
        advanced.setFftSettings(from.settings)
        break
      case 'stack':
        advanced.setStackSettings(from.settings)
        break
    }
    session.setAnalysisTask(from.task)
    openInspector('analysis')
  }

  return (
    <Panel className="bottom-panel" label="Analysis output">
      <div className="bottom-panel__header">
        <Tabs
          items={tabs}
          label="Analysis output sections"
          onSelect={setBottomTab}
          selectedId={shownTab}
        />
        {shownTab === 'results' &&
        eds.results === undefined &&
        analysisState.execution !== undefined ? (
          <ResultActions
            onSettings={() => showSettings(analysisState.from)}
            results={results}
            setError={setError}
            state={analysisState}
          />
        ) : null}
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
        <h2 className="visually-hidden">{tabs.find(({ id }) => id === shownTab)?.label}</h2>
        {shownTab === 'pipeline' ? (
          <Steps
            history={historyState.undo}
            log={log}
            onDeleteNode={results.deletePipelineNode}
            onShowAnalysis={() => openInspector('analysis')}
            workspace={historyState.snapshot}
          />
        ) : (
          (eds.results ?? (
            <AnalysisResults
              filter={session.tableFilter}
              onCancel={() => activity.current.cancelAnalysis('Cancelled')}
              onFilter={results.changeTableFilter}
              onOpenAnalysis={() => openInspector('analysis')}
              onPage={results.changeTablePage}
              onSelectLabel={results.selectAnalysisLabel}
              onSort={results.changeTableSort}
              sort={session.tableSort}
              state={analysisState}
            />
          ))
        )}
      </div>
    </Panel>
  )
}
