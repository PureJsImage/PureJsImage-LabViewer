import type { ActionAbortSignal, JsonValue } from '@pji-workbench/actions'
import type { RpcJsonObject } from '@pji-workbench/contracts'
import {
  DEFAULT_PARTICLE_WORKFLOW,
  type ParticleWorkflowSettings,
  particleAnalysisGraph,
  particleThresholdGraph,
  ScienceParticlePlanGate,
} from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import {
  compareParticleQualityDiagnostics,
  type ParticleQualityReport,
  particleQualityDiagnostics,
} from '@pji-workbench/materials-analysis'

import {
  type RecipeDocumentV1,
  recipeContentIntegrity,
  validateRecipeDocument,
} from '@pji-workbench/plugin-sdk'
import { rpcObject } from '@pji-workbench/workbench-core'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import type { ScriptStudioState } from '../features/scripts/useScriptStudio.js'
import {
  abortSignal,
  boundedOutcomeSummary,
  boundedResultSummary,
  json,
  particleCountFromSummary,
} from './action-values.js'
import { matchesRoiPlane, PARTICLE_WHOLE_PLANE_ID, wholePlaneRoi } from './plane-regions.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { Measurements } from './useMeasurements.js'
import type { Messages } from './useMessages.js'
import type { View } from './useView.js'

/** The particle workflow for a person, its recipe, and the same steps as actions. */
export function useParticleAnalysis({
  client,
  history,
  measurements,
  messages,
  scripts,
  session,
  view,
}: {
  readonly client: ImagingWorkerClient
  readonly history: WorkspaceHistoryControls
  readonly measurements: Measurements
  readonly messages: Messages
  readonly scripts: ScriptStudioState
  readonly session: AnalysisSession
  readonly view: View
}) {
  const { currentSnapshot, historyState } = history
  const workspace = historyState.snapshot
  const { executeAnalysisGraph, planeRois } = measurements
  const { appendLog, setError } = messages
  const { setScriptArtifactId, setScriptRecipe, setScriptStudioOpen } = scripts
  const {
    activity,
    analysisState,
    particleDryRun,
    particleDryRunIdentity,
    priorParticleRun,
    setAnalysisState,
    setParticleDryRun,
    setParticleDryRunIdentity,
    setParticleMessage,
  } = session
  const { analysisCalibration, calibratedOpened, opened, selection, setAnalysisOverlay } = view
  const [particleSettings, setParticleSettings] =
    useState<ParticleWorkflowSettings>(DEFAULT_PARTICLE_WORKFLOW)
  const particleAgentPlanRef = useRef<ScienceParticlePlanGate | null>(null)
  if (particleAgentPlanRef.current === null)
    particleAgentPlanRef.current = new ScienceParticlePlanGate()
  const particleAgentPlan = particleAgentPlanRef.current

  const particleRoi = useMemo(() => {
    if (opened === undefined || selection === undefined) return undefined
    const selected = planeRois.find(({ id }) => id === particleSettings.roiId)
    if (
      selected !== undefined &&
      selected.geometry.kind !== 'point' &&
      selected.geometry.kind !== 'line-segment' &&
      selected.geometry.kind !== 'polyline'
    )
      return selected
    return wholePlaneRoi(calibratedOpened ?? opened, selection)
  }, [calibratedOpened, opened, particleSettings.roiId, selection, planeRois])

  useEffect(() => {
    const selectedId = workspace.workflow.selectedRoiId
    if (particleSettings.roiId && !planeRois.some((r) => r.id === particleSettings.roiId)) {
      setParticleSettings(({ roiId: _removed, ...rest }) => rest)
    }
    if (selectedId === undefined) return
    const selected = planeRois.find(({ id }) => id === selectedId)
    if (
      selected === undefined ||
      selected.geometry.kind === 'point' ||
      selected.geometry.kind === 'line-segment' ||
      selected.geometry.kind === 'polyline'
    )
      return
    if (particleSettings.roiId === selectedId) return
    setParticleSettings((current) => ({
      ...current,
      roiId: selectedId,
      edgePolicy: 'include',
    }))
    setParticleDryRun(undefined)
    setParticleDryRunIdentity(undefined)
  }, [
    particleSettings.roiId,
    planeRois,
    workspace.workflow.selectedRoiId,
    setParticleDryRun,
    setParticleDryRunIdentity,
  ])

  const particleGraph = useMemo(() => {
    if (selection === undefined) return undefined
    const { roiId: _roiId, overlayView: _overlayView, ...settings } = particleSettings
    return particleAnalysisGraph({ ...settings, selection })
  }, [particleSettings, selection])
  const particlePlanIdentity = useMemo(
    () =>
      opened === undefined || particleGraph === undefined || particleRoi === undefined
        ? undefined
        : JSON.stringify({
            datasetHandleId: opened.handleId,
            generation: opened.generation,
            graph: particleGraph,
            roi: particleRoi,
          }),
    [opened, particleGraph, particleRoi],
  )
  const currentParticleDryRun =
    particleDryRunIdentity === particlePlanIdentity ? particleDryRun : undefined

  const particleSettingsForAction = useCallback(
    (input: JsonValue): ParticleWorkflowSettings => {
      const latestWorkspace = currentSnapshot()
      const request = rpcObject(input)
      const patch = rpcObject(request?.['settings'])
      if (patch === undefined) throw new Error('Particle settings must be an object.')
      const mergedWithRoi = { ...particleSettings, ...patch }
      const merged = json(
        mergedWithRoi['roiId'] === PARTICLE_WHOLE_PLANE_ID ||
          mergedWithRoi['roiId'] === 'whole-plane'
          ? Object.fromEntries(Object.entries(mergedWithRoi).filter(([key]) => key !== 'roiId'))
          : mergedWithRoi,
      ) as unknown as ParticleWorkflowSettings
      if (opened === undefined || merged.component >= opened.dataset.components.length)
        throw new Error('The selected particle component is unavailable.')
      if (merged.minimumArea > merged.maximumArea)
        throw new Error('Minimum particle area cannot exceed maximum particle area.')
      if (merged.minimumCircularity > merged.maximumCircularity)
        throw new Error('Minimum circularity cannot exceed maximum circularity.')
      if (merged.minimumAspectRatio > merged.maximumAspectRatio)
        throw new Error('Minimum aspect ratio cannot exceed maximum aspect ratio.')
      if (merged.minimumSolidity > merged.maximumSolidity)
        throw new Error('Minimum solidity cannot exceed maximum solidity.')
      if (merged.roiId !== undefined) {
        const roi = latestWorkspace.analysis.roiSet.rois.find(({ id }) => id === merged.roiId)
        if (
          roi === undefined ||
          !latestWorkspace.active ||
          !matchesRoiPlane(roi, latestWorkspace.active.plane)
        )
          throw new Error(
            'The requested particle ROI is unavailable. Read roi.list or particle settings and retry with an exact current area ROI ID. If the user requested a crop or exclusion, do not omit roiId or substitute the whole plane.',
          )
        if (
          roi.geometry.kind === 'point' ||
          roi.geometry.kind === 'line-segment' ||
          roi.geometry.kind === 'polyline'
        )
          throw new Error('Particle analysis requires an area ROI or the whole plane.')
      }
      return merged
    },
    [currentSnapshot, opened, particleSettings],
  )

  const particleRequestForAction = useCallback(
    (input: JsonValue) => {
      if (opened === undefined || selection === undefined)
        throw new Error('Open a dataset before planning particle analysis.')
      const settings = particleSettingsForAction(input)
      const latestWorkspace = currentSnapshot()
      const { roiId: _roiId, overlayView: _overlayView, ...graphSettings } = settings
      const graph = particleAnalysisGraph({ ...graphSettings, selection })
      const selected = latestWorkspace.analysis.roiSet.rois.find(({ id }) => id === settings.roiId)
      const roi = selected ?? wholePlaneRoi(calibratedOpened ?? opened, selection)
      const identity = JSON.stringify({
        projectRevision: latestWorkspace.revision,
        datasetHandleId: opened.handleId,
        generation: opened.generation,
        graph,
        roi,
        calibration: analysisCalibration ?? null,
      })
      return { settings, graph, roi, identity }
    },
    [
      calibratedOpened,
      currentSnapshot,
      opened,
      particleSettingsForAction,
      selection,
      analysisCalibration,
    ],
  )

  const currentParticleQuality = useCallback((): ParticleQualityReport | undefined => {
    const table = analysisState.table
    if (table === undefined || analysisState.tableOutput !== 'objects') return undefined
    const rows = Array.from({ length: table.rowCount }, (_value, row) =>
      Object.fromEntries(table.columns.map((column) => [column.name, column.values[row] ?? null])),
    )
    const numbers = (name: string): number[] =>
      rows.flatMap((row) => {
        const value = row[name]
        return typeof value === 'number' && Number.isFinite(value) ? [value] : []
      })
    const openedPlane = opened?.dataset.axes ?? []
    const width = openedPlane.find((axis) => axis.id === selection?.displayAxes[0])?.length ?? 1
    const height = openedPlane.find((axis) => axis.id === selection?.displayAxes[1])?.length ?? 1
    return particleQualityDiagnostics({
      objectCount: table.totalRows,
      sampledObjectCount: rows.length,
      validPixels: width * height,
      nodataPixels: 0,
      planeWidth: width,
      planeHeight: height,
      areas: numbers('pixelArea').length > 0 ? numbers('pixelArea') : numbers('physicalArea'),
      equivalentDiameters: numbers('equivalentCircularDiameter'),
      circularities: numbers('circularity'),
      solidities: numbers('solidity'),
      borderCount: rows.filter((row) => row['edge'] === true).length,
      settings: {
        thresholdMethod: particleSettings.thresholdMethod,
        ...(particleSettings.lower === undefined ? {} : { thresholdValue: particleSettings.lower }),
        ...(particleSettings.polarity === undefined ? {} : { polarity: particleSettings.polarity }),
        minimumCoefficientOfVariation: particleSettings.minimumCoefficientOfVariation,
        openRadius: particleSettings.openRadius,
        closeRadius: particleSettings.closeRadius,
        fillHoles: particleSettings.fillHoles,
        clearBorder: particleSettings.clearBorder,
        watershed: particleSettings.watershed,
        minimumPeakDistance: particleSettings.minimumPeakDistance,
        minimumPeakHeight: particleSettings.minimumPeakHeight,
        ...(particleSettings.backgroundRadius === undefined
          ? {}
          : { backgroundRadius: particleSettings.backgroundRadius }),
      },
      ...(analysisCalibration === undefined
        ? {}
        : {
            calibration: {
              unit: analysisCalibration.unit,
              xSpacing: analysisCalibration.unitsPerPixel[0],
              ySpacing: analysisCalibration.unitsPerPixel[1],
            },
          }),
    })
  }, [
    analysisCalibration,
    analysisState.table,
    analysisState.tableOutput,
    opened,
    particleSettings,
    selection,
  ])

  const planParticleAnalysisForAction = useCallback(
    async (input: JsonValue, actionSignal: ActionAbortSignal): Promise<JsonValue> => {
      const target = opened
      if (target === undefined) throw new Error('Open a dataset before planning particle analysis.')
      const { settings, graph, roi, identity } = particleRequestForAction(input)
      const dryRun = await client.dryRunAnalysis(
        {
          datasetHandleId: target.handleId,
          generation: target.generation,
          graph: graph as unknown as RpcJsonObject,
          roi: roi as unknown as RpcJsonObject,
          ...(analysisCalibration === undefined ? {} : { calibration: analysisCalibration }),
        },
        abortSignal(actionSignal),
      )
      const planId = particleAgentPlan.review(identity, dryRun.valid)
      return json({
        planId,
        valid: dryRun.valid,
        settings: {
          ...settings,
          roiId: settings.roiId ?? PARTICLE_WHOLE_PLANE_ID,
        },
        roi: { id: roi.id, name: roi.name ?? null, kind: roi.geometry.kind },
        graphSteps: graph.nodes.map(({ id, label, operation }) => ({
          id,
          label: label ?? id,
          operation,
        })),
        issues: dryRun.issues.slice(0, 32),
        warnings: dryRun.warnings.slice(0, 32),
        plan: dryRun.plan,
      })
    },
    [analysisCalibration, client, opened, particleRequestForAction, particleAgentPlan.review],
  )

  const executeParticleAnalysisForAction = useCallback(
    async (input: JsonValue, actionSignal: ActionAbortSignal): Promise<JsonValue> => {
      const request = rpcObject(input)
      const planId = request?.['planId']
      const { settings, graph, roi, identity } = particleRequestForAction(input)
      if (typeof planId !== 'string')
        throw new Error('Particle execution requires the current valid dry-run plan.')
      particleAgentPlan.assertCurrent(planId, identity)
      const previousResult = boundedResultSummary(analysisState)
      const previousCount = particleCountFromSummary(previousResult)
      const previousQuality = currentParticleQuality()
      const outcome = await executeAnalysisGraph(graph, {
        roi,
        overlay: 'labels',
        overlayView: settings.overlayView,
        overlayTableOutput: 'objects',
        commit: true,
        surface: 'particle',
        throwOnError: true,
        signal: actionSignal,
      })
      if (outcome === undefined) throw new Error('Particle analysis did not produce a result.')
      if (previousCount !== undefined)
        priorParticleRun.current = {
          result: previousResult,
          settings: particleSettings,
          quality: previousQuality,
        }
      particleAgentPlan.consume()
      setParticleSettings(settings)
      setParticleDryRun(outcome.dryRun)
      setParticleDryRunIdentity(undefined)
      return boundedOutcomeSummary(outcome)
    },
    [
      analysisState,
      currentParticleQuality,
      executeAnalysisGraph,
      particleSettings,
      particleRequestForAction,
      particleAgentPlan.assertCurrent,
      particleAgentPlan.consume,
      priorParticleRun,
      setParticleDryRun,
      setParticleDryRunIdentity,
    ],
  )

  const particleQualityForAction = useCallback((): JsonValue => {
    const report = currentParticleQuality()
    if (report === undefined)
      return json({
        available: false,
        message: 'No particle object table is loaded. Run particle analysis first.',
      })
    const previous = priorParticleRun.current
    const previousCount =
      previous === undefined ? undefined : particleCountFromSummary(previous.result)
    return json({
      ...report,
      comparison:
        previous === undefined || previousCount === undefined
          ? {
              available: false,
              message: 'No earlier particle run is available for a before/after comparison.',
            }
          : {
              available: true,
              previousCount,
              currentCount: report.objectCount,
              countDelta: report.objectCount - previousCount,
              previousSettings: previous.settings,
              currentSettings: particleSettings,
              previousDiagnostics: previous.quality ?? null,
              currentDiagnostics: report,
              diagnosticComparison:
                previous.quality === undefined
                  ? null
                  : compareParticleQualityDiagnostics(previous.quality, report),
              interpretation:
                'A count change alone does not prove improvement. Compare both labels previews and the before/after diagnostic distributions against visible missed, merged, split, and noise objects. Without an independent instance mask the conclusion remains provisional.',
            },
    })
  }, [currentParticleQuality, particleSettings, priorParticleRun])

  const previewParticleThreshold = useCallback((): void => {
    if (selection === undefined || particleRoi === undefined) return
    const { roiId: _roiId, overlayView: _overlayView, ...settings } = particleSettings
    const graph = particleThresholdGraph({ ...settings, selection })
    void executeAnalysisGraph(graph, {
      roi: particleRoi,
      overlay: 'mask',
      preview: true,
      surface: 'particle',
    })
  }, [executeAnalysisGraph, particleRoi, particleSettings, selection])

  const planParticleAnalysis = useCallback(async (): Promise<void> => {
    if (
      opened === undefined ||
      particleGraph === undefined ||
      particleRoi === undefined ||
      particlePlanIdentity === undefined
    )
      return
    const controller = new AbortController()
    activity.current.analysis?.abort(new DOMException('Superseded particle plan', 'AbortError'))
    activity.current.analysis = controller
    const planningMessage = 'Planning the complete particle workflow with hard memory admission…'
    setParticleMessage(planningMessage)
    setAnalysisState((current) => ({
      ...current,
      busy: true,
      message: planningMessage,
    }))
    try {
      const dryRun = await client.dryRunAnalysis(
        {
          datasetHandleId: opened.handleId,
          generation: opened.generation,
          graph: particleGraph as unknown as RpcJsonObject,
          roi: particleRoi as unknown as RpcJsonObject,
          ...(analysisCalibration === undefined ? {} : { calibration: analysisCalibration }),
        },
        controller.signal,
      )
      const planMessage = dryRun.valid
        ? 'Particle workflow plan is ready. Review the visible graph and memory estimate before running.'
        : 'Particle workflow was refused by validation or resource admission.'
      setParticleMessage(planMessage)
      setParticleDryRun(dryRun)
      setParticleDryRunIdentity(particlePlanIdentity)
      setAnalysisState((current) => ({
        ...current,
        busy: false,
        dryRun,
        message: planMessage,
      }))
    } catch (planError) {
      if (!controller.signal.aborted) {
        const failureMessage =
          planError instanceof Error ? planError.message : 'Particle planning failed.'
        setParticleMessage(failureMessage)
        setAnalysisState((current) => ({
          ...current,
          busy: false,
          message: failureMessage,
        }))
      }
    }
  }, [
    analysisCalibration,
    client,
    opened,
    particleGraph,
    particlePlanIdentity,
    particleRoi,
    activity,
    setAnalysisState,
    setParticleDryRun,
    setParticleDryRunIdentity,
    setParticleMessage,
  ])

  const runParticleAnalysis = useCallback((): void => {
    if (
      particleGraph === undefined ||
      particleRoi === undefined ||
      currentParticleDryRun?.valid !== true
    )
      return
    void executeAnalysisGraph(particleGraph, {
      roi: particleRoi,
      overlay: 'labels',
      overlayView: particleSettings.overlayView,
      overlayTableOutput: 'objects',
      commit: true,
      surface: 'particle',
    })
  }, [
    executeAnalysisGraph,
    currentParticleDryRun?.valid,
    particleGraph,
    particleRoi,
    particleSettings.overlayView,
  ])

  useEffect(() => {
    setAnalysisOverlay((current) =>
      current?.output === 'labels'
        ? {
            ...current,
            view: particleSettings.overlayView,
            tableOutput: 'objects',
          }
        : current,
    )
  }, [particleSettings.overlayView, setAnalysisOverlay])

  const createParticleRecipe = useCallback(async (): Promise<RecipeDocumentV1 | undefined> => {
    if (particleGraph === undefined) return undefined
    const base: Omit<RecipeDocumentV1, 'integrity'> = {
      schemaVersion: 1,
      kind: 'recipe',
      id: 'particle-analysis',
      version: '1.0.0',
      title: 'Particle analysis',
      description:
        'Visible correction, threshold, binary cleanup, watershed, connected-components, filtering, and measurement graph.',
      operations: [
        {
          actionId: 'analysis.graph.request-execute',
          actionVersion: 1,
          input: {
            graph: particleGraph as unknown as JsonValue,
            ...(particleSettings.roiId === undefined ? {} : { roiId: particleSettings.roiId }),
          },
        },
      ],
      requestedCapabilities: ['analysis.execute'],
      compatibility: { pureJsImage: '^0.12.0', workbench: '>=0.0.0 <1.0.0' },
    }
    const recipe: RecipeDocumentV1 = {
      ...base,
      integrity: await recipeContentIntegrity(base),
    }
    const validated = validateRecipeDocument(recipe)
    if (!validated.ok || validated.value === undefined) {
      setError(validated.issues[0]?.message ?? 'Particle recipe validation failed.')
      return undefined
    }
    return validated.value
  }, [particleGraph, particleSettings.roiId, setError])

  const saveParticleRecipe = useCallback(async (): Promise<void> => {
    const recipe = await createParticleRecipe()
    if (recipe === undefined) return
    const blob = new Blob([JSON.stringify(recipe, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'particle-analysis.recipe.json'
    anchor.click()
    URL.revokeObjectURL(url)
    appendLog('Saved the particle workflow as a validated declarative recipe')
  }, [appendLog, createParticleRecipe])

  const openParticleRecipeInScripts = useCallback(async (): Promise<void> => {
    const recipe = await createParticleRecipe()
    if (recipe === undefined) return
    setScriptArtifactId(undefined)
    setScriptRecipe(recipe)
    setScriptStudioOpen(true)
  }, [createParticleRecipe, setScriptArtifactId, setScriptRecipe, setScriptStudioOpen])

  return {
    currentParticleDryRun,
    executeParticleAnalysisForAction,
    openParticleRecipeInScripts,
    particleGraph,
    particleQualityForAction,
    particleSettings,
    planParticleAnalysis,
    planParticleAnalysisForAction,
    previewParticleThreshold,
    runParticleAnalysis,
    saveParticleRecipe,
    setParticleSettings,
  } as const
}

export type ParticleAnalysis = ReturnType<typeof useParticleAnalysis>
