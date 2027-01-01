/**
 * Who goes first. `visible`: a page that a person waits for. `asked`: a list, a citation or a check.
 * `background`: thumbnails.
 */
export type Turn = 'visible' | 'asked' | 'background'

interface Waiting {
  readonly turn: Turn
  start(): void
}

/**
 * Work of one Worker. One visible piece and one other piece run at a time. Other work does not start
 * while visible work runs or waits. Work that has started is never put aside, but the library gives
 * way often enough that a page is drawn beside a long check.
 */
export class EvidenceQueue {
  readonly #waiting: Waiting[] = []
  #visible = false
  #other = false

  async run<Result>(turn: Turn, signal: AbortSignal, work: () => Promise<Result>): Promise<Result> {
    signal.throwIfAborted()
    await this.#enter(turn, signal)
    try {
      signal.throwIfAborted()
      return await work()
    } finally {
      if (turn === 'visible') this.#visible = false
      else this.#other = false
      this.#next()
    }
  }

  #enter(turn: Turn, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const waiting: Waiting = {
        turn,
        start() {
          signal.removeEventListener('abort', leave)
          resolve()
        },
      }
      const leave = () => {
        this.#waiting.splice(this.#waiting.indexOf(waiting), 1)
        reject(signal.reason)
        this.#next()
      }
      signal.addEventListener('abort', leave, { once: true })
      this.#waiting.push(waiting)
      this.#next()
    })
  }

  #next(): void {
    if (this.#visible) return
    if (this.#take('visible')) this.#visible = true
    else if (!this.#other) this.#other = this.#take('asked') || this.#take('background')
  }

  #take(turn: Turn): boolean {
    const index = this.#waiting.findIndex((waiting) => waiting.turn === turn)
    const [waiting] = index < 0 ? [] : this.#waiting.splice(index, 1)
    waiting?.start()
    return waiting !== undefined
  }
}
