import { focusableElements } from './dialog-keyboard.js'

/** The areas of the window, in the order of F6. */
const AREAS = [
  '.app-bar',
  '.mode-rail',
  '.navigator-panel',
  '.viewport-toolbar',
  '.viewport-stage',
  '.viewer-controls',
  '.inspector-panel',
  '.bottom-panel',
] as const

/** The first thing in an area that can have the focus. In the image area that is the image. */
function firstStop(area: Element | null): HTMLElement | undefined {
  return area instanceof HTMLElement ? focusableElements(area)[0] : undefined
}

export function focusImage(root: ParentNode): void {
  firstStop(root.querySelector('.viewport-stage'))?.focus()
}

/** Gives the focus to the next area, or to the one before. An area that is not open is left out. */
export function focusNextArea(root: ParentNode, step: -1 | 1): void {
  const areas = AREAS.flatMap((selector) => {
    const element = root.querySelector(selector)
    const stop = firstStop(element)
    return element === null || stop === undefined ? [] : [{ element, stop }]
  })
  const current = areas.findIndex(({ element }) => element.contains(document.activeElement))
  const next = current < 0 ? (step > 0 ? 0 : areas.length - 1) : current + step
  areas[(next + areas.length) % areas.length]?.stop.focus()
}
