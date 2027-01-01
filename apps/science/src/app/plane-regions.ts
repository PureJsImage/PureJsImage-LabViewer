import type { OpenedDatasetDescriptor, PlaneSelection } from '@pji-workbench/contracts'
import type { ViewportRoi } from '../ScientificViewport.js'

export const PARTICLE_WHOLE_PLANE_ID = 'particle-whole-plane'

/** True when a region lies on the plane that a selection shows. */
export function matchesRoiPlane(roi: ViewportRoi, plane: PlaneSelection) {
  return (
    roi.axisIds.every((axis, i) => axis === plane.displayAxes[i]) &&
    roi.fixedIndices.length === plane.fixedIndices.length &&
    roi.fixedIndices.every(({ axisId, index }) =>
      plane.fixedIndices.some((f) => f.axisId === axisId && f.index === index),
    )
  )
}

/** The whole full image. An analysis reads that one, also while a smaller level is shown. */
export function wholePlaneRoi(
  opened: OpenedDatasetDescriptor,
  selection: PlaneSelection,
): ViewportRoi {
  const [horizontal, vertical] = selection.displayAxes.map(
    (axisId) => opened.dataset.axes.find(({ id }) => id === axisId)?.length,
  )
  if (horizontal === undefined || vertical === undefined)
    throw new Error('The active plane dimensions are unavailable.')
  return {
    schemaVersion: 1,
    id: PARTICLE_WHOLE_PLANE_ID,
    name: 'Whole active plane',
    axisIds: selection.displayAxes,
    fixedIndices: selection.fixedIndices,
    coordinateSpace: 'pixel',
    geometry: { kind: 'rectangle', x: 0, y: 0, width: horizontal, height: vertical },
    presentation: { style: { visible: false } },
  } as ViewportRoi
}
