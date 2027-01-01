import type { NormalizedScientificDatasetDescriptor } from 'purejsimage/scientific'

type Axes = Pick<NormalizedScientificDatasetDescriptor, 'axes'>

/**
 * Regions have the two axes of their plane, across first. The source can have them in another
 * order, as a map with latitude before longitude, and more of them, as a stack.
 */
export function regionsFitSource(regions: Axes, source: Axes): boolean {
  return regions.axes.every(({ id, length }) =>
    source.axes.some((axis) => axis.id === id && axis.length === length),
  )
}

/** The places in a stack that a dataset knows. One made from a single plane knows none. */
export function indicesOf<Index extends Readonly<{ axisId: string }>>(
  dataset: Axes,
  fixedIndices: readonly Index[],
): readonly Index[] {
  return fixedIndices.filter(({ axisId }) => dataset.axes.some(({ id }) => id === axisId))
}
