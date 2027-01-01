import { useSyncExternalStore } from 'react'
import type { CitationView } from '../../app/center-slots.js'

let shown: CitationView | undefined
const listeners = new Set<() => void>()

/** The panel tells the image area what to draw. */
export function showCitation(next: CitationView | undefined): void {
  if (JSON.stringify(next) === JSON.stringify(shown)) return
  shown = next
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The opened citation, for the image area. Its place is drawn and is no region. */
export function useCitation(): CitationView | undefined {
  return useSyncExternalStore(subscribe, () => shown)
}
