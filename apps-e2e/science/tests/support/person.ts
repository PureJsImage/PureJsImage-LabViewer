import { expect, type Locator, type Page } from '@playwright/test'

/** What a person does with the Lab. Both ways lead to the same things on the screen. */
export interface Person {
  /** Uses a button, a tab, a link or an entry of a menu. */
  readonly press: (target: Locator) => Promise<void>
  /** Puts other text into a field. */
  readonly write: (field: Locator, text: string) => Promise<void>
}

/** Rows that are one stop of the Tab key, with arrow keys inside. */
const ROWS =
  '[role="toolbar"], [role="tablist"], [role="menu"], nav[aria-label="Panels"], nav[aria-label="Pages"]'

/**
 * Goes to a control with the Tab key, and with the arrow keys inside of a row. Behind the last
 * control of a page comes the browser. Where a test has none, F6 goes on with the next area.
 */
export async function reach(target: Locator): Promise<void> {
  const page = target.page()
  await expect(target).toBeVisible()
  let last = -1
  for (let step = 0; step < 80; step += 1) {
    const { at, near } = await target.evaluate((element, rows) => {
      const now = document.activeElement
      const place = Array.from(document.querySelectorAll('*')).indexOf(now ?? document.body)
      const answer = (how: 'here' | 'away' | 'below' | 'beside') => ({ at: place, near: how })
      if (element === now) return answer('here')
      const row = element.closest(rows)
      if (row === null || !row.contains(now)) return answer('away')
      return answer(row.matches('[role="menu"], nav') ? 'below' : 'beside')
    }, ROWS)
    if (near === 'here') return
    const next = at === last ? 'F6' : 'Tab'
    last = at
    await page.keyboard.press(
      near === 'away' ? next : near === 'below' ? 'ArrowDown' : 'ArrowRight',
    )
    // The focus can come one frame after the key. A person sees it before the next key.
    await page
      .waitForFunction(
        (before) =>
          Array.from(document.querySelectorAll('*')).indexOf(
            document.activeElement ?? document.body,
          ) !== before,
        at,
        { timeout: 500 },
      )
      .catch(() => undefined)
  }
  throw new Error(`The keyboard does not reach ${target}`)
}

export const byMouse: Person = {
  press: (target) => target.click(),
  write: async (field, text) => {
    await field.click({ clickCount: 3 })
    await field.page().keyboard.type(text)
  },
}

export const byKeyboard: Person = {
  press: async (target) => {
    await reach(target)
    await target.page().keyboard.press('Enter')
  },
  write: async (field, text) => {
    await reach(field)
    await field.page().keyboard.press('ControlOrMeta+a')
    await field.page().keyboard.type(text)
  },
}

/** Uses a control that opens the file dialog of the computer, and chooses files there. */
export async function chooseFrom(
  page: Page,
  open: () => Promise<void>,
  ...files: readonly { name: string; buffer: Buffer }[]
): Promise<void> {
  const [dialog] = await Promise.all([page.waitForEvent('filechooser'), open()])
  await dialog.setFiles(files.map((file) => ({ ...file, mimeType: 'application/octet-stream' })))
}
