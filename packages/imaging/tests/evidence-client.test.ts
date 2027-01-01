import {
  EvidenceError,
  type EvidenceRequest,
  type PaperDrawRequest,
} from '@pji-workbench/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { EvidenceWorkerClient, EvidenceWorkerHost } from '../src/evidence.js'
import { fileOf, gsfFile, heavyPdf, paperPdf } from './evidence-files.js'

/** The real host behind the events of a Worker. `stuck` is a Worker that hangs in its work. */
class TestWorker extends EventTarget {
  stuck = false
  terminated = false
  readonly kinds: string[] = []
  readonly #host = new EvidenceWorkerHost((event) => this.#tell(event))

  constructor(ready = true) {
    super()
    // Also a Worker that hangs later was ready once.
    if (ready) setTimeout(() => this.#dispatch({ schemaVersion: 1, kind: 'worker.ready' }))
  }

  postMessage(message: EvidenceRequest): void {
    this.kinds.push(message.kind)
    const copy: unknown = structuredClone(message)
    if (this.stuck) return
    void this.#host.handle(copy).then(({ response, transfer }) => {
      this.#tell(structuredClone(response, { transfer: [...transfer] }))
    })
  }

  terminate(): void {
    this.terminated = true
  }

  crash(message: string): void {
    this.dispatchEvent(Object.assign(new Event('error', { cancelable: true }), { message }))
  }

  #tell(data: unknown): void {
    if (!this.terminated && !this.stuck) this.#dispatch(data)
  }

  #dispatch(data: unknown): void {
    this.dispatchEvent(new MessageEvent('message', { data }))
  }
}

const clients: EvidenceWorkerClient[] = []

function start({
  ready = true,
  answerTimeoutMilliseconds = 60,
  hangs = (_number: number): boolean => false,
} = {}) {
  const workers: TestWorker[] = []
  const client = new EvidenceWorkerClient({
    answerTimeoutMilliseconds,
    workerFactory: () => {
      const worker = new TestWorker(ready)
      workers.push(worker)
      worker.stuck = hangs(workers.length)
      return worker as unknown as Worker
    },
  })
  clients.push(client)
  const restarts: string[] = []
  client.onRestart((reason) => restarts.push(reason))
  return { client, workers, restarts }
}

const pause = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds))
const codeOf = (call: Promise<unknown>) =>
  call.then(
    () => undefined,
    (error: unknown) => (error instanceof EvidenceError ? error.code : error),
  )
const page = (paperId: PaperDrawRequest['paperId'], number = 1): PaperDrawRequest => ({
  paperId,
  page: number,
  width: 100,
  priority: 'visible',
})

afterEach(() => {
  for (const client of clients.splice(0)) client.dispose()
})

describe('EvidenceWorkerClient', () => {
  it('starts no Worker before the first call', async () => {
    const { client, workers } = start()
    expect(workers).toHaveLength(0)
    const progress = vi.fn()
    const bytes = paperPdf()
    const paper = await client.openPaper(fileOf('a.pdf', bytes), { onProgress: progress })
    expect(workers).toHaveLength(1)
    expect(paper.pages).toHaveLength(5)
    expect(progress).toHaveBeenLastCalledWith(bytes.length, bytes.length)
    const drawn = await client.drawPage(page(paper.paperId))
    expect(drawn.rgba).toHaveLength(100 * drawn.pageHeight * 4)
    expect((await client.listPictures(paper.paperId)).pictures).toHaveLength(3)
    expect((await client.readText(paper.paperId, 1)).lines).toHaveLength(1)
    expect((await client.readPicture({ paperId: paper.paperId, picture: 0 })).width).toBe(64)
    await client.closePaper(paper.paperId)
    expect(await codeOf(client.drawPage(page(paper.paperId)))).toBe('STALE_ID')
  })

  it('cites and checks', async () => {
    const { client } = start()
    const paper = await client.openPaper(fileOf('a.pdf', paperPdf()))
    const { citation } = await client.cite({
      kind: 'page-region',
      paperId: paper.paperId,
      page: 1,
      area: { x: 70, y: 70, width: 150, height: 30 },
    })
    expect((await client.readCitation(citation)).page).toBe(1)
    const source = { kind: 'paper', paperId: paper.paperId } as const
    expect((await client.check({ citation, source })).verdict).toBe('yes')
    const file = fileOf('a.gsf', gsfFile())
    expect((await client.check({ citation, source: { kind: 'file', file } })).verdict).toBe('no')
  })

  it('ends a cancelled call at once, and keeps a Worker that answers', async () => {
    const { client, workers, restarts } = start({ answerTimeoutMilliseconds: 1_000 })
    const paper = await client.openPaper(fileOf('a.pdf', heavyPdf(6_000)))
    const control = new AbortController()
    const heavy = codeOf(client.drawPage({ ...page(paper.paperId), width: 952 }, control))
    await pause(20)
    const before = performance.now()
    control.abort()
    expect(await heavy).toBe('ABORTED')
    expect(performance.now() - before).toBeLessThan(50)
    await client.drawPage(page(paper.paperId, 2))
    expect(await codeOf(client.readText(paper.paperId, 2, control))).toBe('ABORTED')
    expect(workers).toHaveLength(1)
    expect(restarts).toEqual([])
  })

  it('replaces a Worker that hangs, opens the paper again and repeats other calls', async () => {
    const { client, workers, restarts } = start()
    const paper = await client.openPaper(fileOf('a.pdf', paperPdf()))
    const [first] = workers
    if (!first) throw new Error('no Worker')
    first.stuck = true
    const control = new AbortController()
    const hangs = codeOf(client.drawPage(page(paper.paperId), { signal: control.signal }))
    const wanted = client.drawPage(page(paper.paperId, 4))
    await pause(0)
    control.abort()
    expect(await hangs).toBe('ABORTED')
    expect((await wanted).page).toBe(4)
    expect(first.terminated).toBe(true)
    expect(restarts).toEqual(['no-answer'])
    expect(workers[1]?.kinds).toEqual(['paper.open', 'paper.draw'])
    // The same paper ID works on.
    await client.drawPage(page(paper.paperId, 2))
    expect(workers[1]?.kinds).toEqual(['paper.open', 'paper.draw', 'paper.draw'])
  })

  it('does not stop a call a second time that already started again', async () => {
    const { client, workers, restarts } = start({ hangs: (number) => number > 1 })
    const paper = await client.openPaper(fileOf('a.pdf', paperPdf()))
    if (workers[0]) workers[0].stuck = true
    const wanted = codeOf(client.listPictures(paper.paperId))
    for (let round = 0; round < 3; round += 1) {
      const control = new AbortController()
      const call = codeOf(client.readCitation('{}', { signal: control.signal }))
      await pause(5)
      control.abort()
      expect(await call).toBe('ABORTED')
      await pause(100)
    }
    expect(workers).toHaveLength(2)
    expect(restarts).toEqual(['no-answer'])
    client.restart()
    expect(await wanted).toBe('WORKER_RESTARTED')
  })

  it('waits for a Worker that still loads, and for cancelled thumbnails', async () => {
    const loading = start({ ready: false })
    const control = new AbortController()
    const call = codeOf(loading.client.readCitation('{}', { signal: control.signal }))
    const [worker] = loading.workers
    if (worker) worker.stuck = true
    control.abort()
    expect(await call).toBe('ABORTED')
    await pause(100)
    expect(loading.workers).toHaveLength(1)

    const { client, workers } = start()
    const paper = await client.openPaper(fileOf('a.pdf', paperPdf()))
    if (workers[0]) workers[0].stuck = true
    const scroll = new AbortController()
    const thumbnail = codeOf(
      client.drawPage(
        { ...page(paper.paperId), priority: 'background' },
        { signal: scroll.signal },
      ),
    )
    scroll.abort()
    expect(await thumbnail).toBe('ABORTED')
    await pause(100)
    expect(workers).toHaveLength(1)
  })

  it('closes a paper whose opening was cancelled too late', async () => {
    const { client, workers } = start()
    const control = new AbortController()
    const opening = codeOf(
      client.openPaper(fileOf('a.pdf', paperPdf()), { signal: control.signal }),
    )
    const [worker] = workers
    if (!worker) throw new Error('no Worker')
    // The Worker never sees the cancel, like one that answered just before it.
    const post = worker.postMessage.bind(worker)
    worker.postMessage = (message) => {
      if (message.kind !== 'request.cancel') post(message)
    }
    control.abort()
    expect(await opening).toBe('ABORTED')
    await vi.waitFor(() => expect(worker.kinds).toEqual(['paper.open', 'paper.close']))
  })

  it('tells about a crash, and the next call works again', async () => {
    const { client, workers, restarts } = start()
    const paper = await client.openPaper(fileOf('a.pdf', paperPdf()))
    const lost = codeOf(client.listPictures(paper.paperId))
    workers[0]?.crash('out of memory')
    expect(await lost).toBe('WORKER_CRASHED')
    expect(workers[0]?.terminated).toBe(true)
    expect(restarts).toEqual(['crashed'])
    expect((await client.drawPage(page(paper.paperId))).page).toBe(1)
    expect(workers[1]?.kinds).toEqual(['paper.open', 'paper.draw'])
  })

  it('names a Worker that never started', async () => {
    const { client, workers } = start({ ready: false })
    const call = codeOf(client.readCitation('{}'))
    workers[0]?.crash('')
    expect(await call).toBe('CODE_UNAVAILABLE')
    expect(await codeOf(client.readCitation('{}'))).toBe('NOT_A_CITATION')
  })

  it('opens a paper once for several calls after a restart, and names a file that is gone', async () => {
    const { client, workers, restarts } = start()
    const file = fileOf('a.pdf', paperPdf())
    const paper = await client.openPaper(file)
    client.restart()
    expect(restarts).toEqual(['asked'])
    await Promise.all([1, 2, 4].map((number) => client.drawPage(page(paper.paperId, number))))
    expect(workers[1]?.kinds).toEqual(['paper.open', 'paper.draw', 'paper.draw', 'paper.draw'])

    client.restart()
    const gone = vi.spyOn(Blob.prototype, 'slice').mockReturnValue({
      arrayBuffer: () => Promise.reject(new DOMException('The file changed.', 'NotReadableError')),
    } as unknown as Blob)
    expect(await codeOf(client.drawPage(page(paper.paperId)))).toBe('FILE_UNREADABLE')
    gone.mockRestore()
    await client.drawPage(page(paper.paperId))
  })

  it('names a citation that cannot be sent', async () => {
    const { client } = start()
    expect(await codeOf(client.readCitation({ citation: 1, bad: () => 1 }))).toBe('INVALID_PAYLOAD')
  })

  it('ends all calls when the client is disposed', async () => {
    const { client, workers } = start()
    const opening = codeOf(client.openPaper(fileOf('a.pdf', paperPdf())))
    client.dispose()
    expect(await opening).toBe('ABORTED')
    expect(workers[0]?.terminated).toBe(true)
    expect(await codeOf(client.readCitation('{}'))).toBe('ABORTED')
    expect(workers).toHaveLength(1)
  })
})
