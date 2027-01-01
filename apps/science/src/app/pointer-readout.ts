/** A name and its value, such as `x` and `7.916 nm`. */
export type ReadoutItem = readonly [name: string, value: string]

/**
 * Write the place under the pointer into the line at the bottom. The pointer moves far more often
 * than React should draw, so this changes the page directly.
 */
export function writeReadout(element: HTMLElement | null, items: readonly ReadoutItem[]): void {
  if (element === null) return
  element.replaceChildren(
    ...items.map(([name, value]) => {
      const item = document.createElement('span')
      const strong = document.createElement('b')
      strong.textContent = value
      item.append(`${name} `, strong)
      return item
    }),
  )
}
