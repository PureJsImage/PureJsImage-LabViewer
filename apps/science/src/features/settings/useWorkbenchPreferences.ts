import type { CSSProperties } from 'react'
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'

import {
  defaultBottomPanelHeight,
  defaultRightPanelWidth,
  TALL_WINDOW,
  WIDE_WINDOW,
  type WorkbenchPreferenceStore,
  type WorkbenchPreferences,
} from '../../preferences.js'

function useMedia(query: string): boolean {
  const watch = useCallback(
    (onChange: () => void): (() => void) => {
      const media = window.matchMedia(query)
      media.addEventListener('change', onChange)
      return () => media.removeEventListener('change', onChange)
    },
    [query],
  )
  return useSyncExternalStore(watch, () => window.matchMedia(query).matches)
}

export function useWorkbenchPreferences(store: WorkbenchPreferenceStore) {
  const [stored, setStored] = useState(() => store.load())
  const wideWindow = useMedia(WIDE_WINDOW)
  const tallWindow = useMedia(TALL_WINDOW)
  const usualHeight = defaultBottomPanelHeight(tallWindow, window.innerHeight)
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
      bottomPanelHeight: stored.bottomPanelHeight ?? usualHeight,
      rightPanelWidth: stored.rightPanelWidth ?? defaultRightPanelWidth(wideWindow),
    }),
    [stored, usualHeight, wideWindow],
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
  return { preferences, preferenceStyle, updatePreferences, usualHeight } as const
}

export type WorkbenchSettings = ReturnType<typeof useWorkbenchPreferences>
