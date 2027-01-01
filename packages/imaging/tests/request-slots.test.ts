import type { RenderTileRequest } from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'

import { ImagingWorkerClient } from '../src/index.js'
import { RequestSlots } from '../src/request-slots.js'

/** Requests that end when the test says so. */
function requests(slots: RequestSlots) {
  const sent: string[] = []
  const ends = new Map<string, { resolve: () => void; reject: (reason: Error) => void }>()
  return {
    sent,
    ask: (name: string, signal?: AbortSignal) =>
      slots.run(() => {
        sent.push(name)
        return new Promise<void>((resolve, reject) => ends.set(name, { resolve, reject }))
      }, signal),
    answer: async (name: string) => {
      ends.get(name)?.resolve()
      await new Promise((done) => setTimeout(done))
    },
    fail: async (name: string) => {
      ends.get(name)?.reject(new Error(`${name} failed`))
      await new Promise((done) => setTimeout(done))
    },
  }
}

describe('requests that wait for a slot', () => {
  it('sends a few at once and the others in their order', async () => {
    const { answer, ask, fail, sent } = requests(new RequestSlots(2))
    const all = ['a', 'b', 'c', 'd', 'e'].map((name) => ask(name).catch(String))
    expect(sent).toEqual(['a', 'b'])
    await answer('b')
    expect(sent).toEqual(['a', 'b', 'c'])
    // A failure gives its slot back too.
    await fail('a')
    expect(sent).toEqual(['a', 'b', 'c', 'd'])
    for (const name of ['c', 'd', 'e']) await answer(name)
    expect(await Promise.all(all)).toEqual(['Error: a failed', ...Array(4).fill(undefined)])
  })

  it('never sends a request that was cancelled while it waited', async () => {
    const { answer, ask, sent } = requests(new RequestSlots(1))
    const cancel = new AbortController()
    const all = [ask('a'), ask('b', cancel.signal).catch((error) => error.message), ask('c')]
    cancel.abort(new Error('not wanted'))
    await answer('a')
    await answer('c')
    expect(await Promise.all(all)).toEqual([undefined, 'not wanted', undefined])
    expect(sent).toEqual(['a', 'c'])
    await expect(ask('d', cancel.signal)).rejects.toThrow('not wanted')
    // The slot is free again.
    const last = ask('e')
    expect(sent).toEqual(['a', 'c', 'e'])
    await answer('e')
    await last
  })

  it('keeps the tiles of a large picture in the page, and lets a single pixel pass', async () => {
    const sent: string[] = []
    const worker = Object.assign(new EventTarget(), {
      postMessage: ({ kind, payload }: { kind: string; payload: { tileId?: string } | null }) =>
        sent.push(payload?.tileId ?? kind),
      terminate: () => undefined,
    })
    const client = new ImagingWorkerClient(() => worker as unknown as Worker)
    const tile = (tileId: string, size: number) => {
      const request = { tileId, region: { x: 0, y: 0, width: size, height: size } }
      return client.requestTile(request as RenderTileRequest).catch((error) => error.message)
    }
    const all = Array.from({ length: 200 }, (_, index) => tile(`tile ${index}`, 256))
    expect(sent).toHaveLength(6)
    all.push(tile('one pixel', 1))
    expect(sent.at(-1)).toBe('one pixel')
    // The next file is not the last in a row of 200.
    void client.diagnostics().catch(() => undefined)
    expect(sent).toHaveLength(8)
    client.dispose()
    // Also the ones that were never sent have an end.
    expect(new Set(await Promise.all(all))).toEqual(new Set(['Imaging Worker client disposed']))
    expect(sent).toHaveLength(8)
  })
})
