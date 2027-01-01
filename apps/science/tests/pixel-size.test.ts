import { connectedComponentsGraph } from '@pji-workbench/domain-science'
import { ImagingWorkerClient, ImagingWorkerHost } from '@pji-workbench/imaging'
import { afterAll, describe, expect, it } from 'vitest'
import { grayTiff, HostWorker } from '../../../packages/imaging/tests/open-files.js'
import { calibrationLabel } from '../src/features/source/source-model.js'

const client = new ImagingWorkerClient(
  () => new HostWorker(new ImagingWorkerHost()) as unknown as Worker,
)
afterAll(() => client.dispose())

/** Measures the one bright region of the picture, with the size that a person set, if any. */
async function measuredRegion(file: File, pixelSize?: { size: number; unit: string }) {
  const source = await client.openLocal([file], file, 1)
  const opened = await client.openDataset(source.documentId, source.datasets[0]?.id ?? '', 1)
  const { resultHandleId, outputs } = await client.executeAnalysis({
    datasetHandleId: opened.handleId,
    generation: 1,
    graph: connectedComponentsGraph({
      selection: opened.selection,
      component: 0,
      mode: 'greater-than',
      threshold: -1,
      connectivity: 4,
    }) as never,
    ...(pixelSize === undefined
      ? {}
      : {
          calibration: {
            axisIds: opened.selection.displayAxes,
            unitsPerPixel: [pixelSize.size, pixelSize.size] as const,
            unit: pixelSize.unit,
          },
        }),
  })
  const table = outputs.find(({ kind, name }) => kind === 'result' && name === 'objects')
  const { columns } = await client.requestAnalysisTablePage({
    datasetHandleId: opened.handleId,
    generation: 1,
    resultHandleId,
    output: table?.name ?? '',
    offset: 0,
    limit: 10,
  })
  return {
    label: calibrationLabel(opened),
    units: columns.flatMap(({ name, unit }) =>
      /[Aa]rea|erimeter/.test(name) ? [[name, unit]] : [],
    ),
  }
}

describe('the size of a pixel', () => {
  it('is never a resolution for printing', async () => {
    expect(await measuredRegion(grayTiff(271, 2))).toEqual({
      label: 'Print resolution 271 dpi',
      units: [['pixelArea', 'pixel²']],
    })
  })

  it('comes from the tags of a detector or from a person', async () => {
    expect(await measuredRegion(grayTiff(100, 3))).toEqual({
      label: '100 µm/px',
      units: [
        ['pixelArea', 'pixel²'],
        ['physicalArea', 'µm²'],
      ],
    })
    expect((await measuredRegion(grayTiff(271, 2), { size: 20, unit: 'nm' })).units).toEqual([
      ['pixelArea', 'pixel²'],
      ['physicalArea', 'nm²'],
    ])
  })
})
