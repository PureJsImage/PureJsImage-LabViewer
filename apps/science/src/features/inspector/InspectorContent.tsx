import { later } from '../../app/later.js'
import type { AdvancedAnalysis } from '../../app/useAdvancedAnalysis.js'
import type { AnalysisSession } from '../../app/useAnalysisSession.js'
import type { Commands } from '../../app/useCommands.js'
import type { Measurements } from '../../app/useMeasurements.js'
import type { Panels } from '../../app/usePanels.js'
import type { ParticleAnalysis } from '../../app/useParticleAnalysis.js'
import type { RegisteredMeasurement } from '../../app/useRegisteredMeasurement.js'
import type { ScienceAgent } from '../../app/useScienceAgent.js'
import type { View } from '../../app/useView.js'
import type { ViewChanges } from '../../app/useViewChanges.js'
import type { WorkspaceHistoryControls } from '../project/useWorkspaceHistory.js'
import { DisplayTab } from './DisplayTab.js'
import { HistoryTab } from './HistoryTab.js'
import { InfoGuide, InfoTab } from './InfoTab.js'
import type { InspectorTab } from './inspector-tabs.js'
import { MeasureGuide, MeasureTab } from './MeasureTab.js'

const ScienceAgentPanel = later(() =>
  import('../agent/ScienceAgentPanel.js').then(({ ScienceAgentPanel }) => ScienceAgentPanel),
)
const AnalysisTab = later(() => import('./AnalysisTab.js').then(({ AnalysisTab }) => AnalysisTab))

export interface InspectorContentProps {
  readonly tab: InspectorTab
  readonly advanced: AdvancedAnalysis
  readonly agent: ScienceAgent
  readonly commands: Commands
  readonly eds: RegisteredMeasurement
  readonly history: WorkspaceHistoryControls
  readonly measurements: Measurements
  readonly panels: Panels
  readonly particles: ParticleAnalysis
  readonly session: AnalysisSession
  readonly view: View
  readonly viewChanges: ViewChanges
}

/** One file for each tab. This one only picks the tab, and says what a tab needs while it is empty. */
export function InspectorContent({
  tab,
  advanced,
  agent,
  commands,
  eds,
  history,
  measurements,
  panels,
  particles,
  session,
  view,
  viewChanges,
}: InspectorContentProps) {
  const { component, analysisDataset, displayMapping, planeSample, opened, selection, source } =
    view
  if (tab === 'agent')
    return (
      <ScienceAgentPanel
        credentials={agent.agentCredentials}
        runtime={agent.agentRuntime}
        transport={agent.agentTransport}
      />
    )
  if (source === undefined || opened === undefined || selection === undefined) {
    if (tab === 'info') return <InfoGuide />
    if (tab === 'roi') return <MeasureGuide controls={measurements.openedCitation} />
    const emptyCopy: Readonly<Record<Exclude<InspectorTab, 'info' | 'roi' | 'agent'>, string>> = {
      display: 'Open a dataset to adjust display mapping without changing source pixels.',
      analysis: 'Open a dataset to run a guided analysis recipe.',
      history: 'Open a dataset to inspect project history.',
    }
    return <p className="panel-placeholder">{emptyCopy[tab]}</p>
  }
  if (tab === 'display')
    return (
      <DisplayTab
        component={component}
        mapping={displayMapping}
        onComponent={viewChanges.changeComponent}
        onMapping={viewChanges.changeMapping}
        onSelection={viewChanges.changeSelection}
        opened={opened}
        sample={planeSample}
        selection={selection}
        unit={(analysisDataset?.descriptor ?? opened.dataset).components[component]?.unit}
      />
    )
  if (tab === 'roi')
    return (
      <MeasureTab
        history={history}
        measurements={measurements}
        opened={opened}
        view={view}
        viewChanges={viewChanges}
      />
    )
  if (tab === 'analysis')
    return (
      <AnalysisTab
        advanced={advanced}
        commands={commands}
        eds={eds}
        measurements={measurements}
        panels={panels}
        particles={particles}
        session={session}
        view={view}
      />
    )
  if (tab === 'history') return <HistoryTab history={history.historyState.undo} />
  return (
    <InfoTab
      diagnostics={viewChanges.sourceDiagnostics}
      opened={opened}
      selection={selection}
      source={source}
    />
  )
}
