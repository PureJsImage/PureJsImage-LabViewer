import { useSyncExternalStore } from 'react'

import type { PaperSession, PaperState } from './paper-session.js'

/** One part of the state. `select` must give the same object as long as nothing changed. */
export function usePaperState<Part>(
  session: PaperSession,
  select: (state: PaperState) => Part,
): Part {
  return useSyncExternalStore(session.subscribe, () => select(session.getState()))
}
