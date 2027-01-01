import {
  type CheckRequest,
  type CitationCheck,
  type CitationContent,
  type CiteAnswer,
  type CiteRequest,
  EVIDENCE_SCHEMA_VERSION,
  EvidenceError,
  type EvidenceEvent,
  type EvidenceFile,
  type EvidenceKind,
  type EvidenceRequest,
  type EvidenceResponse,
  type EvidenceResults,
  type OpenedPaper,
  type PaperDrawing,
  type PaperDrawRequest,
  type PaperId,
  type PaperPicturePixels,
  type PaperPictureRequest,
  type PaperPictures,
  type PaperText,
} from '@pji-workbench/contracts'

/** `no-answer`: a cancelled call did not stop. `crashed`: the Worker failed. `asked`: `restart()`. */
export type EvidenceRestartReason = 'no-answer' | 'crashed' | 'asked'

export interface EvidenceWorkerClientOptions {
  /** Runs with the first call, so that a visitor without papers and citations loads nothing. */
  readonly workerFactory: () => Worker
  /** How long a cancelled call can take to stop before the Worker is stopped. */
  readonly answerTimeoutMilliseconds?: number
}

export interface EvidenceCallOptions {
  readonly signal?: AbortSignal | undefined
}

export interface OpenPaperOptions extends EvidenceCallOptions {
  /** Bytes read so far, and all bytes. Called once for each 8 MiB. */
  readonly onProgress?: ((loaded: number, total: number) => void) | undefined
}

type PayloadOf<Kind extends EvidenceKind> = Extract<EvidenceRequest, { kind: Kind }>['payload']

interface Call {
  readonly message: EvidenceRequest
  readonly paperId?: PaperId | undefined
  readonly onProgress?: OpenPaperOptions['onProgress']
  /** False while the paper of this call is opened again. */
  sent: boolean
  /** The Worker was stopped while this call ran, and the next one got it again. */
  repeated: boolean
  resolve(response: Extract<EvidenceResponse, { ok: true }>): void
  reject(error: EvidenceError): void
}

interface KeptPaper {
  readonly file: EvidenceFile
  /** The Worker that has this paper open, or opens it. */
  worker: Worker | undefined
  opening: Promise<unknown>
}

/** The open paper that a call needs. */
function paperOf({ kind, payload }: EvidenceRequest): PaperId | undefined {
  switch (kind) {
    case 'paper.draw':
    case 'paper.pictures':
    case 'paper.picture':
    case 'paper.text':
      return payload.paperId
    case 'cite':
      return payload.kind === 'data' ? undefined : payload.paperId
    case 'check':
      return payload.source.kind === 'paper' ? payload.source.paperId : undefined
    default:
      return undefined
  }
}

/**
 * The page side of the evidence Worker. A call that is cancelled ends at once. Open papers survive a
 * new Worker: the client keeps the file and opens it again when a call needs it.
 */
export class EvidenceWorkerClient {
  readonly #workerFactory: () => Worker
  readonly #answerTimeout: number
  readonly #calls = new Map<string, Call>()
  /** Cancelled calls that the Worker did not answer yet. */
  readonly #cancelled = new Map<string, ReturnType<typeof setTimeout> | undefined>()
  readonly #papers = new Map<PaperId, KeptPaper>()
  readonly #listeners = new Set<(reason: EvidenceRestartReason) => void>()
  #worker: Worker | undefined
  #ready = false
  #disposed = false
  #next = 1

  constructor(options: EvidenceWorkerClientOptions) {
    this.#workerFactory = options.workerFactory
    this.#answerTimeout = options.answerTimeoutMilliseconds ?? 1_000
  }

  /** Tells when calls were lost or start again. Returns a function that removes the listener. */
  onRestart(listener: (reason: EvidenceRestartReason) => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  /** Two papers can be open. Close the old one after the first page of the new one is drawn. */
  async openPaper(file: EvidenceFile, options: OpenPaperOptions = {}): Promise<OpenedPaper> {
    const paperId = `paper-${this.#next}` as PaperId
    const opened = await this.#call('paper.open', { paperId, file }, options)
    // The Worker that answered is the present one: a new Worker gets open calls again.
    this.#papers.set(paperId, { file, worker: this.#present(), opening: Promise.resolve() })
    return opened
  }

  drawPage(request: PaperDrawRequest, options?: EvidenceCallOptions): Promise<PaperDrawing> {
    return this.#call('paper.draw', request, options)
  }

  listPictures(paperId: PaperId, options?: EvidenceCallOptions): Promise<PaperPictures> {
    return this.#call('paper.pictures', { paperId }, options)
  }

  readPicture(
    request: PaperPictureRequest,
    options?: EvidenceCallOptions,
  ): Promise<PaperPicturePixels> {
    return this.#call('paper.picture', request, options)
  }

  readText(paperId: PaperId, page: number, options?: EvidenceCallOptions): Promise<PaperText> {
    return this.#call('paper.text', { paperId, page }, options)
  }

  /** Stops all calls for this paper and frees its memory. */
  async closePaper(paperId: PaperId): Promise<void> {
    const paper = this.#papers.get(paperId)
    this.#papers.delete(paperId)
    if (paper && paper.worker === this.#worker) await this.#call('paper.close', { paperId })
  }

  /** What a citation says, without its file. */
  readCitation(citation: unknown, options?: EvidenceCallOptions): Promise<CitationContent> {
    return this.#call('citation.read', { citation }, options)
  }

  cite(request: CiteRequest, options?: EvidenceCallOptions): Promise<CiteAnswer> {
    return this.#call('cite', request, options)
  }

  check(request: CheckRequest, options?: EvidenceCallOptions): Promise<CitationCheck> {
    return this.#call('check', request, options)
  }

  /** Stops everything that runs. Papers stay usable. */
  restart(): void {
    this.#stop()
    this.#rejectAll(new EvidenceError('WORKER_RESTARTED', 'The Worker was stopped.'))
    this.#tell('asked')
  }

  dispose(): void {
    this.#disposed = true
    this.#stop()
    this.#rejectAll(new EvidenceError('ABORTED', 'The papers were closed.'))
    this.#papers.clear()
    this.#listeners.clear()
  }

  async #call<Kind extends EvidenceKind>(
    kind: Kind,
    payload: PayloadOf<Kind>,
    { signal, onProgress }: OpenPaperOptions = {},
  ): Promise<EvidenceResults[Kind]> {
    if (this.#disposed) throw new EvidenceError('ABORTED', 'The papers were closed.')
    if (signal?.aborted) throw new EvidenceError('ABORTED', 'The call was cancelled.')
    const requestId = `evidence-${this.#next}`
    this.#next += 1
    const message = {
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      requestId,
      kind,
      payload,
    } as EvidenceRequest
    let cancel: (() => void) | undefined
    try {
      const response = await new Promise<Extract<EvidenceResponse, { ok: true }>>(
        (resolve, reject) => {
          this.#calls.set(requestId, {
            message,
            paperId: paperOf(message),
            onProgress,
            sent: false,
            repeated: false,
            resolve,
            reject,
          })
          cancel = () => this.#cancel(requestId)
          signal?.addEventListener('abort', cancel, { once: true })
          this.#post(requestId)
        },
      )
      if (response.kind !== kind)
        throw new EvidenceError('INVALID_MESSAGE', `Expected ${kind}, received ${response.kind}`)
      return response.payload as EvidenceResults[Kind]
    } finally {
      if (cancel) signal?.removeEventListener('abort', cancel)
    }
  }

  /** Sends a call to the present Worker, and its paper first when this Worker does not have it. */
  #post(requestId: string): void {
    const call = this.#calls.get(requestId)
    if (!call) return
    const worker = this.#present()
    const paper = call.paperId === undefined ? undefined : this.#papers.get(call.paperId)
    if (paper && call.paperId !== undefined && paper.worker !== worker) {
      paper.worker = worker
      paper.opening = this.#call('paper.open', { paperId: call.paperId, file: paper.file })
      paper.opening.catch(() => {
        // The next call tries again.
        if (paper.worker === worker) paper.worker = undefined
      })
    }
    if (!paper) {
      this.#send(worker, call)
      return
    }
    void paper.opening.then(
      () => {
        // A cancelled call is gone, and a new Worker gets its calls from `#noAnswer`.
        if (this.#worker === worker && this.#calls.has(requestId)) this.#send(worker, call)
      },
      (error: unknown) => {
        if (this.#worker === worker) this.#settle(requestId)?.reject(error as EvidenceError)
      },
    )
  }

  #send(worker: Worker, call: Call): void {
    call.sent = true
    try {
      worker.postMessage(call.message)
    } catch (error) {
      // Such as a citation object that holds a function.
      this.#settle(call.message.requestId)?.reject(
        new EvidenceError('INVALID_PAYLOAD', error instanceof Error ? error.message : 'No clone'),
      )
    }
  }

  #cancel(requestId: string): void {
    const call = this.#settle(requestId)
    if (!call) return
    call.reject(new EvidenceError('ABORTED', 'The call was cancelled.'))
    if (!call.sent) return
    this.#worker?.postMessage({
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      requestId: `cancel-${requestId}`,
      kind: 'request.cancel',
      payload: { targetRequestId: requestId },
    } satisfies EvidenceRequest)
    // Thumbnails are cancelled all the time while a person scrolls. They wait for their turn.
    const patient =
      call.message.kind === 'paper.draw' && call.message.payload.priority === 'background'
    this.#cancelled.set(
      requestId,
      patient ? undefined : setTimeout(() => this.#noAnswer(requestId), this.#answerTimeout),
    )
  }

  #noAnswer(requestId: string): void {
    // A Worker that still loads over a slow network cannot answer.
    if (!this.#cancelled.has(requestId) || !this.#ready) return
    // A call that already started again gets all the time it needs. Otherwise it could never end.
    if ([...this.#calls.values()].some(({ repeated }) => repeated)) return
    this.#stop()
    for (const [id, call] of [...this.#calls]) {
      // The client made these calls to open a paper again. The calls that need it make new ones.
      if (call.message.kind === 'paper.open' && this.#papers.has(call.message.payload.paperId)) {
        this.#settle(id)?.reject(new EvidenceError('WORKER_RESTARTED', 'The Worker was stopped.'))
        continue
      }
      call.sent = false
      call.repeated = true
      this.#post(id)
    }
    this.#tell('no-answer')
  }

  #present(): Worker {
    if (this.#worker) return this.#worker
    const worker = this.#workerFactory()
    this.#worker = worker
    worker.addEventListener('message', (event: MessageEvent<EvidenceResponse | EvidenceEvent>) => {
      if (this.#worker === worker) this.#receive(event.data)
    })
    const failed = (event: Event) => {
      event.preventDefault()
      if (this.#worker !== worker) return
      const reason = 'message' in event && typeof event.message === 'string' ? event.message : ''
      const error = this.#ready
        ? new EvidenceError('WORKER_CRASHED', reason || 'The Worker stopped.')
        : new EvidenceError('CODE_UNAVAILABLE', 'The code for papers and citations did not load.')
      this.#stop()
      this.#rejectAll(error)
      this.#tell('crashed')
    }
    worker.addEventListener('error', failed)
    worker.addEventListener('messageerror', failed)
    return worker
  }

  #receive(message: EvidenceResponse | EvidenceEvent): void {
    this.#ready = true
    if (message.kind === 'worker.ready') return
    if (message.kind === 'paper.progress') {
      this.#calls.get(message.requestId)?.onProgress?.(message.loaded, message.total)
      return
    }
    if (this.#cancelled.has(message.requestId)) {
      clearTimeout(this.#cancelled.get(message.requestId))
      this.#cancelled.delete(message.requestId)
      // The paper opened just before the cancel arrived, and nobody else knows it.
      if (message.kind === 'paper.open')
        void this.#call('paper.close', { paperId: message.payload.paperId }).catch(() => {})
      return
    }
    const call = this.#settle(message.requestId)
    if (message.ok) call?.resolve(message)
    else call?.reject(new EvidenceError(message.error.code, message.error.message))
  }

  #settle(requestId: string): Call | undefined {
    const call = this.#calls.get(requestId)
    this.#calls.delete(requestId)
    return call
  }

  #stop(): void {
    this.#worker?.terminate()
    this.#worker = undefined
    this.#ready = false
    for (const timer of this.#cancelled.values()) clearTimeout(timer)
    this.#cancelled.clear()
  }

  #rejectAll(error: EvidenceError): void {
    for (const id of [...this.#calls.keys()]) this.#settle(id)?.reject(error)
  }

  #tell(reason: EvidenceRestartReason): void {
    for (const listener of this.#listeners) listener(reason)
  }
}
