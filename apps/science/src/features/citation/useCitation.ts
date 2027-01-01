import { useSyncExternalStore } from 'react'

/** A place that a citation names, in pixels of the plane on the screen. */
export interface CitedPlace {
  readonly bounds: Readonly<{ x: number; y: number; width: number; height: number }>
  /** The number at this place in the open file, for example "Mean 953.6 nm now". */
  readonly note: string
}

/** What the image area knows about an opened citation. The place is drawn and is no region. */
export type CitationView =
  | {
      readonly state: 'checking' | 'file-needed' | 'unreadable' | 'not-a-citation' | 'newer-format'
    }
  | { readonly state: 'yes' | 'unclear' | 'no'; readonly place: CitedPlace }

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

/** The opened citation, for the image area. */
export function useCitation(): CitationView | undefined {
  return useSyncExternalStore(subscribe, () => shown)
}
