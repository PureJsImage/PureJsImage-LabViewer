import { rpcRequest, type WorkerResponse } from '@pji-workbench/contracts'
import { encodeGsf } from 'purejsimage/scientific/readers/gsf'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ImagingWorkerHost } from '../src/index.js'
import { createFileContext, ReadAheadFileSource } from '../src/worker-host/file-source.js'

function payload<Kind extends Extract<WorkerResponse, { ok: true }>['kind']>(
  response: WorkerResponse,
  kind: Kind,
): Extract<WorkerResponse, { kind: Kind }>['payload'] {
  if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`)
  expect(response.kind).toBe(kind)
  return response.payload as Extract<WorkerResponse, { kind: Kind }>['payload']
}

afterEach(() => vi.restoreAllMocks())

describe('reads of local files', () => {
  it('draws a narrow tile of a large image with few file reads', async () => {
    const width = 2_048
    const height = 600
    const values = Float32Array.from({ length: width * height }, (_, index) => index)
    const file = new File([new Uint8Array(encodeGsf({ width, height, values }))], 'large.gsf')
    const host = new ImagingWorkerHost()
    const source = payload(
      (
        await host.handle(
          rpcRequest('open', 'source.open-local', {
            generation: 1,
            primaryId: 'file-0',
            files: [
              {
                id: 'file-0',
                name: file.name,
                size: file.size,
                type: file.type,
                lastModified: file.lastModified,
                blob: file,
              },
            ],
          }),
        )
      ).response,
      'source.opened',
    )
    const dataset = source.datasets[0]
    if (!dataset) throw new Error('No dataset')
    const handle = payload(
      (
        await host.handle(
          rpcRequest('dataset', 'dataset.open', {
            sourceId: source.sourceId,
            documentId: source.documentId,
            datasetId: dataset.id,
            generation: 1,
          }),
        )
      ).response,
      'dataset.opened',
    )
    const slice = vi.spyOn(Blob.prototype, 'slice')
    const region = { x: 512, y: 40, width: 512, height: 512 }
    const tile = payload(
      (
        await host.handle(
          rpcRequest('tile', 'tile.request', {
            tileId: 'tile',
            datasetHandleId: handle.handleId,
            generation: 1,
            displayAxes: ['x', 'y'],
            fixedIndices: [],
            resolutionLevel: 0,
            component: 0,
            mapping: { mode: 'linear', range: 'auto' },
            region,
            priority: 'visible',
          }),
        )
      ).response,
      'tile.ready',
    )
    expect(slice.mock.calls.length).toBeLessThan(40)
    for (const [x, y] of [
      [0, 0],
      [511, 0],
      [3, 31],
      [0, 32],
      [511, 511],
    ] as const)
      expect(tile.values[y * region.width + x]).toBe((region.y + y) * width + region.x + x)
    await host.dispose()
  })

  const bytes = Uint8Array.from({ length: 1_000_000 }, (_, index) => index % 251)
  const at = (offset: number, length: number) => [...bytes.subarray(offset, offset + length)]

  it('keeps reads that lie far apart small', async () => {
    const source = new ReadAheadFileSource(new File([bytes], 'planes.raw'))
    const slice = vi.spyOn(Blob.prototype, 'slice')
    for (let offset = 0; offset < bytes.length; offset += 100_000)
      expect([...(await source.read(offset, 2))]).toEqual(at(offset, 2))
    expect(slice.mock.calls.map(([start = 0, end = 0]) => end - start)).toEqual(Array(10).fill(2))
  })

  it('returns the same bytes as the file at every edge', async () => {
    const source = new ReadAheadFileSource(new File([bytes], 'rows.raw'))
    for (let offset = 0; offset < bytes.length; offset += 7_001)
      expect([...(await source.read(offset, 100))]).toEqual(at(offset, 100))
    expect([...(await source.read(999_950, 100))]).toEqual(at(999_950, 50))
    await expect(source.read(-1, 4)).rejects.toThrow()
  })

  it('reports an aborted read and can read the same place again', async () => {
    const source = new ReadAheadFileSource(new File([bytes], 'rows.raw'))
    await source.read(0, 100)
    await expect(source.read(200, 100, { signal: AbortSignal.abort() })).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect([...(await source.read(200, 100))]).toEqual(at(200, 100))
  })

  it('reads ahead in companion files and keeps the identity of the files', async () => {
    const header = new File(['header'], 'scan.hdr', { lastModified: 5 })
    const data = new File([bytes], 'scan.img', { lastModified: 6 })
    const context = createFileContext(header, { companions: [header, data] })
    const resource = await context.companions?.resolve({ kind: 'relative-name', name: 'scan.img' })
    if (!resource) throw new Error('No companion')
    expect(resource).toMatchObject({ id: 'scan.img', name: 'scan.img' })
    const slice = vi.spyOn(Blob.prototype, 'slice')
    for (let row = 0; row < 100; row++)
      expect([...(await resource.source.read(row * 2_000, 8))]).toEqual(at(row * 2_000, 8))
    expect(slice).toHaveBeenCalledTimes(2)
  })
})
