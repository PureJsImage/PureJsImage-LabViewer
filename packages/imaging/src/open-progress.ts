/** How much of its files the Worker has read while it opens a source. */
export interface OpenProgress {
  /** The generation of the open call. A page drops the news of an older one. */
  readonly generation: number
  /** Never more than `totalBytes`, also when a reader reads a place twice. */
  readonly bytesRead: number
  readonly totalBytes: number
}

export interface OpenProgressMessage {
  readonly kind: 'source.progress'
  readonly payload: OpenProgress
}

export const isOpenProgressMessage = (message: unknown): message is OpenProgressMessage =>
  typeof message === 'object' &&
  message !== null &&
  'kind' in message &&
  message.kind === 'source.progress'

const INTERVAL_MILLISECONDS = 100

/**
 * Adds up the bytes that were read and tells it at most ten times per second. Nothing is told in
 * the first tenth of a second, so a small file costs no message. Nothing is told after `end`: the
 * same files are read again for each tile.
 */
export function countReads(
  generation: number,
  totalBytes: number,
  tell: (progress: OpenProgress) => void,
  now: () => number = () => performance.now(),
): { readonly add: (bytes: number) => void; readonly end: () => void } {
  let bytesRead = 0
  let told = now()
  let ended = false
  return {
    add: (bytes) => {
      if (ended) return
      bytesRead = Math.min(totalBytes, bytesRead + bytes)
      const time = now()
      if (time - told < INTERVAL_MILLISECONDS) return
      told = time
      tell({ generation, bytesRead, totalBytes })
    },
    end: () => {
      ended = true
    },
  }
}
