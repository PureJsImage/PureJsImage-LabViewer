import { createHash } from 'node:crypto'
import { rpcRequest } from '@pji-workbench/contracts'
import { encodeGsf } from 'purejsimage/scientific/readers/gsf'
import { afterEach, describe, expect, it } from 'vitest'

import { ImagingWorkerClient, ImagingWorkerHost } from '../src/index.js'
import { enviFiles, HostWorker, openRequest } from './open-files.js'

const gsf = (name: string, width = 64) =>
  new File(
    [
      new Uint8Array(
        encodeGsf({
          width,
          height: 8,
          values: Float32Array.from({ length: width * 8 }, (_, i) => i),
        }),
      ),
    ],
    name,
  )
const trace = `#FORMAT      : EMSA/MAS Spectral Data File
#VERSION     : 1.0
#TITLE       : Spectrum
#NPOINTS     : 4
#NCOLUMNS    : 1
#XUNITS      : eV
#YUNITS      : counts
#DATATYPE    : Y
#XPERCHAN    : 1
#OFFSET      : 0
#SPECTRUM    : Spectral Data Starts Here
1, 2, 3, 4
#ENDOFDATA   : End of Data
`

const open: ImagingWorkerClient[] = []
afterEach(() => {
  for (const client of open.splice(0)) client.dispose()
})

/** The Science client with an image on the screen and one tile of it in the cache. */
async function withOpenDocument() {
  const host = new ImagingWorkerHost()
  const worker = new HostWorker(host)
  const client = new ImagingWorkerClient({
    sourcePolicy: 'replace-one',
    workerFactory: () => worker as unknown as Worker,
  })
  open.push(client)
  const file = gsf('first.gsf')
  const source = await client.openLocal([file], file, 1)
  const dataset = await client.openDataset(source.documentId, source.datasets[0]?.id ?? '', 1)
  const tile = (tileId: string) =>
    client.requestTile({
      tileId: tileId as Parameters<typeof client.requestTile>[0]['tileId'],
      datasetHandleId: dataset.handleId,
      generation: 1,
      displayAxes: ['x', 'y'],
      fixedIndices: [],
      resolutionLevel: 0,
      component: 0,
      mapping: { mode: 'linear', range: 'auto' },
      region: { x: 0, y: 0, width: 8, height: 8 },
      priority: 'visible',
    })
  await tile('before')
  const before = host.diagnostics()
  const expectOnlyFirst = async () => {
    const after = host.diagnostics()
    expect(after.sources).toEqual(before.sources)
    expect(after.aggregate).toEqual(before.aggregate)
    expect((await tile('after')).values[9]).toBe(65)
  }
  return { host, worker, client, source, expectOnlyFirst }
}

describe('an open that fails or is cancelled', () => {
  it('keeps the document when the file cannot be opened', async () => {
    const { client, expectOnlyFirst } = await withOpenDocument()
    const [header] = enviFiles({ width: 3, height: 2, bands: 5 })
    await expect(client.openLocal([header], header, 2)).rejects.toThrow(/companion/)
    await expectOnlyFirst()
  })

  it('keeps the document until a dataset of the next one is open', async () => {
    const { host, client, source, expectOnlyFirst } = await withOpenDocument()
    const file = gsf('second.gsf')
    const second = await client.openLocal([file], file, 2)
    expect(host.diagnostics().sources.map(({ id }) => id)).toContain(source.sourceId)
    await expect(client.openDataset(second.documentId, 'missing', 2)).rejects.toThrow()
    await expectOnlyFirst()

    const third = await client.openLocal([file], file, 3)
    await client.openDataset(third.documentId, third.datasets[0]?.id ?? '', 3)
    // The image is there before the Worker has closed the one before.
    await expect
      .poll(() => host.diagnostics().sources.map(({ id }) => id))
      .toEqual([third.sourceId])
    expect(host.diagnostics().aggregate.openDatasets).toBe(1)
  })

  it('leaves only the last one of several files that were opened and not shown', async () => {
    const { host, client, source } = await withOpenDocument()
    const file = gsf('next.gsf')
    await client.openLocal([file], file, 2)
    const last = await client.openLocal([file], file, 3)
    expect(host.diagnostics().sources.map(({ id }) => id)).toEqual([source.sourceId, last.sourceId])
  })

  it.each(['source.opened', 'dataset.opened'] as const)(
    'keeps the document when the cancel comes together with %s',
    async (kind) => {
      const { worker, client, expectOnlyFirst } = await withOpenDocument()
      const abort = new AbortController()
      worker.beforeAnswer = (answer) => {
        if (answer === kind) abort.abort()
      }
      const file = gsf('second.gsf')
      const opening = async () => {
        const next = await client.openLocal([file], file, 2, abort.signal)
        await client.openDataset(next.documentId, next.datasets[0]?.id ?? '', 2, abort.signal)
      }
      await expect(opening()).rejects.toMatchObject({ name: 'AbortError' })
      await expectOnlyFirst()
    },
  )

  it('closes a late spectrum that nobody waits for', async () => {
    const { worker, client, expectOnlyFirst } = await withOpenDocument()
    const abort = new AbortController()
    worker.beforeAnswer = (answer) => {
      if (answer === 'source.opened') abort.abort()
    }
    const file = new File([trace], 'trace.msa')
    await expect(
      client.openLocal([file], file, 2, abort.signal, undefined, 'paged'),
    ).rejects.toMatchObject({ name: 'AbortError' })
    await expectOnlyFirst()
  })

  it('releases a bundled file that has no image', async () => {
    const bytes = new TextEncoder().encode(trace)
    const host = new ImagingWorkerHost({
      baseUrl: 'https://lab.example/',
      fetch: async () => new Response(bytes),
    })
    const { response } = await host.handle(
      rpcRequest('open', 'source.open-bundled', {
        generation: 1,
        path: 'examples/trace.msa',
        name: 'trace.msa',
        size: bytes.byteLength,
        mediaType: 'text/plain',
        sha256: createHash('sha256').update(bytes).digest('hex'),
      }),
    )
    expect(response).toMatchObject({
      ok: false,
      error: { message: 'Bundled document has no datasets' },
    })
    expect(host.diagnostics().aggregate.openSources).toBe(0)
    await host.dispose()
  })

  it('does not keep a file whose open was cancelled in the Worker', async () => {
    const host = new ImagingWorkerHost()
    const opening = host.handle(openRequest([gsf('large.gsf', 2_048)]))
    await host.handle(rpcRequest('cancel', 'request.cancel', { targetRequestId: 'open' }))
    const { response } = await opening
    expect(response).toMatchObject({ ok: false, error: { code: 'ABORTED' } })
    expect(host.diagnostics().aggregate).toMatchObject({ openSources: 0, pendingRequests: 0 })
    await host.dispose()
  })
})
