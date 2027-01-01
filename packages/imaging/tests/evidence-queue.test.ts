import { describe, expect, it } from 'vitest'

import { EvidenceQueue, type Turn } from '../src/evidence/queue.js'

const never = new AbortController().signal
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

/** Work that ends when the test says so. `started` lists the names in the order of their start. */
function bench() {
  const queue = new EvidenceQueue()
  const started: string[] = []
  const finish = new Map<string, () => void>()
  const add = (name: string, turn: Turn, signal = never) =>
    queue.run(turn, signal, () => {
      started.push(name)
      return new Promise<string>((resolve) => finish.set(name, () => resolve(name)))
    })
  const end = async (name: string) => {
    finish.get(name)?.()
    await settled()
  }
  return { queue, started, add, end }
}

describe('EvidenceQueue', () => {
  it('draws for a person beside other work, and before all that waits', async () => {
    const { started, add, end } = bench()
    void add('thumbnail 1', 'background')
    void add('thumbnail 2', 'background')
    void add('check', 'asked')
    void add('page 1', 'visible')
    void add('page 2', 'visible')
    await settled()
    expect(started).toEqual(['thumbnail 1', 'page 1'])
    await end('thumbnail 1')
    // Two drawings for a person wait or run, so the check waits too.
    expect(started).toEqual(['thumbnail 1', 'page 1'])
    await end('page 1')
    expect(started).toEqual(['thumbnail 1', 'page 1', 'page 2'])
    await end('page 2')
    expect(started.at(-1)).toBe('check')
    await end('check')
    expect(started.at(-1)).toBe('thumbnail 2')
  })

  it('forgets work that is cancelled while it waits', async () => {
    const { started, add, end } = bench()
    const control = new AbortController()
    void add('page 1', 'visible')
    const cancelled = add('page 2', 'visible', control.signal)
    const check = add('check', 'asked')
    control.abort(new Error('away'))
    await expect(cancelled).rejects.toThrow('away')
    await end('page 1')
    expect(started).toEqual(['page 1', 'check'])
    await end('check')
    await expect(check).resolves.toBe('check')
  })

  it('goes on after work that fails', async () => {
    const { queue } = bench()
    await expect(
      queue.run('visible', never, () => Promise.reject(new Error('broken'))),
    ).rejects.toThrow('broken')
    await expect(queue.run('visible', never, async () => 'next')).resolves.toBe('next')
  })
})
