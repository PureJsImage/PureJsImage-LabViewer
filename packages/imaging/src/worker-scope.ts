import type { OpenProgressMessage } from './open-progress.js'
import { ImagingWorkerHost, type ImagingWorkerHostOptions } from './worker-host.js'

interface ImagingWorkerScope {
  onmessage: ((event: MessageEvent<unknown>) => void) | null
  postMessage(message: unknown, transfer: Transferable[]): void
}

// This module also builds with the app's DOM types. Entry points run in a dedicated Worker.
declare const self: ImagingWorkerScope

export function installImagingWorker(options: ImagingWorkerHostOptions = {}): void {
  // A lazy chunk can import shared exports from the Worker entry. WebKit can
  // evaluate the entry again, so the message handler belongs to the scope.
  if (self.onmessage !== null) return
  const host = new ImagingWorkerHost({
    onOpenProgress: (payload) =>
      self.postMessage({ kind: 'source.progress', payload } satisfies OpenProgressMessage, []),
    ...options,
  })
  self.onmessage = (event) => {
    void host.handle(event.data).then(
      ({ response, transfer }) => self.postMessage(response, [...transfer]),
      (error: unknown) => {
        queueMicrotask(() => {
          throw error
        })
      },
    )
  }
}
