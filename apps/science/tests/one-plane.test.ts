import { readFile } from 'node:fs/promises'
import type { PlaneSelection, RpcJsonObject } from '@pji-workbench/contracts'
import {
  DEFAULT_PARTICLE_WORKFLOW,
  DEFAULT_SURFACE_WORKSPACE,
  particleAnalysisGraph,
  surfaceWorkflowGraph,
} from '@pji-workbench/domain-science'
import { ImagingWorkerClient, ImagingWorkerHost } from '@pji-workbench/imaging'
import { createMaterialsAnalysisExtension } from '@pji-workbench/materials-analysis'
import { describe, expect, it } from 'vitest'
import { HostWorker } from '../../../packages/imaging/tests/open-files.js'
import { wholePlaneRoi } from '../src/app/plane-regions.js'

const MAP = {
  path: 'packages/imaging/tests/fixtures/lat-lon.nc',
  datasetId: '/temp',
  planes: [],
} as const
const STACK = {
  path: 'apps/science/public/examples/corpus/titan-ch3cn.fits',
  datasetId: undefined,
  planes: [8],
} as const

async function run(
  { datasetId, path, planes }: typeof MAP | typeof STACK,
  graphFor: (selection: PlaneSelection) => unknown,
) {
  const client = new ImagingWorkerClient(
    () =>
      new HostWorker(
        new ImagingWorkerHost({ analysisExtensions: [createMaterialsAnalysisExtension()] }),
      ) as unknown as Worker,
  )
  const bytes = await readFile(new URL(`../../../${path}`, import.meta.url))
  const file = new File([new Uint8Array(bytes)], path)
  const source = await client.openLocal([file], file, 1)
  const first = datasetId ?? source.datasets[0]?.id ?? ''
  const opened = await client.openDataset(source.documentId, first, 1)
  const selection = {
    ...opened.selection,
    fixedIndices: opened.selection.fixedIndices.map(({ axisId }, index) => ({
      axisId,
      index: planes[index] ?? 0,
    })),
  }
  const handle = { datasetHandleId: opened.handleId, generation: 1 }
  const execution = await client.executeAnalysis({
    ...handle,
    graph: graphFor(selection) as RpcJsonObject,
    roi: wholePlaneRoi(opened, selection) as unknown as RpcJsonObject,
  })
  return { client, execution, handle }
}

/** The connected samples above a limit, without any other step. */
async function particles(file: typeof MAP | typeof STACK, lower: number) {
  const { client, execution, handle } = await run(file, (selection) =>
    particleAnalysisGraph({
      ...DEFAULT_PARTICLE_WORKFLOW,
      selection,
      thresholdMethod: 'manual',
      lower,
      upper: 1e6,
      openRadius: 0,
      fillHoles: false,
      minimumObjectPixels: 1,
      edgePolicy: 'include',
    }),
  )
  const table = await client.requestAnalysisTablePage({
    ...handle,
    resultHandleId: execution.resultHandleId,
    output: 'objects',
    offset: 0,
    limit: 10,
  })
  client.dispose()
  const column = (name: string) => table.columns.find((entry) => entry.name === name)?.values[0]
  return {
    count: table.totalRows,
    pixels: column('pixelArea'),
    x: column('centroidX'),
    y: column('centroidY'),
    mean: column('intensityMean'),
  }
}

// The expected numbers come from numpy and scipy, with netCDF4 and astropy for the files.
describe('an analysis of one plane', () => {
  it('counts particles on a map with latitude before longitude', async () => {
    const map = await particles(MAP, 301)
    expect(map).toMatchObject({ count: 1, pixels: 13 })
    expect(map.x).toBeCloseTo(35 / 13, 10)
    expect(map.y).toBeCloseTo(31 / 13, 10)
  })

  it('counts particles on a plane of a stack', async () => {
    const plane = await particles(STACK, 0.3)
    expect(plane).toMatchObject({ count: 1, pixels: 612 })
    expect(plane.x).toBeCloseTo(22.844771241830067, 10)
    expect(plane.y).toBeCloseTo(27.302287581699346, 10)
    expect(plane.mean).toBeCloseTo(0.3503719479624742, 8)
  })

  it('measures the roughness of a plane of a stack', async () => {
    const { client, execution } = await run(STACK, (selection) =>
      surfaceWorkflowGraph({
        ...DEFAULT_SURFACE_WORKSPACE,
        selection,
        component: 0,
        profileX1: 50,
        profileY1: 50,
      }),
    )
    client.dispose()
    const roughness = execution.outputs.find(({ name }) => name === 'roughness')
    expect(roughness?.summary).toMatchObject({
      metadata: { count: 2601 },
      preview: {
        Ra: { preview: expect.closeTo(0.1272332017386569, 7) },
        Rq: { preview: expect.closeTo(0.13923527151888804, 7) },
        Rz: { preview: expect.closeTo(0.47334034653842005, 7) },
      },
    })
  })
})
