import {
  type CiteAnswer,
  type CiteRequest,
  EVIDENCE_SCHEMA_VERSION,
  type RpcJsonObject,
} from '@pji-workbench/contracts'
import {
  appendDatasetAnalysisGraph,
  regionGraph,
  statisticsGraph,
  thresholdGraph,
} from '@pji-workbench/domain-science'
import { ImagingWorkerClient, ImagingWorkerHost } from '@pji-workbench/imaging'
import { EvidenceWorkerHost } from '@pji-workbench/imaging/evidence'
import type { AnalysisGraph, RoiV1 } from '@pji-workbench/materials-analysis'
import { expect, it } from 'vitest'

import { scaledCube } from '../../../packages/imaging/tests/evidence-files.js'
import { HostWorker } from '../../../packages/imaging/tests/open-files.js'
import { regionValue } from '../src/features/measure/region-values.js'

// ISIS has one marker for an empty pixel and four more for pixels outside of the range.
const EMPTY = -32_768
const TOO_LOW = -32_767

type RegionGeometry = RoiV1['geometry']
type Made = Readonly<{ graph: AnalysisGraph; output: string }>

async function open(bytes: Uint8Array<ArrayBuffer>) {
  const client = new ImagingWorkerClient(
    () => new HostWorker(new ImagingWorkerHost()) as unknown as Worker,
  )
  const file = new File([bytes], 'counts.cub')
  const source = await client.openLocal([file], file, 1)
  const opened = await client.openDataset(source.documentId, source.datasets[0]?.id ?? '', 1)
  const { displayAxes, fixedIndices } = opened.selection
  const place = { datasetHandleId: opened.handleId, generation: 1 }
  const plane = { displayAxes, fixedIndices }
  return {
    opened,
    async tile() {
      const tile = await client.requestTile({
        ...place,
        ...plane,
        tileId: 'all',
        resolutionLevel: 0,
        component: 0,
        mapping: { mode: 'linear', range: 'auto' },
        region: { x: 0, y: 0, width: 6, height: 5 },
        priority: 'visible',
      })
      return { ...tile, values: [...tile.values] }
    },
    async numbers(geometry: RegionGeometry, made?: Made) {
      const numbers = regionGraph(opened.selection, 0)
      const graph =
        made === undefined ? numbers : appendDatasetAnalysisGraph(made.graph, numbers, made.output)
      const roi: RoiV1 = {
        schemaVersion: 1,
        id: 'region',
        axisIds: displayAxes,
        fixedIndices,
        coordinateSpace: 'pixel',
        geometry,
      }
      return regionValue(
        await client.executeAnalysis({
          ...place,
          graph: graph as unknown as RpcJsonObject,
          roi: roi as unknown as RpcJsonObject,
        }),
      )
    },
    async statistics(region: { x: number; y: number; width: number; height: number }) {
      const { outputs } = await client.executeAnalysis({
        ...place,
        graph: statisticsGraph(opened.selection, 0),
        roi: {
          schemaVersion: 1,
          id: 'region',
          axisIds: displayAxes,
          fixedIndices,
          coordinateSpace: 'pixel',
          geometry: { kind: 'rectangle', ...region },
        },
      })
      const [statistics] = outputs
      if (statistics?.kind !== 'result') throw new Error('There is no result')
      return statistics.summary.preview as Record<string, { preview: unknown }>
    },
    async cite(region: { x: number; y: number; width: number; height: number }, shown: number) {
      const payload: CiteRequest = {
        kind: 'data',
        file: { name: file.name, blob: file },
        place: {
          dataset: 0,
          axes: opened.dataset.axes.map(({ id, length }) => ({ id, length })),
          components: 1,
          ...plane,
          component: 0,
          region,
          measure: region.width * region.height === 1 ? 'sample' : 'mean',
          shown,
        },
      }
      const { response } = await new EvidenceWorkerHost().handle({
        schemaVersion: EVIDENCE_SCHEMA_VERSION,
        requestId: 'cite',
        kind: 'cite',
        payload,
      })
      if (!response.ok || response.kind !== 'cite') throw new Error('There is no citation')
      return response.payload as CiteAnswer
    },
  }
}

it('gives the value of a count with a scale for a point, a region and a citation', async () => {
  const { opened, tile, statistics, cite } = await open(scaledCube())
  expect(opened.dataset.components).toMatchObject([{ storedCounts: { scale: 0.5, offset: 10 } }])

  const image = await tile()
  expect(image.values.slice(0, 8)).toEqual([10, 10.5, 11, 11.5, 12, 12.5, 13, 13.5])
  expect(image.range).toMatchObject({ minimum: 10, maximum: 24.5 })

  const region = { x: 1, y: 1, width: 2, height: 3 }
  expect(await statistics(region)).toMatchObject({
    mean: { preview: 16.75 },
    minimum: { preview: 13.5 },
    maximum: { preview: 20 },
  })
  for (const [place, shown] of [
    [region, 16.75],
    [{ x: 1, y: 1, width: 1, height: 1 }, 13.5],
  ] as const) {
    const answer = await cite(place, shown)
    expect(answer.citation?.['picture']).not.toHaveProperty('stored')
    expect(answer.check).toMatchObject({ verdict: 'yes', present: { value: shown } })
  }
})

it('leaves out each marker for a missing sample, and not only the first one', async () => {
  const { tile, statistics, cite } = await open(scaledCube(EMPTY, TOO_LOW))
  const image = await tile()
  expect(image.values.slice(0, 3)).toEqual([Number.NaN, Number.NaN, 11])
  expect(image.range).toMatchObject({ minimum: 11, maximum: 24.5 })

  const row = { x: 0, y: 0, width: 6, height: 1 }
  expect(await statistics(row)).toMatchObject({
    mean: { preview: 11.75 },
    finiteCount: { preview: 4 },
    invalidCount: { preview: 2 },
  })
  expect((await cite(row, 11.75)).check).toMatchObject({
    verdict: 'yes',
    present: { samples: { valid: 4, missing: 2 } },
  })
})

it('reads the numbers of an area in the file and in the result of an analysis', async () => {
  const { numbers } = await open(scaledCube(EMPTY, TOO_LOW))
  const row = { kind: 'rectangle', x: 0, y: 0, width: 6, height: 1 } as const
  expect(await numbers(row)).toMatchObject({
    samples: 4,
    missing: 2,
    value: 11.75,
    minimum: 11,
    maximum: 12.5,
  })
  expect(await numbers({ ...row, width: 2 })).toEqual({ samples: 0, missing: 2 })
  expect(
    await numbers({ kind: 'ellipse', center: { x: 3, y: 2.5 }, radiusX: 1, radiusY: 1 }),
  ).toMatchObject({ samples: 2, missing: 0 })

  // The result holds 1 where the comparison is true, so the mean is a share.
  const plane = { ...row, height: 5 }
  const share = async (mode: Parameters<typeof thresholdGraph>[0]['mode']) => {
    const graph = thresholdGraph({ component: 0, threshold: 13, mode })
    const { value = Number.NaN, samples } = await numbers(plane, { graph, output: 'mask' })
    return Math.round(value * samples)
  }
  expect(await share('greater-than')).toBe(23)
  expect(await share('greater-than-or-equal')).toBe(24)
  expect(await share('less-than')).toBe(4)
  expect(await share('less-than-or-equal')).toBe(5)
})
