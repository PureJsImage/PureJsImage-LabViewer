import type { RpcJsonObject } from '@pji-workbench/contracts'
import { connectedComponentsGraph, thresholdGraph } from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { useCallback } from 'react'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import { beginUxTask, measureUxNextPaint } from '../ux-instrumentation.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { Measurements } from './useMeasurements.js'
import type { Panels } from './usePanels.js'
import type { View } from './useView.js'

/** A fixed threshold as one step of the project, and the connected regions past it. */
export function useThreshold({
  client,
  history,
  measurements,
  panels,
  session,
  view,
}: {
  readonly client: ImagingWorkerClient
  readonly history: WorkspaceHistoryControls
  readonly measurements: Measurements
  readonly panels: Panels
  readonly session: AnalysisSession
  readonly view: View
}) {
  const { applyProjectMutation } = history
  const { executeAnalysisGraph } = measurements
  const { setBottomTab } = panels
  const {
    cancelPreview,
    connectivity,
    setAnalysisState,
    setConnectedPlanReady,
    threshold,
    thresholdMode,
  } = session
  const { analysisCalibration, component, opened, selection } = view

  const applyThreshold = useCallback(async (): Promise<void> => {
    if (opened === undefined) return
    measureUxNextPaint('threshold.commit')
    const finishUxTask = beginUxTask('threshold.commit')
    try {
      // Stop preview tile work before asking the Worker to validate the committed graph.
      // A fully populated preview can otherwise occupy the entire bounded request budget.
      await cancelPreview()
      const graph = thresholdGraph({ component, threshold, mode: thresholdMode })
      const dryRun = await client.dryRunAnalysis({
        datasetHandleId: opened.handleId,
        generation: opened.generation,
        graph: graph as unknown as RpcJsonObject,
        ...(analysisCalibration === undefined ? {} : { calibration: analysisCalibration }),
      })
      setAnalysisState((current) => ({ ...current, dryRun }))
      if (!dryRun.valid) {
        setAnalysisState((current) => ({
          ...current,
          message: 'Threshold was not applied because validation failed.',
        }))
        return
      }
      applyProjectMutation({ kind: 'analysis.set-graph', graph })
      setAnalysisState((current) => ({
        ...current,
        message: 'Threshold committed as one semantic project revision.',
      }))
      setBottomTab('pipeline')
    } finally {
      finishUxTask()
    }
  }, [
    analysisCalibration,
    applyProjectMutation,
    cancelPreview,
    client,
    component,
    opened,
    threshold,
    thresholdMode,
    setAnalysisState,
    setBottomTab,
  ])

  const runConnectedComponents = useCallback((): void => {
    if (selection === undefined) return
    const graph = connectedComponentsGraph({
      component,
      threshold,
      mode: thresholdMode,
      selection,
      connectivity,
    })
    void executeAnalysisGraph(graph, { overlay: 'labels', commit: true })
  }, [component, connectivity, executeAnalysisGraph, selection, threshold, thresholdMode])

  const planConnectedComponents = useCallback(async (): Promise<void> => {
    if (opened === undefined || selection === undefined) return
    const graph = connectedComponentsGraph({
      component,
      threshold,
      mode: thresholdMode,
      selection,
      connectivity,
    })
    setAnalysisState((current) => ({
      ...current,
      busy: true,
      message: 'Planning connected components…',
    }))
    try {
      const dryRun = await client.dryRunAnalysis({
        datasetHandleId: opened.handleId,
        generation: opened.generation,
        graph: graph as unknown as RpcJsonObject,
        ...(analysisCalibration === undefined ? {} : { calibration: analysisCalibration }),
      })
      setAnalysisState((current) => ({
        ...current,
        busy: false,
        dryRun,
        message: dryRun.valid
          ? 'Connected-components plan ready. Review the resource estimate before running.'
          : 'Connected-components plan is invalid.',
      }))
      setConnectedPlanReady(dryRun.valid)
    } catch (planError) {
      setConnectedPlanReady(false)
      setAnalysisState((current) => ({
        ...current,
        busy: false,
        message: planError instanceof Error ? planError.message : 'Planning failed.',
      }))
    }
  }, [
    analysisCalibration,
    client,
    component,
    connectivity,
    opened,
    selection,
    threshold,
    thresholdMode,
    setAnalysisState,
    setConnectedPlanReady,
  ])

  return { applyThreshold, planConnectedComponents, runConnectedComponents } as const
}

export type Threshold = ReturnType<typeof useThreshold>
