import { useCallback, useSyncExternalStore } from 'react'

/** Up to this width the side panels lie over the image. `shell.css` has the same number. */
export const PANELS_OVER_IMAGE = '(max-width: 1100px)'
/** Up to this width the line above the image has four tools. `shell.css` has the same number. */
export const FEW_TOOLS = '(max-width: 700px)'

/** Whether the window is that narrow now. */
export function useWindowWidth(query: string): boolean {
  const subscribe = useCallback(
    (changed: () => void) => {
      const media = window.matchMedia(query)
      media.addEventListener('change', changed)
      return () => media.removeEventListener('change', changed)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
}
