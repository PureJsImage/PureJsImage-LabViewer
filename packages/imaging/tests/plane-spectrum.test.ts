import { MAX_SPECTRUM_PLANES, rpcRequest, type SeriesReadRequest } from '@pji-workbench/contracts'
import type {
  NormalizedScientificPlaneReadRequest,
  ScientificDocument,
} from 'purejsimage/scientific'
import { normalizeScientificDatasetDescriptor } from 'purejsimage/scientific'
import { describe, expect, it } from 'vitest'

import { ImagingWorkerClient, ImagingWorkerHost } from '../src/index.js'
import { readDatasetSeries } from '../src/worker-host/series-preview.js'
import { enviFiles, HostWorker } from './open-files.js'

type PlaneRead = Pick<
  NormalizedScientificPlaneReadRequest,
  'displayAxes' | 'fixedIndices' | 'x' | 'y' | 'width' | 'height'
>

/** A dataset without series reads. A sample is 1000 * third axis + 10 * y + x, minus 1 is missing. */
function stack(
  options: {
    planes?: number
    pairs?: readonly (readonly [string, string])[]
    onRead?: (read: PlaneRead) => void
  } = {},
) {
  const reads: PlaneRead[] = []
  const lengths = { x: 4, y: 3, band: options.planes ?? 6 }
  const descriptor = normalizeScientificDatasetDescriptor({
    schemaVersion: 1,
    sampleType: 'float32',
    axes: [
      { id: 'x', kind: 'space', length: lengths.x, coordinates: { type: 'index' } },
      { id: 'y', kind: 'space', length: lengths.y, coordinates: { type: 'index' } },
      {
        id: 'band',
        kind: 'spectral',
        length: lengths.band,
        unit: 'nm',
        coordinates: { type: 'linear', origin: 400, step: 10 },
      },
    ],
    components: [
      { id: 'real', kind: 'scalar' },
      { id: 'value', kind: 'scalar', unit: 'K' },
    ],
    noDataValue: 2_012,
    capabilities: {
      regionReads: true,
      resolutionLevels: false,
      planeReads: { kind: 'ordered-axis-pairs', pairs: options.pairs ?? [['x', 'y']] },
    },
  })
  const reader = { id: 'fixture', version: '1' }
  const document: ScientificDocument = {
    reader,
    format: 'test',
    metadata: {},
    datasets: [
      {
        id: 'cube',
        descriptor,
        identity: { kind: 'scientific-dataset', reader, datasetId: 'cube', resources: [] },
      },
    ],
    async openDataset() {
      return {
        descriptor,
        async *readPlane(request) {
          const { displayAxes, fixedIndices, x = 0, y = 0, width = 1, height = 1 } = request
          const read = { displayAxes, fixedIndices, x, y, width, height }
          reads.push(read)
          options.onRead?.(read)
          // One block for each row, with two components for each pixel.
          for (let row = 0; row < height; row++) {
            const data = new DataView(new ArrayBuffer(width * 8))
            for (let column = 0; column < width; column++) {
              const at = new Map(fixedIndices.map((fixed) => [fixed.axisId, fixed.index]))
              at.set(displayAxes[0], x + column).set(displayAxes[1], y + row)
              const value =
                1000 * (at.get('band') ?? 0) + 10 * (at.get('y') ?? 0) + (at.get('x') ?? 0)
              data.setFloat32(column * 8, -1)
              data.setFloat32(column * 8 + 4, value)
            }
            yield {
              x,
              y: y + row,
              width,
              height: 1,
              stride: width * 8,
              format: { sampleType: 'float32', channels: 2, planar: false },
              data: new Uint8Array(data.buffer),
            }
          }
        },
      }
    },
  }
  return { document, reads }
}
const request = {
  datasetId: 'cube',
  component: 1,
  axisId: 'band',
  start: 0,
  fixedIndices: [
    { axisId: 'x', index: 2 },
    { axisId: 'y', index: 1 },
  ],
}
const never = new AbortController().signal

describe('a spectrum from a reader without series reads', () => {
  it('reads one pixel from each plane in the order of the planes', async () => {
    const { document, reads } = stack()
    const spectrum = await readDatasetSeries(document, request, never)
    expect([...spectrum.x]).toEqual([400, 410, 420, 430, 440, 450])
    expect([...spectrum.y]).toEqual([12, 1012, Number.NaN, 3012, 4012, 5012])
    expect(spectrum).toMatchObject({ length: 6, xUnit: 'nm', yName: 'value', yUnit: 'K' })
    expect(reads).toEqual(
      Array.from({ length: 6 }, (_, index) => ({
        displayAxes: ['x', 'y'],
        fixedIndices: [{ axisId: 'band', index }],
        x: 2,
        y: 1,
        width: 1,
        height: 1,
      })),
    )
  })

  it.each([
    ['a row', [['band', 'x']] as const, { x: 1, y: 2, width: 5, height: 1 }],
    ['a column', [['x', 'band']] as const, { x: 2, y: 1, width: 1, height: 5 }],
  ])(
    'reads the whole spectrum as %s when the axis is a side of a plane',
    async (_, pairs, region) => {
      const { document, reads } = stack({ pairs })
      const spectrum = await readDatasetSeries(document, { ...request, start: 1 }, never)
      expect([...spectrum.y]).toEqual([1012, Number.NaN, 3012, 4012, 5012])
      expect(reads).toEqual([
        { displayAxes: pairs[0], fixedIndices: [{ axisId: 'y', index: 1 }], ...region },
      ])
    },
  )

  it('answers with a part when the time is over, and continues where it stopped', async () => {
    const { document, reads } = stack()
    const first = await readDatasetSeries(document, request, never, 0)
    expect([...first.y]).toEqual([12])
    expect([...first.x]).toEqual([400])
    expect(first.length).toBe(6)
    const second = await readDatasetSeries(document, { ...request, start: 1 }, never, 0)
    expect([...second.y]).toEqual([1012])
    expect(reads).toHaveLength(2)
  })

  it('stops after the plane where it was cancelled', async () => {
    const abort = new AbortController()
    const { document, reads } = stack({
      onRead: ({ fixedIndices }) => {
        if (fixedIndices[0]?.index === 2) abort.abort()
      },
    })
    await expect(readDatasetSeries(document, request, abort.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(reads).toHaveLength(3)
  })

  it('refuses a place outside the image and more planes than the limit', async () => {
    const { document, reads } = stack()
    for (const fixedIndices of [
      [],
      [{ axisId: 'x', index: 2 }],
      [
        { axisId: 'x', index: 4 },
        { axisId: 'y', index: 1 },
      ],
      [...request.fixedIndices, { axisId: 'x', index: 1 }],
    ])
      await expect(
        readDatasetSeries(document, { ...request, fixedIndices }, never),
      ).rejects.toThrow()
    const deep = stack({ planes: MAX_SPECTRUM_PLANES + 1 })
    await expect(readDatasetSeries(deep.document, request, never)).rejects.toThrow()
    expect([...reads, ...deep.reads]).toEqual([])
  })
})

describe('a spectrum through the client', () => {
  it('reads an ENVI cube with progress and can be cancelled', async () => {
    const host = new ImagingWorkerHost()
    const client = new ImagingWorkerClient(() => new HostWorker(host) as unknown as Worker)
    const [header, data] = enviFiles({ width: 3, height: 2, bands: 5 })
    const source = await client.openLocal([header, data], header, 1)
    const series: SeriesReadRequest = {
      sourceId: source.sourceId,
      documentId: source.documentId,
      generation: 1,
      datasetId: source.datasets[0]?.id ?? '',
      axisId: 'channel',
      component: 0,
      start: 0,
      fixedIndices: [
        { axisId: 'x', index: 2 },
        { axisId: 'y', index: 1 },
      ],
    }
    const progress: [number, number][] = []
    const spectrum = await client.readSeries(series, undefined, (done, total) =>
      progress.push([done, total]),
    )
    expect([...spectrum.y]).toEqual([12, 1012, 2012, 3012, 4012])
    expect([...spectrum.x]).toEqual([400, 410, 420, 430, 440])
    expect(progress.at(-1)).toEqual([5, 5])
    await expect(client.readSeries(series, AbortSignal.abort())).rejects.toThrow()
    expect(host.diagnostics().aggregate).toMatchObject({ openDatasets: 0, pendingRequests: 0 })
    client.dispose()
  })

  it('puts the parts of a slow spectrum together in the order of the planes', async () => {
    const parts: SeriesReadRequest[] = []
    const worker = new (class extends EventTarget {
      postMessage({ requestId, payload }: { requestId: string; payload: SeriesReadRequest }) {
        parts.push(payload)
        const size = Math.min(2, 5 - payload.start)
        const values = Array.from({ length: size }, (_, i) => payload.start + i)
        queueMicrotask(() =>
          this.dispatchEvent(
            new MessageEvent('message', {
              data: {
                requestId,
                ok: true,
                kind: 'series.ready',
                payload: {
                  name: 'cube',
                  length: 5,
                  x: Float64Array.from(values),
                  y: Float64Array.from(values, (value) => value * 10),
                },
              },
            }),
          ),
        )
      }
    })()
    const client = new ImagingWorkerClient(() => worker as unknown as Worker)
    const progress: number[] = []
    const series = rpcRequest('unused', 'series.read', {
      ...request,
      sourceId: 'source' as SeriesReadRequest['sourceId'],
      documentId: 'document' as SeriesReadRequest['documentId'],
      generation: 1,
    }).payload
    const spectrum = await client.readSeries(series, undefined, (done) => progress.push(done))
    expect([...spectrum.x]).toEqual([0, 1, 2, 3, 4])
    expect([...spectrum.y]).toEqual([0, 10, 20, 30, 40])
    expect(progress).toEqual([2, 4, 5])
    expect(parts.map(({ start }) => start)).toEqual([0, 2, 4])

    parts.length = 0
    const abort = new AbortController()
    const cancelled = client.readSeries(series, abort.signal, () => abort.abort())
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
    expect(parts.filter((part) => 'start' in part)).toHaveLength(1)
  })
})
