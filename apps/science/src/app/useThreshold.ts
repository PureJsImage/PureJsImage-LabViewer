import type { RpcJsonObject } from '@pji-workbench/contracts'
import { connectedComponentsGraph, thresholdGraph } from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { useCallback, useMemo } from 'react'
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
  const { cancelPreview, connectivity, setAnalysisState, threshold, thresholdMode } = session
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
      setAnalysisState((current) => ({ ...current, dryRun, task: 'regions' }))
      if (!dryRun.valid) {
        setAnalysisState((current) => ({
          ...current,
          message: 'This threshold does not fit the image. Nothing was changed.',
        }))
        return
      }
      applyProjectMutation({ kind: 'analysis.set-graph', graph })
      setAnalysisState((current) => ({
        ...current,
        message: 'The threshold is a step of this project now.',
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

  const regionsGraph = useMemo(
    () =>
      selection === undefined || !Number.isFinite(threshold)
        ? undefined
        : connectedComponentsGraph({
            component,
            threshold,
            mode: thresholdMode,
            selection,
            connectivity,
          }),
    [component, connectivity, selection, threshold, thresholdMode],
  )

  const runConnectedComponents = useCallback((): void => {
    if (regionsGraph !== undefined)
      void executeAnalysisGraph(regionsGraph, { overlay: 'labels', commit: true })
  }, [executeAnalysisGraph, regionsGraph])

  const planConnectedComponents = useCallback(async (): Promise<void> => {
    if (opened === undefined || regionsGraph === undefined) return
    setAnalysisState((current) => ({
      ...current,
      busy: true,
      task: 'regions',
      message: 'Checking these settings…',
    }))
    try {
      const dryRun = await client.dryRunAnalysis({
        datasetHandleId: opened.handleId,
        generation: opened.generation,
        graph: regionsGraph as unknown as RpcJsonObject,
        ...(analysisCalibration === undefined ? {} : { calibration: analysisCalibration }),
      })
      setAnalysisState((current) => ({
        ...current,
        busy: false,
        dryRun,
        message: dryRun.valid
          ? 'These settings fit the image.'
          : 'These settings do not fit this image.',
      }))
    } catch (planError) {
      setAnalysisState((current) => ({
        ...current,
        busy: false,
        message:
          planError instanceof Error ? planError.message : 'The settings could not be checked.',
      }))
    }
  }, [analysisCalibration, client, opened, regionsGraph, setAnalysisState])

  return { applyThreshold, planConnectedComponents, regionsGraph, runConnectedComponents } as const
}

export type Threshold = ReturnType<typeof useThreshold>
