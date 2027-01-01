import { StatusItem } from '@pji-workbench/ui'
import { calibrationLabel, sourceLocatorDetail } from '../features/source/source-model.js'
import type { Opening } from './useOpening.js'
import type { View } from './useView.js'

/** The line at the bottom edge. */
export function StatusBar({
  status,
  view,
}: {
  readonly status: Opening['status']
  readonly view: View
}) {
  const { activeCalibration, hasDataset, opened, source } = view
  return (
    <div aria-label="Workbench status" className="status-bar" role="status">
      <StatusItem label="Application status">
        <span className="status-dot" aria-hidden="true" />
        {status === 'opening' ? 'Opening' : status === 'crashed' ? 'Worker stopped' : 'Ready'}
      </StatusItem>
      <StatusItem label="Source">
        {source === undefined
          ? 'No source open'
          : `${source.source.name} · ${sourceLocatorDetail(source.source.kind)}`}
      </StatusItem>
      <span className="status-spacer" />
      {hasDataset ? (
        <StatusItem label="Calibration">
          {activeCalibration === undefined
            ? `${calibrationLabel(opened)} · file metadata`
            : `${activeCalibration.unitsPerPixel[0]} × ${activeCalibration.unitsPerPixel[1]} ${activeCalibration.unit}/px · project ${activeCalibration.source} override`}
        </StatusItem>
      ) : null}
      <StatusItem label="Privacy">Files stay on this device</StatusItem>
    </div>
  )
}
