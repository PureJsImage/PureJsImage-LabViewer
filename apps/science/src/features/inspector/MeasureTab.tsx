import type { OpenedDatasetDescriptor } from '@pji-workbench/contracts'
import { RoiInspector } from '@pji-workbench/domain-science'
import { Button } from '@pji-workbench/ui'
import type { AnalysisSession } from '../../app/useAnalysisSession.js'
import type { Measurements } from '../../app/useMeasurements.js'
import type { View } from '../../app/useView.js'
import type { WorkspaceHistoryControls } from '../project/useWorkspaceHistory.js'
/** The ROI tab: drawing regions, their numbers, and the scale of the image. */
export function MeasureTab({
  history,
  measurements,
  opened,
  session,
  view,
}: {
  readonly history: WorkspaceHistoryControls
  readonly measurements: Measurements
  readonly opened: OpenedDatasetDescriptor
  readonly session: AnalysisSession
  readonly view: View
}) {
  const { applyProjectMutation, historyState } = history
  const workspace = historyState.snapshot
  const {
    createRoi,
    deleteRoi,
    measureSelectedRoi,
    planeRois,
    roiTool,
    selectedOnPlane,
    selectedRegion,
    selectRoi,
    setRoiTool,
    updateRoi,
  } = measurements
  const { analysisState } = session
  const { activeCalibration, calibratedOpened, selection } = view
  return (
    <>
      {selectedRegion &&
      !selectedOnPlane &&
      selection &&
      selectedRegion.coordinateSpace === 'pixel' &&
      selectedRegion.axisIds.every((id, i) => selection.displayAxes[i] === id) ? (
        <div className="panel-note">
          <p>{selectedRegion.name ?? 'Selected ROI'} belongs to a different slice.</p>
          <Button
            disabled={analysisState.busy}
            onClick={() => void createRoi(selectedRegion.geometry, selectedRegion.name)}
          >
            Copy ROI to this slice
          </Button>
        </div>
      ) : null}
      <RoiInspector
        analysisBusy={analysisState.busy}
        {...(analysisState.message === undefined ? {} : { analysisMessage: analysisState.message })}
        {...(activeCalibration === undefined ? {} : { calibration: activeCalibration })}
        onCalibration={(calibration) => {
          const datasetReferenceId = workspace.active?.datasetReferenceId
          if (datasetReferenceId === undefined) return
          applyProjectMutation(
            calibration === undefined
              ? { kind: 'calibration.remove', datasetReferenceId }
              : { kind: 'calibration.set', calibration: { ...calibration, datasetReferenceId } },
          )
        }}
        onDelete={deleteRoi}
        onMeasure={measureSelectedRoi}
        onRename={(roi, name) => {
          void updateRoi({ ...roi, name: name.trim() || roi.id })
        }}
        onSelect={selectRoi}
        onTool={setRoiTool}
        onVisibility={(roi, visible) => {
          void updateRoi({
            ...roi,
            presentation: {
              ...roi.presentation,
              style: { ...roi.presentation?.style, visible },
            },
          })
        }}
        opened={calibratedOpened ?? opened}
        rois={planeRois}
        {...(selectedOnPlane === undefined ? {} : { selectedRoiId: selectedOnPlane.id })}
        tool={roiTool}
      />
    </>
  )
}
