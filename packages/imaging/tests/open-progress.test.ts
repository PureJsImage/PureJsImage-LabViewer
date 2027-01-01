import { rpcRequest } from '@pji-workbench/contracts'
import { encodeGsf } from 'purejsimage/scientific/readers/gsf'
import { describe, expect, it, vi } from 'vitest'

import { ImagingWorkerClient, ImagingWorkerHost, type OpenProgress } from '../src/index.js'
import { countReads } from '../src/open-progress.js'
import { createFileContext } from '../src/worker-host/file-source.js'

/** `performance.now` moves on by this much with each call. */
const everyRead = (milliseconds: number) => {
  let time = 0
  return vi.spyOn(performance, 'now').mockImplementation(() => {
    time += milliseconds
    return time
  })
}

const gsf = new Uint8Array(
  encodeGsf({ width: 64, height: 64, values: new Float32Array(64 * 64).fill(1) }),
)

describe('the progress of an opening', () => {
  it('speaks at most ten times per second, never in the first tenth, and not after the end', () => {
    let time = 0
    const told: (readonly [time: number, bytesRead: number])[] = []
    const reads = countReads(
      3,
      1_000,
      ({ bytesRead, generation, totalBytes }) => {
        expect([generation, totalBytes]).toEqual([3, 1_000])
        told.push([time, bytesRead])
      },
      () => time,
    )
    for (time = 10; time <= 400; time += 10) reads.add(30)
    expect(told).toEqual([
      [100, 300],
      [200, 600],
      [300, 900],
      // A place that is read twice does not count beyond the size of the file.
      [400, 1_000],
    ])
    reads.end()
    time = 900
    reads.add(30)
    expect(told).toHaveLength(4)
  })

  it('tells how much of an example has arrived', async () => {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', gsf))
    const parts = [gsf.slice(0, 5_000), gsf.slice(5_000, 9_000), gsf.slice(9_000)]
    const told: OpenProgress[] = []
    const host = new ImagingWorkerHost({
      baseUrl: 'https://workbench.invalid/',
      fetch: async () =>
        new Response(
          new ReadableStream({
            pull: (controller) => {
              const part = parts.shift()
              if (part === undefined) controller.close()
              else controller.enqueue(part)
            },
          }),
        ),
      onOpenProgress: (progress) => told.push(progress),
    })
    const clock = everyRead(100)
    try {
      const { response } = await host.handle(
        rpcRequest('open', 'source.open-bundled', {
          generation: 7,
          path: 'examples/specimen.gsf',
          name: 'specimen.gsf',
          size: gsf.byteLength,
          sha256: [...digest].map((value) => value.toString(16).padStart(2, '0')).join(''),
          mediaType: 'application/octet-stream',
        }),
      )
      expect(response.ok ? undefined : response.error).toBeUndefined()
    } finally {
      clock.mockRestore()
    }
    expect(told).toEqual(
      [5_000, 9_000, gsf.byteLength].map((bytesRead) => ({
        generation: 7,
        bytesRead,
        totalBytes: gsf.byteLength,
      })),
    )
  })

  it('counts what is read from a local file, and only while it opens', async () => {
    const sizes: number[] = []
    const { primary } = createFileContext(new File([gsf], 'a.gsf'), {}, undefined, (bytes) =>
      sizes.push(bytes),
    )
    await primary.source.read(0, 200_000)
    expect(sizes).toEqual([gsf.byteLength])

    const told: OpenProgress[] = []
    const host = new ImagingWorkerHost({ onOpenProgress: (progress) => told.push(progress) })
    const file = new File([gsf], 'a.gsf')
    const clock = everyRead(100)
    try {
      const opened = await host.handle(
        rpcRequest('open', 'source.open-local', {
          generation: 2,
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
      const { response } = opened
      if (!response.ok || response.kind !== 'source.opened') throw new Error('The file is closed')
      expect(told.length).toBeGreaterThan(0)
      for (const { bytesRead, generation, totalBytes } of told) {
        expect([generation, totalBytes]).toEqual([2, gsf.byteLength])
        expect(bytesRead).toBeLessThanOrEqual(totalBytes)
      }
      const before = told.length
      const dataset = response.payload.datasets[0]
      if (dataset === undefined) throw new Error('No dataset')
      await host.handle(
        rpcRequest('dataset', 'dataset.open', {
          sourceId: response.payload.sourceId,
          documentId: response.payload.documentId,
          datasetId: dataset.id,
          generation: 2,
        }),
      )
      expect(told).toHaveLength(before)
    } finally {
      clock.mockRestore()
      await host.dispose()
    }
  })

  it('reaches the page through the client, next to the answers', async () => {
    let receive: ((event: MessageEvent<unknown>) => void) | undefined
    const worker = {
      addEventListener: (kind: string, listener: (event: MessageEvent<unknown>) => void) => {
        if (kind === 'message') receive = listener
      },
      postMessage: (message: { readonly requestId: string }) => {
        const progress = { generation: 1, bytesRead: 10, totalBytes: 40 }
        receive?.(
          new MessageEvent('message', { data: { kind: 'source.progress', payload: progress } }),
        )
        receive?.(
          new MessageEvent('message', {
            data: {
              schemaVersion: 1,
              requestId: message.requestId,
              ok: true,
              kind: 'worker.initialize',
              payload: { readers: [], epoch: 1, limits: {} },
            },
          }),
        )
      },
      terminate: () => undefined,
    }
    const client = new ImagingWorkerClient(() => worker as unknown as Worker)
    const told: OpenProgress[] = []
    const stop = client.onOpenProgress((progress) => told.push(progress))
    await client.initialize()
    expect(told).toEqual([{ generation: 1, bytesRead: 10, totalBytes: 40 }])
    stop()
    await client.initialize()
    expect(told).toHaveLength(1)
  })
})
