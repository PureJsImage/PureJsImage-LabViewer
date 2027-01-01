import type {
  CitedPlane,
  OpenedDatasetDescriptor,
  OpenedSourceDescriptor,
  PlaneSelection,
} from '@pji-workbench/contracts'

/** The cited plane in the words of the open image. */
export type PlaneTarget =
  /** Another image of the file, which has to be opened first. */
  | Readonly<{ kind: 'dataset'; datasetId: string }>
  | Readonly<{
      kind: 'plane'
      component: number
      displayAxes: PlaneSelection['displayAxes']
      fixedIndices: PlaneSelection['fixedIndices']
    }>

export function planeTarget(
  plane: CitedPlane,
  source: OpenedSourceDescriptor,
  opened: OpenedDatasetDescriptor,
): PlaneTarget | undefined {
  const datasetId = source.datasets[plane.dataset]?.id
  if (datasetId === undefined) return undefined
  if (datasetId !== opened.dataset.id) return { kind: 'dataset', datasetId }
  const { axes } = opened.dataset
  const [across, down] = plane.displayAxes.map((index) => axes[index]?.id)
  if (across === undefined || down === undefined) return undefined
  return {
    kind: 'plane',
    component: plane.component,
    displayAxes: [across, down],
    fixedIndices: plane.fixedIndices.flatMap(({ axis, index }) => {
      const axisId = axes[axis]?.id
      return axisId === undefined ? [] : [{ axisId, index }]
    }),
  }
}

export function isPlaneShown(
  target: PlaneTarget,
  selection: PlaneSelection,
  component: number,
): boolean {
  return (
    target.kind === 'plane' &&
    target.component === component &&
    target.displayAxes.every((id, index) => selection.displayAxes[index] === id) &&
    target.fixedIndices.every(
      ({ axisId, index }) =>
        selection.fixedIndices.find((fixed) => fixed.axisId === axisId)?.index === index,
    )
  )
}
