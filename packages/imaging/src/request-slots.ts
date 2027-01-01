interface Waiting {
  readonly start: () => void
  readonly fail: (reason: unknown) => void
}

/**
 * Lets only a few requests of one kind go to the Worker at the same time. The others wait in the
 * page, in their order. The Worker reads its messages one after the other, so a request that waits
 * there is done even when its cancel message is behind it. One that waits here is never sent.
 */
export class RequestSlots {
  #free: number
  #waiting: Waiting[] = []

  constructor(slots: number) {
    this.#free = slots
  }

  async run<Result>(send: () => Promise<Result>, signal?: AbortSignal): Promise<Result> {
    signal?.throwIfAborted()
    if (this.#free > 0) this.#free -= 1
    else await this.#turn(signal)
    try {
      return await send()
    } finally {
      const next = this.#waiting.shift()
      if (next === undefined) this.#free += 1
      else next.start()
    }
  }

  /** The Worker is gone. Nothing that waits for it is sent to the next one. */
  rejectWaiting(reason: unknown): void {
    const all = this.#waiting
    this.#waiting = []
    for (const { fail } of all) fail(reason)
  }

  /** Resolves when another request hands over its slot. */
  #turn(signal: AbortSignal | undefined): Promise<void> {
    return new Promise((resolve, reject) => {
      const leave = (): void => {
        this.#waiting = this.#waiting.filter((other) => other !== waiting)
        reject(signal?.reason)
      }
      const waiting: Waiting = {
        start: () => {
          signal?.removeEventListener('abort', leave)
          resolve()
        },
        fail: (reason) => {
          signal?.removeEventListener('abort', leave)
          reject(reason)
        },
      }
      signal?.addEventListener('abort', leave, { once: true })
      this.#waiting.push(waiting)
    })
  }
}
