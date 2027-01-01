import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import type { AdvancedAnalysis } from '../../app/useAdvancedAnalysis.js'
import type { AnalysisSession } from '../../app/useAnalysisSession.js'
import type { Commands } from '../../app/useCommands.js'
import type { Measurements } from '../../app/useMeasurements.js'
import type { Panels } from '../../app/usePanels.js'
import type { ParticleAnalysis } from '../../app/useParticleAnalysis.js'
import type { RegisteredMeasurement } from '../../app/useRegisteredMeasurement.js'
import type { ScienceAgent } from '../../app/useScienceAgent.js'
import type { Threshold } from '../../app/useThreshold.js'
import type { View } from '../../app/useView.js'
import type { ViewChanges } from '../../app/useViewChanges.js'
import { ScienceAgentPanel } from '../agent/ScienceAgentPanel.js'
import type { WorkspaceHistoryControls } from '../project/useWorkspaceHistory.js'
import { AnalysisTab } from './AnalysisTab.js'
import { DisplayTab } from './DisplayTab.js'
import { HistoryTab } from './HistoryTab.js'
import { InfoGuide, InfoTab } from './InfoTab.js'
import type { InspectorTab } from './inspector-tabs.js'
import { MeasureGuide, MeasureTab } from './MeasureTab.js'

export interface InspectorContentProps {
  readonly tab: InspectorTab
  readonly advanced: AdvancedAnalysis
  readonly agent: ScienceAgent
  readonly client: ImagingWorkerClient
  readonly commands: Commands
  readonly eds: RegisteredMeasurement
  readonly history: WorkspaceHistoryControls
  readonly measurements: Measurements
  readonly panels: Panels
  readonly particles: ParticleAnalysis
  readonly session: AnalysisSession
  readonly threshold: Threshold
  readonly view: View
  readonly viewChanges: ViewChanges
}

/** One file for each tab. This one only picks the tab, and says what a tab needs while it is empty. */
export function InspectorContent({
  tab,
  advanced,
  agent,
  client,
  commands,
  eds,
  history,
  measurements,
  panels,
  particles,
  session,
  threshold,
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
      display: 'Open an image to change its contrast and colors. The values stay as they are.',
      analysis: 'Open an image to count particles, measure a surface or find spatial frequencies.',
      history: 'Open an image to see the changes of its project.',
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
        client={client}
        commands={commands}
        eds={eds}
        history={history}
        measurements={measurements}
        opened={opened}
        panels={panels}
        particles={particles}
        session={session}
        threshold={threshold}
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
