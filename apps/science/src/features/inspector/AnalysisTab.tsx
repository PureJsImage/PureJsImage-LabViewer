import {
  AdvancedMaterialsWorkflows,
  AnalysisInspector,
  ParticleAnalysisWorkflow,
} from '@pji-workbench/domain-science'
import { Button } from '@pji-workbench/ui'
import type { AdvancedAnalysis } from '../../app/useAdvancedAnalysis.js'
import type { AnalysisSession } from '../../app/useAnalysisSession.js'
import type { Commands } from '../../app/useCommands.js'
import type { Measurements } from '../../app/useMeasurements.js'
import type { Panels } from '../../app/usePanels.js'
import type { ParticleAnalysis } from '../../app/useParticleAnalysis.js'
import type { RegisteredMeasurement } from '../../app/useRegisteredMeasurement.js'
import type { View } from '../../app/useView.js'

/** The guided workflows, the linked EDS panel, and the operation browser. */
export function AnalysisTab({
  advanced,
  commands,
  eds,
  measurements,
  panels,
  particles,
  session,
  view,
}: {
  readonly advanced: AdvancedAnalysis
  readonly commands: Commands
  readonly eds: RegisteredMeasurement
  readonly measurements: Measurements
  readonly panels: Panels
  readonly particles: ParticleAnalysis
  readonly session: AnalysisSession
  readonly view: View
}) {
  const {
    advancedContextIdentity,
    advancedPlanIdentity,
    batchCancel,
    batchCancelItem,
    batchRows,
    fftGraphFor,
    planAdvanced,
    runBatchFiles,
    stackGraphFor,
    surfaceGraphFor,
  } = advanced
  const { executeAction, requestToolboxOperation } = commands
  const { executeAnalysisGraph, measureSelectedRoi, planeRois, selectedOnPlane } = measurements
  const { paletteOperationId } = panels
  const {
    currentParticleDryRun,
    openParticleRecipeInScripts,
    particleGraph,
    particleSettings,
    planParticleAnalysis,
    previewParticleThreshold,
    runParticleAnalysis,
    saveParticleRecipe,
    setParticleSettings,
  } = particles
  const {
    activity,
    advancedMessage,
    advancedPlan,
    analysisCatalog,
    analysisState,
    cancelPreview,
    connectedPlanReady,
    connectivity,
    particleMessage,
    setAdvancedMessage,
    setAnalysisState,
    setConnectedPlanReady,
    setConnectivity,
    setParticleDryRun,
    setParticleDryRunIdentity,
    setParticleMessage,
    setThreshold,
    setThresholdControlsOpen,
    setThresholdMode,
    threshold,
    thresholdControlsOpen,
    thresholdMode,
  } = session
  const { component, opened, selection } = view
  const canMeasure = selectedOnPlane !== undefined && !analysisState.busy
  const shape = selectedOnPlane?.geometry.kind
  const isLine = shape === 'line-segment' || shape === 'polyline'
  return (
    <div className="analysis-surfaces">
      {eds.inspector}
      <section aria-label="Selected region" className="measure-section measure">
        <h3>Selected region</h3>
        <p className="measure-note">
          {selectedOnPlane === undefined
            ? 'Draw or select a region to see how its values are spread.'
            : (selectedOnPlane.name ?? selectedOnPlane.id)}
        </p>
        <div className="measure-buttons">
          <Button disabled={!canMeasure || isLine} onClick={() => measureSelectedRoi('histogram')}>
            Histogram
          </Button>
          <Button disabled={!canMeasure || !isLine} onClick={() => measureSelectedRoi('profile')}>
            Line profile
          </Button>
        </div>
        {/* The open controls below show the same message. */}
        {analysisState.message === undefined || thresholdControlsOpen ? null : (
          <p aria-live="polite" className="analysis-message">
            {analysisState.message}
          </p>
        )}
      </section>
      {opened === undefined || particleGraph === undefined ? null : (
        <ParticleAnalysisWorkflow
          busy={analysisState.busy}
          componentCount={opened.dataset.components.length}
          {...(currentParticleDryRun === undefined ? {} : { dryRun: currentParticleDryRun })}
          graphSteps={particleGraph.nodes.map(({ label, operation }) => label ?? operation.id)}
          {...(particleMessage === undefined ? {} : { message: particleMessage })}
          onCancel={() => {
            void cancelPreview()
            setParticleMessage('Preview cancelled. The committed project is unchanged.')
          }}
          onCancelRun={() => {
            activity.current.analysis?.abort(
              new DOMException('Particle analysis cancelled', 'AbortError'),
            )
            setParticleMessage('Particle analysis cancelled. The committed project is unchanged.')
            setAnalysisState((current) => ({ ...current, busy: false }))
          }}
          onChange={(settings) => {
            setParticleSettings(settings)
            setParticleMessage(undefined)
            setParticleDryRun(undefined)
            setParticleDryRunIdentity(undefined)
            setAnalysisState((current) => {
              const { dryRun: _dryRun, ...rest } = current
              return rest
            })
          }}
          onOpenScripts={() => void openParticleRecipeInScripts()}
          onPlan={() => void planParticleAnalysis()}
          onPreview={previewParticleThreshold}
          onRun={runParticleAnalysis}
          onSaveRecipe={() => void saveParticleRecipe()}
          rois={planeRois}
          settings={particleSettings}
        />
      )}
      {opened === undefined || selection === undefined ? null : (
        <AdvancedMaterialsWorkflows
          axes={opened.dataset.axes}
          batchRows={batchRows}
          busy={analysisState.busy}
          contextIdentity={advancedContextIdentity}
          {...(advancedMessage === undefined ? {} : { message: advancedMessage })}
          onBatchFiles={(files, concurrency) => void runBatchFiles(files, concurrency)}
          onCancelBatchItem={(itemId) => {
            if (batchCancelItem.current?.(itemId) === true)
              setAdvancedMessage(`Cancelled batch item ${itemId}. Other items continue.`)
          }}
          onCancel={() => {
            activity.current.analysis?.abort(
              new DOMException('Advanced work cancelled', 'AbortError'),
            )
            batchCancel.current?.()
            setAdvancedMessage('Advanced work cancelled. The committed project is unchanged.')
            setAnalysisState((current) => ({ ...current, busy: false }))
          }}
          onPlanFft={(settings) => {
            const workflow = fftGraphFor(settings)
            if (workflow === undefined) {
              setAdvancedMessage('The spatial frequencies need a rectangle.')
              return
            }
            void planAdvanced('fft', advancedPlanIdentity(settings), workflow.graph, workflow.roi)
          }}
          onPlanStack={(settings) => {
            const graph = stackGraphFor(settings)
            if (graph !== undefined)
              void planAdvanced('stack', advancedPlanIdentity(settings), graph)
          }}
          onPlanSurface={(settings) => {
            const workflow = surfaceGraphFor(settings)
            if (workflow !== undefined)
              void planAdvanced(
                'surface',
                advancedPlanIdentity(settings),
                workflow.graph,
                workflow.roi,
              )
          }}
          onRunFft={(settings) => {
            const workflow = fftGraphFor(settings)
            if (workflow !== undefined)
              void executeAnalysisGraph(workflow.graph, {
                roi: workflow.roi,
                commit: true,
                surface: 'advanced',
              })
          }}
          onRunStack={(settings) => {
            const graph = stackGraphFor(settings)
            if (graph !== undefined)
              void executeAnalysisGraph(graph, { commit: true, surface: 'advanced' })
          }}
          onRunSurface={(settings) => {
            const workflow = surfaceGraphFor(settings)
            if (workflow !== undefined)
              void executeAnalysisGraph(workflow.graph, {
                roi: workflow.roi,
                commit: true,
                surface: 'advanced',
              })
          }}
          {...(advancedPlan === undefined ? {} : { plan: advancedPlan })}
          planeHeight={
            opened.dataset.axes.find(({ id }) => id === selection.displayAxes[1])?.length ?? 1
          }
          planeWidth={
            opened.dataset.axes.find(({ id }) => id === selection.displayAxes[0])?.length ?? 1
          }
          rois={planeRois}
          selection={selection}
        />
      )}
      <details
        className="analysis-surfaces__toolbox"
        onToggle={(event) => setThresholdControlsOpen(event.currentTarget.open)}
        open={thresholdControlsOpen}
      >
        <summary>Operation browser and legacy threshold controls</summary>
        <AnalysisInspector
          catalog={analysisCatalog}
          {...(paletteOperationId === undefined ? {} : { focusOperationId: paletteOperationId })}
          component={component}
          planeLabel={selection?.displayAxes.join(' × ') ?? 'unavailable'}
          connectedPlanReady={connectedPlanReady}
          connectivity={connectivity}
          mode={thresholdMode}
          onApply={() => executeAction('analysis.threshold.commit')}
          onCancelPreview={cancelPreview}
          onConnectivity={(value) => {
            setConnectivity(value)
            setConnectedPlanReady(false)
          }}
          onMode={(value) => {
            setThresholdMode(value)
            setConnectedPlanReady(false)
          }}
          onPreview={() => executeAction('analysis.threshold.preview')}
          onPlanObjects={() => executeAction('analysis.connected-components.plan')}
          onRunObjects={() => executeAction('analysis.connected-components.execute')}
          onRunOperation={requestToolboxOperation}
          sampleType={opened?.dataset.sampleType}
          onThreshold={(value) => {
            setThreshold(value)
            setConnectedPlanReady(false)
          }}
          state={analysisState}
          threshold={threshold}
        />
      </details>
    </div>
  )
}
