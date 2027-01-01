import type { RoiTool } from '@pji-workbench/domain-science'

/** The letter of each tool. */
export const TOOL_KEYS: Readonly<Record<Exclude<RoiTool, 'polyline'>, string>> = {
  select: 'V',
  point: 'P',
  line: 'L',
  rectangle: 'R',
  ellipse: 'E',
  polygon: 'G',
}

/** What a single key does while the image, or nothing, has the focus. */
export type ImageKey =
  | Readonly<{ kind: 'tool'; tool: RoiTool }>
  | Readonly<{ kind: 'zoom'; factor: number }>
  | Readonly<{ kind: 'plane'; step: -1 | 1 }>
  | Readonly<{ kind: 'close-spectrum' }>

export function imageKey(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>,
): ImageKey | undefined {
  if (event.ctrlKey || event.metaKey || event.altKey) return undefined
  const key = event.key.toUpperCase()
  for (const [tool, letter] of Object.entries(TOOL_KEYS))
    if (letter === key) return { kind: 'tool', tool: tool as keyof typeof TOOL_KEYS }
  switch (key) {
    case '+':
    case '=':
      return { kind: 'zoom', factor: 1.25 }
    case '-':
      return { kind: 'zoom', factor: 0.8 }
    case ']':
    case 'PAGEDOWN':
      return { kind: 'plane', step: 1 }
    case '[':
    case 'PAGEUP':
      return { kind: 'plane', step: -1 }
    case 'S':
      return { kind: 'close-spectrum' }
    default:
      return undefined
  }
}

/** True where a single letter is for the image: on it, on its tools, or nowhere. */
export function isForImage(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return true
  if (document.querySelector('[role="dialog"][aria-modal="true"], dialog:modal') !== null)
    return false
  return (
    target === document.body ||
    (target.closest('.viewport-panel') !== null &&
      target.closest('input, textarea, select, [contenteditable], [popover]') === null)
  )
}
