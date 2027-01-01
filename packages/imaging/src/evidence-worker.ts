import {
  EVIDENCE_LIMITS,
  EVIDENCE_SCHEMA_VERSION,
  EvidenceError,
  type EvidenceEvent,
  type EvidenceRequest,
  type EvidenceResponse,
  type EvidenceResults,
  type PaperId,
  type StructuredCloneBlob,
  validateEvidenceRequest,
} from '@pji-workbench/contracts'

import {
  type CitedFile,
  checkCitation,
  checkFile,
  citeData,
  citePage,
  citePicture,
  readCitation,
} from './evidence/citations.js'
import { evidenceError } from './evidence/errors.js'
import { OpenPaper } from './evidence/paper.js'
import { EvidenceQueue } from './evidence/queue.js'

/** A cancelled reading of a large file stops after one of these. */
const READ_BYTES = 8 * 1_024 * 1_024

export interface EvidenceWorkerAnswer {
  readonly response: EvidenceResponse
  readonly transfer: readonly ArrayBuffer[]
}

type Work = Exclude<EvidenceRequest, { kind: 'request.cancel' | 'paper.close' }>

/** The evidence Worker without its message port. It owns every open paper. */
export class EvidenceWorkerHost {
  readonly #send: (event: EvidenceEvent) => void
  readonly #queue = new EvidenceQueue()
  readonly #running = new Map<string, AbortController>()
  readonly #papers = new Map<PaperId, OpenPaper>()
  /** Papers that are read or parsed, by their request. */
  readonly #opening = new Map<PaperId, AbortController>()

  constructor(send: (event: EvidenceEvent) => void = () => {}) {
    this.#send = send
  }

  get openPapers(): number {
    return this.#papers.size
  }

  async handle(message: unknown): Promise<EvidenceWorkerAnswer> {
    const requestId = requestIdOf(message)
    try {
      const request = validateEvidenceRequest(message)
      const payload = await this.#answer(request)
      const transfer =
        payload !== null && 'rgba' in payload
          ? [(payload.rgba as Uint8ClampedArray<ArrayBuffer>).buffer]
          : []
      return {
        response: {
          schemaVersion: EVIDENCE_SCHEMA_VERSION,
          requestId,
          ok: true,
          kind: request.kind,
          payload,
        } as EvidenceResponse,
        transfer,
      }
    } catch (error) {
      const { code, message: reason } = evidenceError(error)
      return {
        response: {
          schemaVersion: EVIDENCE_SCHEMA_VERSION,
          requestId,
          ok: false,
          kind: 'error',
          error: { code, message: reason },
        },
        transfer: [],
      }
    }
  }

  async #answer(request: EvidenceRequest): Promise<EvidenceResults[EvidenceRequest['kind']]> {
    if (request.kind === 'request.cancel') {
      this.#running.get(request.payload.targetRequestId)?.abort()
      return null
    }
    if (request.kind === 'paper.close') {
      this.#close(request.payload.paperId)
      return null
    }
    const { requestId } = request
    if (this.#running.has(requestId))
      throw new EvidenceError('INVALID_MESSAGE', 'This request ID is in use.')
    if (this.#running.size >= EVIDENCE_LIMITS.maxRequests)
      throw new EvidenceError('LIMIT_EXCEEDED', 'Too many requests wait for an answer.')
    const control = new AbortController()
    this.#running.set(requestId, control)
    try {
      return await this.#work(request, control)
    } finally {
      this.#running.delete(requestId)
    }
  }

  #work(request: Work, control: AbortController): Promise<EvidenceResults[Work['kind']]> {
    const { signal } = control
    switch (request.kind) {
      case 'paper.open':
        return this.#open(request, control)
      case 'paper.draw': {
        const turn = request.payload.priority === 'visible' ? 'visible' : 'background'
        return this.#withPaper(request.payload.paperId, turn, signal, (paper, both) =>
          paper.draw(request.payload, both),
        )
      }
      case 'paper.picture':
        return this.#withPaper(request.payload.paperId, 'visible', signal, (paper, both) =>
          paper.picture(request.payload, both),
        )
      case 'paper.pictures':
        return this.#withPaper(request.payload.paperId, 'asked', signal, (paper, both) =>
          paper.pictures(both),
        )
      case 'paper.text':
        return this.#withPaper(request.payload.paperId, 'asked', signal, (paper, both) =>
          paper.text(request.payload.page, both),
        )
      case 'citation.read':
        return readCitation(request.payload.citation, signal)
      case 'cite':
        return this.#cite(request.payload, signal)
      case 'check': {
        const { citation, source } = request.payload
        if (source.kind === 'file')
          return this.#queue.run('asked', signal, () =>
            checkFile(citation, citedFile(source.file), signal),
          )
        return this.#withPaper(source.paperId, 'asked', signal, (paper, both) =>
          checkCitation(citation, fileOf(paper), both, widthIn(paper)),
        )
      }
    }
  }

  #cite(
    request: Extract<Work, { kind: 'cite' }>['payload'],
    signal: AbortSignal,
  ): Promise<EvidenceResults['cite']> {
    if (request.kind === 'data')
      return this.#queue.run('asked', signal, () =>
        citeData(citedFile(request.file), request.place, signal),
      )
    return this.#withPaper(request.paperId, 'asked', signal, async (paper, both) =>
      request.kind === 'page-region'
        ? citePage(
            fileOf(paper),
            request.page,
            await paper.gridRegion(request.page, request.area, both),
            both,
            widthIn(paper),
          )
        : citePicture(fileOf(paper), request.picture, request.region, both),
    )
  }

  #withPaper<Result>(
    paperId: PaperId,
    turn: 'visible' | 'asked' | 'background',
    signal: AbortSignal,
    work: (paper: OpenPaper, signal: AbortSignal) => Promise<Result>,
  ): Promise<Result> {
    const paper = this.#papers.get(paperId)
    if (!paper) throw new EvidenceError('STALE_ID', 'This paper is not open.')
    const both = paper.signal(signal)
    return this.#queue.run(turn, both, () => work(paper, both))
  }

  async #open(
    { requestId, payload: { paperId, file } }: Extract<Work, { kind: 'paper.open' }>,
    control: AbortController,
  ): Promise<EvidenceResults['paper.open']> {
    const { signal } = control
    if (this.#papers.has(paperId) || this.#opening.has(paperId))
      throw new EvidenceError('INVALID_PAYLOAD', 'A paper with this ID is open.')
    const waiting = [...this.#opening.values()].filter((other) => !other.signal.aborted)
    if (this.#papers.size + waiting.length >= EVIDENCE_LIMITS.maxOpenPapers)
      throw new EvidenceError('LIMIT_EXCEEDED', 'Close another paper first.')
    if (file.blob.size > EVIDENCE_LIMITS.maxPaperBytes)
      throw new EvidenceError('PAPER_TOO_LARGE', 'A PDF can have 256 MiB at most.')
    this.#opening.set(paperId, control)
    try {
      const bytes = await readBytes(file.blob, signal, (loaded, total) =>
        this.#send({
          schemaVersion: EVIDENCE_SCHEMA_VERSION,
          kind: 'paper.progress',
          requestId,
          loaded,
          total,
        }),
      )
      const paper = await this.#queue.run('visible', signal, () =>
        OpenPaper.open(paperId, file.name, bytes, signal),
      )
      if (signal.aborted) {
        paper.close()
        signal.throwIfAborted()
      }
      this.#papers.set(paperId, paper)
      return { paperId, name: paper.name, bytes: bytes.byteLength, pages: paper.pages }
    } finally {
      this.#opening.delete(paperId)
    }
  }

  #close(paperId: PaperId): void {
    this.#opening.get(paperId)?.abort(new EvidenceError('STALE_ID', 'This paper was closed.'))
    this.#papers.get(paperId)?.close()
    this.#papers.delete(paperId)
  }
}

function requestIdOf(message: unknown): string {
  return typeof message === 'object' &&
    message !== null &&
    'requestId' in message &&
    typeof message.requestId === 'string' &&
    message.requestId.length > 0 &&
    message.requestId.length <= EVIDENCE_LIMITS.maxStringLength
    ? message.requestId
    : 'invalid-request'
}

const fileOf = (paper: OpenPaper): CitedFile => ({ name: paper.name, input: paper.bytes })
const widthIn = (paper: OpenPaper) => (page: number) => paper.pages[page - 1]?.width
// The contract knows only the small part of Blob that it needs. Messages carry real ones.
const citedFile = ({ name, blob }: { name: string; blob: StructuredCloneBlob }): CitedFile => ({
  name,
  input: blob as Blob,
})

async function readBytes(
  blob: StructuredCloneBlob,
  signal: AbortSignal,
  progress: (loaded: number, total: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = new Uint8Array(blob.size)
  for (let loaded = 0; loaded < bytes.length; ) {
    signal.throwIfAborted()
    const part = new Uint8Array(await blob.slice(loaded, loaded + READ_BYTES).arrayBuffer())
    if (part.length === 0)
      throw new EvidenceError('FILE_UNREADABLE', 'The file ended early. Choose it again.')
    bytes.set(part, loaded)
    loaded += part.length
    progress(loaded, bytes.length)
  }
  signal.throwIfAborted()
  return bytes
}

interface EvidenceWorkerScope {
  onmessage: ((event: MessageEvent<unknown>) => void) | null
  postMessage(message: unknown, transfer?: Transferable[]): void
}

declare const self: EvidenceWorkerScope

export function installEvidenceWorker(): void {
  // A lazy chunk can import shared exports from the Worker entry. WebKit can
  // evaluate the entry again, so the message handler belongs to the scope.
  if (self.onmessage !== null) return
  const host = new EvidenceWorkerHost((event) => self.postMessage(event))
  self.onmessage = (event) => {
    void host
      .handle(event.data)
      .then(({ response, transfer }) => self.postMessage(response, [...transfer]))
  }
  self.postMessage({
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    kind: 'worker.ready',
  } satisfies EvidenceEvent)
}
