import { expect, test } from '@playwright/test'
import { openWorkbench, waitForWorkbenchSettled } from './support/workbench.js'

// The imaging Worker answers later than a person clicks. An answer for a plane that is no
// longer on the screen must not change the screen or the project.

const STACK = 'Drifting calibrated stack'

test('an undo stays when the answer for the plane before it comes late', async ({ page }) => {
  // Keeps back the answer to one plane request until the test asks for it.
  await page.addInitScript(() => {
    const held: (() => void)[] = []
    let waiting = false
    let heldRequest: unknown
    Object.assign(window, {
      holdNextPlane: () => {
        waiting = true
      },
      releasePlane: () => {
        for (const deliver of held.splice(0)) deliver()
      },
      heldPlanes: () => held.length,
    })
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
      if (waiting && typeof message === 'object' && message !== null && 'kind' in message) {
        if (message.kind === 'plane.set' && 'requestId' in message) {
          waiting = false
          heldRequest = message.requestId
        }
      }
      Reflect.apply(post, this, [message, ...rest])
    }
    const listen = Worker.prototype.addEventListener
    Worker.prototype.addEventListener = function (
      this: Worker,
      type: string,
      listener: (event: Event) => void,
      ...rest: unknown[]
    ) {
      const late = (event: Event): void => {
        const data: unknown = event instanceof MessageEvent ? event.data : undefined
        const isHeld =
          typeof data === 'object' &&
          data !== null &&
          'requestId' in data &&
          heldRequest !== undefined &&
          data.requestId === heldRequest
        if (isHeld) held.push(() => listener(event))
        else listener(event)
      }
      Reflect.apply(listen, this, [type, type === 'message' ? late : listener, ...rest])
    }
  })
  await openWorkbench(page)
  await page.getByRole('button', { name: 'Examples mode' }).click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  await gallery.getByRole('searchbox', { name: 'Search' }).fill(STACK)
  await gallery
    .locator('.example-card')
    .filter({ has: page.getByRole('heading', { name: STACK }) })
    .getByRole('button', { name: /^Open (?:analyzed )?example$/u })
    .click()
  await expect(gallery).toBeHidden({ timeout: 30_000 })
  await waitForWorkbenchSettled(page)

  const slice = page.getByRole('region', { name: 'Dataset navigation' }).getByRole('slider')
  const undo = page.getByRole('button', { name: 'Undo project change' })
  const redo = page.getByRole('button', { name: 'Redo project change' })
  const first = Number(await slice.inputValue())
  await slice.press('ArrowRight')
  await expect(slice).toHaveValue(String(first + 1))
  await expect(undo).toBeEnabled()
  await waitForWorkbenchSettled(page)

  await page.evaluate('window.holdNextPlane()')
  await slice.press('ArrowRight')
  await expect(slice).toHaveValue(String(first + 2))
  await expect.poll(() => page.evaluate('window.heldPlanes()')).toBe(1)
  await undo.click()
  await expect(slice).toHaveValue(String(first))
  await waitForWorkbenchSettled(page)

  await page.evaluate('window.releasePlane()')
  await page.waitForTimeout(300)
  await waitForWorkbenchSettled(page)
  await expect(slice).toHaveValue(String(first))
  await expect(redo).toBeEnabled()
})
