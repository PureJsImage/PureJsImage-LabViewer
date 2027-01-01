import { resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { fitsWithTwoImages } from './support/fits.js'
import {
  chooseFromMenu,
  openAnalysisTask,
  openSample,
  openWorkbench,
  panelButton,
  waitForWorkbenchSettled,
} from './support/workbench.js'

// The imaging Worker answers later than a person clicks. An answer for a plane that is no
// longer on the screen must not change the screen or the project.

const HEIGHTS = resolve('apps/science/public/registered-control/image.gsf')
const STACK = 'Drifting calibrated stack'

/** Lets the page keep back the answer to the next request of one kind. */
async function keepAnswersBack(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const held: (() => void)[] = []
    let waiting: string | undefined
    let heldRequest: unknown
    Object.assign(window, {
      holdNext: (kind: string) => {
        waiting = kind
      },
      release: () => {
        for (const deliver of held.splice(0)) deliver()
      },
      held: () => held.length,
    })
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
      if (
        waiting !== undefined &&
        typeof message === 'object' &&
        message !== null &&
        'kind' in message
      ) {
        if (message.kind === waiting && 'requestId' in message) {
          waiting = undefined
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
}
const holdNext = (page: Page, kind: string) => page.evaluate(`window.holdNext('${kind}')`)
const held = (page: Page) => page.evaluate('window.held()')
async function release(page: Page): Promise<void> {
  await page.evaluate('window.release()')
  // Long enough for a wrong answer to arrive.
  await page.waitForTimeout(300)
}

async function openStack(page: Page): Promise<void> {
  await panelButton(page, 'Examples').click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  await gallery.getByRole('searchbox', { name: 'Search' }).fill(STACK)
  await gallery
    .locator('.example-card')
    .filter({ has: page.getByRole('heading', { name: STACK }) })
    .getByRole('button', { name: /^Open (?:analyzed )?example$/u })
    .click()
  await expect(gallery).toBeHidden({ timeout: 30_000 })
  await waitForWorkbenchSettled(page)
}

const image = (page: Page) => page.getByRole('img', { name: /Scientific image viewport/u })

test.beforeEach(async ({ page }) => {
  await keepAnswersBack(page)
  await openWorkbench(page)
})

test('an undo stays when the answer for the plane before it comes late', async ({ page }) => {
  await openStack(page)
  const slice = page.getByRole('region', { name: 'Dataset navigation' }).getByRole('slider')
  const undo = page.getByRole('button', { name: 'Undo', exact: true })
  const redo = page.getByRole('button', { name: 'Redo', exact: true })
  const first = Number(await slice.inputValue())
  await slice.press('ArrowRight')
  await expect(slice).toHaveValue(String(first + 1))
  await expect(undo).toBeEnabled()
  await waitForWorkbenchSettled(page)

  await holdNext(page, 'plane.set')
  await slice.press('ArrowRight')
  await expect(slice).toHaveValue(String(first + 2))
  await expect.poll(() => held(page)).toBe(1)
  await undo.click()
  await expect(slice).toHaveValue(String(first))
  await waitForWorkbenchSettled(page)

  await release(page)
  await waitForWorkbenchSettled(page)
  await expect(slice).toHaveValue(String(first))
  await expect(redo).toBeEnabled()
})

test('a new project stays empty when a file finishes opening late', async ({ page }) => {
  await openStack(page)
  await holdNext(page, 'source.open-local')
  await page.getByLabel('Choose local scientific files').setInputFiles(HEIGHTS)
  await expect.poll(() => held(page)).toBe(1)
  await chooseFromMenu(page, 'Project', 'New')
  await expect(image(page)).toHaveCount(0)
  await release(page)
  await waitForWorkbenchSettled(page)
  await expect(image(page)).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Open a scientific image' })).toBeVisible()
})

test('a new project shows no result of an analysis that ends late', async ({ page }) => {
  await openSample(page)
  await openAnalysisTask(page, 'Find areas past a threshold')
  await holdNext(page, 'analysis.execute')
  await page.getByRole('button', { name: 'Preview threshold' }).click()
  await expect.poll(() => held(page)).toBe(1)
  await chooseFromMenu(page, 'Project', 'New')
  await release(page)
  await openSample(page)
  await openAnalysisTask(page, 'Find areas past a threshold')
  await expect(page.getByText(/Preview ready in/u)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Close preview' })).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a new project stays empty when the file of a saved project opens late', async ({ page }) => {
  await page.getByLabel('Choose local scientific files').setInputFiles(HEIGHTS)
  await expect(image(page)).toBeVisible()
  await waitForWorkbenchSettled(page)
  const downloading = page.waitForEvent('download')
  await chooseFromMenu(page, 'Project', 'Export')
  const project = await (await downloading).path()
  await chooseFromMenu(page, 'Project', 'New')
  await page.getByLabel('Import PureJsImage Lab project').setInputFiles(project)
  await expect(page.getByRole('heading', { name: /must be rebound/u })).toBeVisible()

  await holdNext(page, 'source.open-local')
  await page.getByLabel('Rebind local source files').setInputFiles(HEIGHTS)
  await expect.poll(() => held(page)).toBe(1)
  await chooseFromMenu(page, 'Project', 'New')
  await release(page)
  await expect(image(page)).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
  // The next file opens as usual.
  await openSample(page)
  await expect(image(page)).toBeVisible()
})

test('a new project shows no error of an image that was chosen before', async ({ page }) => {
  await page.getByLabel('Choose local scientific files').setInputFiles({
    name: 'two.fits',
    mimeType: 'application/octet-stream',
    buffer: fitsWithTwoImages(),
  })
  const pick = page.getByRole('combobox', { name: 'Image dataset' })
  await expect(pick).toHaveValue('hdu-0')
  await waitForWorkbenchSettled(page)
  await holdNext(page, 'dataset.open')
  await pick.selectOption('hdu-1')
  await expect.poll(() => held(page)).toBe(1)
  await chooseFromMenu(page, 'Project', 'New')
  await expect(image(page)).toHaveCount(0)
  await release(page)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(image(page)).toHaveCount(0)
})
