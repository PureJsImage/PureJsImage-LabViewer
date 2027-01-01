import type { OpenedDatasetDescriptor, OpenedSourceDescriptor } from '@pji-workbench/contracts'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import type { ExampleViewV1 } from '@pji-workbench/test-corpus'

interface OpenedExample {
  readonly source: OpenedSourceDescriptor
  readonly dataset: OpenedDatasetDescriptor
}

/**
 * A stack opens at the plane that its card is about, so its first plane is never shown. The image
 * before is closed by now. Waiting here would let an older example take the place of a newer file.
 */
export function atPlane(
  client: Pick<ImagingWorkerClient, 'setPlane'>,
  opened: OpenedExample,
  view: ExampleViewV1 | undefined,
): OpenedExample {
  const { dataset, source } = opened
  const [fixed, ...others] = dataset.selection.fixedIndices
  const length = dataset.dataset.axes.find(({ id }) => id === fixed?.axisId)?.length ?? 0
  if (fixed === undefined || view?.plane === undefined || view.plane >= length) return opened
  const selection = {
    ...dataset.selection,
    fixedIndices: [{ ...fixed, index: view.plane }, ...others],
  }
  // The plane exists, so this fails only when the next file has closed the example already.
  client.setPlane(dataset.handleId, dataset.generation, selection).catch(() => undefined)
  return { source, dataset: { ...dataset, selection } }
}
