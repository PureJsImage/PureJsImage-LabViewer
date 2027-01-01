import { describeFile } from '@pji-workbench/contracts'
import { StatusItem } from '@pji-workbench/ui'
import type { PaperView } from './center-slots.js'
import { mapText, pixelSizeText, printResolutionText, scaleText } from './open-file.js'
import type { Opening } from './useOpening.js'
import type { View } from './useView.js'

/** The line at the bottom edge: the place under the pointer, and the scale of the image. */
export function StatusBar({
  paper,
  status,
  view,
}: {
  readonly paper: PaperView | undefined
  readonly status: Opening['status']
  readonly view: View
}) {
  const {
    activeCalibration,
    analysisDataset,
    calibratedOpened,
    opened,
    pointerReadout,
    selection,
    source,
  } = view
  const dataset = analysisDataset?.descriptor ?? calibratedOpened?.dataset
  const displayAxes = selection?.displayAxes
  const dpi =
    analysisDataset !== undefined || !source || !opened || !selection
      ? undefined
      : describeFile(
          source,
          // The calibrated image has no print resolution any more.
          { dataset: opened.dataset, selection },
          activeCalibration?.axisIds,
        )?.pixelSize?.dpi
  const state =
    status === 'opening'
      ? 'Opening…'
      : status === 'crashed'
        ? 'The imaging Worker stopped'
        : paper === undefined && dataset === undefined
          ? 'No file open'
          : undefined
  return (
    <footer className="status-bar">
      {paper === undefined ? (
        <span
          className="status-bar__pointer status-bar__pointer--image"
          data-testid="pointer-readout"
          ref={pointerReadout}
        />
      ) : (
        <span className="status-bar__pointer">{paper.status}</span>
      )}
      <div aria-label="Workbench status" className="status-bar__state" role="status">
        {state === undefined ? null : <StatusItem label="State">{state}</StatusItem>}
        <span className="bar-space" />
        {paper?.credit === undefined ? null : (
          <StatusItem label="Credit">{paper.credit}</StatusItem>
        )}
        {paper !== undefined || dataset === undefined || displayAxes === undefined ? null : (
          <StatusItem label="Scale">
            {dpi === undefined
              ? scaleText(
                  pixelSizeText(dataset.axes, displayAxes),
                  analysisDataset === undefined ? 'file' : 'result',
                  activeCalibration,
                  mapText(dataset),
                )
              : printResolutionText(dpi)}
          </StatusItem>
        )}
        <StatusItem label="Privacy">Files stay on this device</StatusItem>
      </div>
    </footer>
  )
}
