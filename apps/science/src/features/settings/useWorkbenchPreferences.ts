import type { CSSProperties } from 'react'
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'

import {
  defaultRightPanelWidth,
  WIDE_WINDOW,
  type WorkbenchPreferenceStore,
  type WorkbenchPreferences,
} from '../../preferences.js'

function watchWindowWidth(onChange: () => void): () => void {
  const wide = window.matchMedia(WIDE_WINDOW)
  wide.addEventListener('change', onChange)
  return () => wide.removeEventListener('change', onChange)
}

export function useWorkbenchPreferences(store: WorkbenchPreferenceStore) {
  const [stored, setStored] = useState(() => store.load())
  const wideWindow = useSyncExternalStore(
    watchWindowWidth,
    () => window.matchMedia(WIDE_WINDOW).matches,
  )
  const updatePreferences = useCallback(
    (update: Partial<WorkbenchPreferences>, persist = true): void => {
      setStored((current) => {
        const next = { ...current, ...update }
        if (persist) store.save(next)
        return next
      })
    },
    [store],
  )
  const preferences = useMemo(
    () => ({
      ...stored,
      rightPanelWidth: stored.rightPanelWidth ?? defaultRightPanelWidth(wideWindow),
    }),
    [stored, wideWindow],
  )
  const preferenceStyle = useMemo(
    () =>
      ({
        '--left-panel-width': `${preferences.leftPanelWidth}px`,
        '--right-panel-width': `${preferences.rightPanelWidth}px`,
        '--bottom-panel-height': `${preferences.bottomPanelHeight}px`,
      }) as CSSProperties,
    [preferences],
  )
  return { preferences, preferenceStyle, updatePreferences } as const
}

export type WorkbenchSettings = ReturnType<typeof useWorkbenchPreferences>
