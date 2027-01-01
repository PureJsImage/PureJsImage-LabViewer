import type { OpenedDatasetDescriptor } from '@pji-workbench/contracts'
import {
  type AnalysisTaskId,
  BatchTask,
  displayCalibration,
  FrequencyTask,
  OperationsTask,
  operationTitle,
  ParticleTask,
  type PixelSize,
  StackTask,
  SurfaceTask,
  ThresholdTask,
} from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import type { ReactNode } from 'react'
import type { AdvancedAnalysis } from '../../app/useAdvancedAnalysis.js'
import type { AnalysisSession } from '../../app/useAnalysisSession.js'
import type { Commands } from '../../app/useCommands.js'
import type { Measurements } from '../../app/useMeasurements.js'
import type { Panels } from '../../app/usePanels.js'
import type { ParticleAnalysis } from '../../app/useParticleAnalysis.js'
import type { RegisteredMeasurement } from '../../app/useRegisteredMeasurement.js'
import type { Threshold } from '../../app/useThreshold.js'
import type { View } from '../../app/useView.js'
import '../../styles/analysis.css'
import { AnalysisTask } from '../analysis/AnalysisTask.js'
import { useEstimate } from '../analysis/useEstimate.js'
import { ValuesTask } from '../analysis/ValuesTask.js'
import type { WorkspaceHistoryControls } from '../project/useWorkspaceHistory.js'

export interface AnalysisTabProps {
  readonly advanced: AdvancedAnalysis
  readonly client: ImagingWorkerClient
  readonly commands: Commands
  readonly eds: RegisteredMeasurement
  readonly history: WorkspaceHistoryControls
  readonly measurements: Measurements
  readonly opened: OpenedDatasetDescriptor
  readonly panels: Panels
  readonly particles: ParticleAnalysis
  readonly session: AnalysisSession
  readonly threshold: Threshold
  readonly view: View
}

/** What every form needs: whether the Worker is busy, the last message, and how to stop. */
function useRun(task: AnalysisTaskId, { session }: AnalysisTabProps) {
  const { activity, analysisState } = session
  return {
    busy: analysisState.busy,
    message: analysisState.task === task ? analysisState.message : undefined,
    onCancel: () => activity.current.cancelAnalysis('Cancelled'),
    onClosePreview: session.previewedTask === task ? () => void session.cancelPreview() : undefined,
  }
}

/** The size of a pixel, when both sides have the same unit of length. */
function pixelSizeOf({ calibratedOpened, opened, selection }: View): PixelSize | undefined {
  const [x, y] = (selection?.displayAxes ?? []).map((id) =>
    (calibratedOpened ?? opened)?.dataset.axes.find((axis) => axis.id === id),
  )
  const size = displayCalibration(x, y)
  return size === undefined || size.unit === 'pixel' || size.unit === 'px'
    ? undefined
    : { width: size.stepX, height: size.stepY, unit: size.unit }
}

function channelNames({ dataset }: OpenedDatasetDescriptor): readonly string[] {
  return dataset.components.map(({ id, name }, index) => name ?? (id || `Channel ${index + 1}`))
}

function ParticlesForm(props: AnalysisTabProps) {
  const { client, measurements, opened, particles, view } = props
  const { particleGraph, particleRoi, particleSettings } = particles
  const run = useRun('particles', props)
  const estimate = useEstimate({
    busy: run.busy,
    client,
    graph: particleGraph,
    roi: particleRoi,
    settings: particleSettings,
    view,
  })
  return (
    <ParticleTask
      {...run}
      channels={channelNames(opened)}
      estimate={estimate}
      onChange={particles.setParticleSettings}
      onOpenScripts={() => void particles.openParticleRecipeInScripts()}
      onPreview={particles.previewParticleThreshold}
      onRun={particles.runParticleAnalysis}
      onSaveRecipe={() => void particles.saveParticleRecipe()}
      pixel={pixelSizeOf(view)}
      regions={measurements.planeRois}
      settings={particleSettings}
      steps={(particleGraph?.nodes ?? []).map(({ label, operation }) =>
        operationTitle(operation.id, label),
      )}
    />
  )
}

function ThresholdForm(props: AnalysisTabProps) {
  const { client, commands, opened, session, threshold, view } = props
  const run = useRun('regions', props)
  const settings = {
    connectivity: session.connectivity,
    mode: session.thresholdMode,
    threshold: session.threshold,
  }
  const estimate = useEstimate({
    busy: run.busy,
    client,
    graph: threshold.regionsGraph,
    settings,
    view,
  })
  const channels = channelNames(opened)
  return (
    <ThresholdTask
      {...run}
      channel={channels.length < 2 ? undefined : channels[view.component]}
      estimate={estimate}
      onApply={() => commands.executeAction('analysis.threshold.commit')}
      onChange={(next) => {
        session.setConnectivity(next.connectivity)
        session.setThreshold(next.threshold)
        session.setThresholdMode(next.mode)
      }}
      onPreview={() => commands.executeAction('analysis.threshold.preview')}
      onRun={() => commands.executeAction('analysis.connected-components.execute')}
      settings={settings}
      unit={opened.dataset.components[view.component]?.unit}
    />
  )
}

function SurfaceForm(props: AnalysisTabProps) {
  const { advanced, client, measurements, opened, view } = props
  const { surface } = advanced
  const run = useRun('surface', props)
  const workflow = advanced.surfaceGraphFor(surface)
  const estimate = useEstimate({
    busy: run.busy,
    client,
    graph: workflow?.graph,
    roi: workflow?.roi,
    settings: surface,
    view,
  })
  return (
    <SurfaceTask
      {...run}
      estimate={estimate}
      onChange={advanced.setSurfaceSettings}
      onRun={() => advanced.runSurface(surface)}
      plane={advanced.plane}
      regions={measurements.planeRois}
      settings={surface}
      unit={opened.dataset.components[view.component]?.unit}
    />
  )
}

function FrequencyForm(props: AnalysisTabProps) {
  const { advanced, client, measurements, view } = props
  const { fft } = advanced
  const run = useRun('frequencies', props)
  const workflow = advanced.fftGraphFor(fft)
  const estimate = useEstimate({
    busy: run.busy,
    client,
    graph: workflow?.graph,
    missing: 'The spatial frequencies need a rectangle.',
    roi: workflow?.roi,
    settings: fft,
    view,
  })
  return (
    <FrequencyTask
      {...run}
      estimate={estimate}
      onChange={advanced.setFftSettings}
      onRun={() => advanced.runFft(fft)}
      regions={measurements.planeRois}
      settings={fft}
    />
  )
}

function StackForm(props: AnalysisTabProps) {
  const { advanced, client, view } = props
  const { stack } = advanced
  const run = useRun('stack', props)
  const estimate = useEstimate({
    busy: run.busy,
    client,
    graph: advanced.stackGraphFor(stack),
    settings: stack,
    view,
  })
  return (
    <StackTask
      {...run}
      axes={advanced.stackAxes}
      estimate={estimate}
      onChange={advanced.setStackSettings}
      onRun={() => advanced.runStack(stack)}
      settings={stack}
    />
  )
}

function ValuesForm(props: AnalysisTabProps) {
  const { busy, message, onCancel } = useRun('values', props)
  return (
    <ValuesTask
      busy={busy}
      measurements={props.measurements}
      message={message}
      onCancel={onCancel}
    />
  )
}

function BatchForm({ advanced, history, session }: AnalysisTabProps) {
  return (
    <BatchTask
      busy={session.analysisState.busy}
      message={advanced.batchMessage}
      onCancel={() => {
        session.activity.current.cancelAnalysis('Cancelled')
        advanced.batchCancel.current?.()
      }}
      onCancelItem={(itemId) => advanced.batchCancelItem.current?.(itemId)}
      onFiles={(files, concurrency) => void advanced.runBatchFiles(files, concurrency)}
      rows={advanced.batchRows}
      steps={history.historyState.snapshot.analysis.graph.nodes.map(({ label, operation }) =>
        operationTitle(operation.id, label),
      )}
    />
  )
}

function OperationsForm(props: AnalysisTabProps) {
  const { commands, opened, panels, session } = props
  return (
    <OperationsTask
      {...useRun('operations', props)}
      catalog={session.analysisCatalog}
      focusOperationId={panels.paletteOperationId}
      onRun={commands.requestToolboxOperation}
      sampleType={opened.dataset.sampleType}
    />
  )
}

interface Task {
  readonly id: AnalysisTaskId
  readonly title: string
  readonly summary: string
  readonly form: () => ReactNode
}

/** The questions that a person can ask about an image. One of them is open at a time. */
export function AnalysisTab(props: AnalysisTabProps) {
  const { advanced, eds, session } = props
  const { analysisState, analysisTask, setAnalysisTask } = session
  const tasks: readonly Task[] = [
    {
      id: 'values',
      title: 'Values of a region',
      summary: 'Histogram or line profile',
      form: () => <ValuesForm {...props} />,
    },
    {
      id: 'particles',
      title: 'Count particles',
      summary: 'Number, size and shape of separate things',
      form: () => <ParticlesForm {...props} />,
    },
    {
      id: 'regions',
      title: 'Find areas past a threshold',
      summary: 'Connected pixels above or below a value',
      form: () => <ThresholdForm {...props} />,
    },
    {
      id: 'surface',
      title: 'Surface roughness',
      summary: 'Ra, Rq and Rz of a height map',
      form: () => <SurfaceForm {...props} />,
    },
    {
      id: 'frequencies',
      title: 'Spatial frequencies (FFT)',
      summary: 'Distances that repeat, such as lattice planes',
      form: () => <FrequencyForm {...props} />,
    },
    ...(advanced.stackAxes.length === 0
      ? []
      : [
          {
            id: 'stack',
            title: 'Combine planes',
            summary: 'Mean, maximum, side by side, or aligned',
            form: () => <StackForm {...props} />,
          } as const,
        ]),
    ...(eds.inspector === null
      ? []
      : [
          {
            id: 'eds',
            title: 'Linked EDS counts',
            summary: 'X-ray counts of a region from an EDAX map',
            form: () => eds.inspector,
          } as const,
        ]),
    {
      id: 'batch',
      title: 'Same steps, more files',
      summary: 'Run the steps of this project again',
      form: () => <BatchForm {...props} />,
    },
    {
      id: 'operations',
      title: 'All operations',
      summary: 'Filters, arithmetic, masks and more',
      form: () => <OperationsForm {...props} />,
    },
  ]
  return (
    <div className="analysis-tab" data-testid="analysis-inspector">
      {/* A project that is opened again says so here. Each form shows its own messages. */}
      {analysisState.message === undefined ||
      (analysisState.task !== undefined && analysisState.task === analysisTask) ? null : (
        <p aria-live="polite" className="task-message">
          {analysisState.message}
        </p>
      )}
      {tasks.map(({ form, id, summary, title }) => (
        <AnalysisTask
          key={id}
          onToggle={() => setAnalysisTask(analysisTask === id ? undefined : id)}
          open={analysisTask === id}
          summary={summary}
          title={title}
        >
          {analysisTask === id ? form() : null}
        </AnalysisTask>
      ))}
    </div>
  )
}
