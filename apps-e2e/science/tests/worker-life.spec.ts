import { resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { citedByLibrary } from '../../../packages/imaging/tests/cited-by-library.js'
import { gsfFile } from '../../../packages/imaging/tests/evidence-files.js'
import { held, holdNext, keepAnswersBack, release } from './support/late-answers.js'
import { draw, selectFiles } from './support/regions.js'
import {
  chooseFromMenu,
  openAnalysisTask,
  openSample,
  openWorkbench,
  panelButton,
  waitForWorkbenchSettled,
} from './support/workbench.js'

const HEIGHTS = resolve('apps/science/public/registered-control/image.gsf')
/** Longer than the Lab needs to show what it must not show. */
const LATE = 2_500

const image = (page: Page) => page.getByRole('img', { name: /Scientific image viewport/u })
const openFile = (page: Page) => page.locator('.open-file')
const paper = (page: Page) => page.locator('.paper-room')
const chooseHeights = (page: Page) =>
  page.getByLabel('Choose local scientific files').setInputFiles(HEIGHTS)

async function showsHeights(page: Page): Promise<void> {
  await expect(openFile(page)).toContainText('image.gsf')
  await waitForWorkbenchSettled(page)
  await expect(page.getByRole('alert')).toHaveCount(0)
}

async function startPaperExample(page: Page): Promise<void> {
  const tile = page.locator('.start__examples .example-tile').filter({ hasText: /paper/iu })
  await tile.first().locator('.example-tile__open').click()
}

/** The file of the paper stays on its way until the returned function is called. */
async function slowPaper(page: Page): Promise<() => void> {
  let go = (): void => undefined
  const gate = new Promise<void>((done) => {
    go = done
  })
  await page.route('**/*.pdf', async (route) => {
    await gate
    await route.continue()
  })
  return go
}

const crash = (page: Page) =>
  page.evaluate(() => window.__PJI_TEST_CRASH_WORKER__?.().catch(() => undefined))

/** A file together with a saved number of it. */
async function chooseCited(page: Page): Promise<void> {
  const region = { x: 4, y: 8, width: 10, height: 8 }
  const citation = await citedByLibrary(gsfFile(), { name: 'ramp.gsf', region, measure: 'mean' })
  await selectFiles(page, new File([citation], 'number.json'), new File([gsfFile()], 'ramp.gsf'))
}

test.beforeEach(async ({ page }) => {
  await keepAnswersBack(page)
})

test('a file that is chosen while the paper of an example loads stays', async ({ page }) => {
  await openWorkbench(page)
  const go = await slowPaper(page)
  await startPaperExample(page)
  await chooseHeights(page)
  await showsHeights(page)
  go()
  await page.waitForTimeout(LATE)
  await expect(paper(page)).toHaveCount(0)
  await showsHeights(page)
})

test('a new project stays empty while the paper of an example loads', async ({ page }) => {
  await openWorkbench(page)
  const go = await slowPaper(page)
  await startPaperExample(page)
  await chooseFromMenu(page, 'Project', 'New')
  go()
  await page.waitForTimeout(LATE)
  await expect(paper(page)).toHaveCount(0)
  await expect(openFile(page)).toHaveCount(0)
})

test('a paper that is cancelled at the last moment does not open', async ({ page }) => {
  // The last step is the check of the stored figures, which makes a second hash.
  await page.addInitScript(() => {
    const digest = SubtleCrypto.prototype.digest
    let count = 0
    SubtleCrypto.prototype.digest = async function (this: SubtleCrypto, ...args) {
      count += 1
      Object.assign(window, { digests: count })
      if (count >= 2) await new Promise((done) => setTimeout(done, 1_500))
      return Reflect.apply(digest, this, args)
    }
  })
  await openWorkbench(page)
  await startPaperExample(page)
  await expect.poll(() => page.evaluate('window.digests')).toBe(2)
  await page.waitForTimeout(700)
  await page.getByRole('button', { name: 'Cancel' }).first().click()
  await page.waitForTimeout(LATE)
  await expect(paper(page)).toHaveCount(0)
})

test('a new project takes no file whose citation is still checked', async ({ page }) => {
  await openWorkbench(page)
  await holdNext(page, 'citation.read')
  await chooseCited(page)
  await expect.poll(() => held(page)).toBe(1)
  await chooseFromMenu(page, 'Project', 'New')
  await release(page)
  await page.waitForTimeout(LATE)
  await expect(openFile(page)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Open a scientific image' })).toBeVisible()
})

test('a citation stays when the image before it was still opening', async ({ page }) => {
  await openWorkbench(page)
  await holdNext(page, 'source.open-local')
  await chooseHeights(page)
  await expect.poll(() => held(page)).toBe(1)
  await holdNext(page, 'check')
  await chooseCited(page)
  await expect.poll(() => held(page)).toBe(2)
  // The image arrives first, and has the time to open.
  await release(page, 1)
  await page.waitForTimeout(1_000)
  await release(page)
  await expect(openFile(page)).toContainText('ramp.gsf')
  await waitForWorkbenchSettled(page)
  await expect(page.getByRole('region', { name: 'Inspector' })).toContainText('number.json')
  await expect(openFile(page)).toContainText('ramp.gsf')
})

test('an example that opens at a plane does not replace a newer file', async ({ page }) => {
  await openWorkbench(page)
  await holdNext(page, 'plane.set')
  await panelButton(page, 'Examples').click()
  await page
    .getByRole('dialog', { name: 'Example library' })
    .locator('.example-card')
    .filter({ hasText: 'Titan, seen by ALMA' })
    .getByRole('button', { name: 'Open example', exact: true })
    .click()
  await expect.poll(() => held(page)).toBe(1)
  await chooseHeights(page)
  await expect(openFile(page)).toContainText('image.gsf')
  await release(page)
  await page.waitForTimeout(LATE)
  await expect(openFile(page)).toContainText('image.gsf')
})

test('a region that is drawn while the next file takes over says no error', async ({ page }) => {
  await openWorkbench(page)
  await openSample(page)
  await holdNext(page, 'source.close')
  await chooseHeights(page)
  await expect.poll(() => held(page)).toBe(1)
  await draw(page, 'Rectangle', [100, 100], [200, 200])
  await page.waitForTimeout(500)
  await release(page)
  await showsHeights(page)
})

for (const kind of ['source.open-local', 'dataset.open'])
  test(`the Worker ends while a file opens, at ${kind}`, async ({ page }) => {
    await openWorkbench(page)
    await openSample(page)
    await holdNext(page, kind)
    await chooseHeights(page)
    await expect.poll(() => held(page)).toBe(1)
    await crash(page)
    await expect(page.getByRole('alert')).toContainText('Your project is unchanged.')
    await page.getByRole('button', { name: 'Start it again' }).click()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await waitForWorkbenchSettled(page)
    await expect(image(page)).toBeVisible()
    await chooseHeights(page)
    await showsHeights(page)
  })

test('the next file opens after the Worker ended', async ({ page }) => {
  await openWorkbench(page)
  await openSample(page)
  await crash(page)
  await expect(page.getByRole('alert')).toContainText('Your project is unchanged.')
  // This one does not open, so the image before still has to be read again.
  await selectFiles(page, new File(['nothing at all'], 'x.gsf'))
  await page.waitForTimeout(500)
  await expect(page.getByRole('alert')).toContainText('Your project is unchanged.')
  await chooseHeights(page)
  await showsHeights(page)
})

test('the next file opens after the Worker ended at the first one', async ({ page }) => {
  await openWorkbench(page)
  await holdNext(page, 'source.open-local')
  await chooseHeights(page)
  await expect.poll(() => held(page)).toBe(1)
  await crash(page)
  await expect(page.getByRole('alert')).toContainText('Could not open image.gsf')
  await chooseHeights(page)
  await showsHeights(page)
})

test('the next file opens after the code of the Worker did not load', async ({ page }) => {
  let blocked = true
  await page.route(/worker-[^/]*\.js$/iu, (route) => (blocked ? route.abort() : route.continue()))
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('The part of the Lab that reads images')
  blocked = false
  await chooseHeights(page)
  await showsHeights(page)
})

test('a run that is cancelled at its last step shows the result that the Worker still has', async ({
  page,
}) => {
  await openWorkbench(page)
  await panelButton(page, 'Examples').click()
  await page
    .getByRole('dialog', { name: 'Example library' })
    .getByRole('article')
    .filter({ hasText: 'E. coli colony (real SEM)' })
    .getByRole('button', { name: 'Open analyzed example', exact: true })
    .click()
  await expect(page.locator('.result-count')).toHaveText('152 connected regions', {
    timeout: 30_000,
  })
  const task = await openAnalysisTask(page, 'Count particles')
  await expect(task).toContainText(/Needs about/u)
  // The last step gives the result before back to the Worker.
  await holdNext(page, 'analysis.release')
  await task.getByRole('button', { name: 'Count particles', exact: true }).last().click()
  await expect.poll(() => held(page), { timeout: 30_000 }).toBe(1)
  await page.keyboard.press('Escape')
  await release(page)
  await expect(task.getByRole('progressbar')).toHaveCount(0)
  // The result before is gone by now, so the new one is shown. Its table can still be sorted.
  await expect(page.locator('.result-count')).toHaveText('10 objects found')
  const area = page
    .getByRole('region', { name: 'Object measurements' })
    .getByRole('columnheader', { name: /^Area/u })
  await area.getByRole('button').click()
  await expect(area).toHaveAttribute('aria-sort', /ascending|descending/u)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('the citation of an example can be cancelled while its file loads again', async ({ page }) => {
  await openWorkbench(page)
  await panelButton(page, 'Examples').click()
  await page
    .getByRole('dialog', { name: 'Example library' })
    .locator('.example-card')
    .filter({ hasText: 'Titan, seen by ALMA' })
    .getByRole('button', { name: 'Open example', exact: true })
    .click()
  await waitForWorkbenchSettled(page)
  await draw(page, 'Rectangle', [20, 20], [40, 40])
  let asked = 0
  // Nothing of the file arrives.
  await page.route('**/titan-ch3cn.fits', () => {
    asked += 1
  })
  const ended = page.waitForEvent('requestfailed', (request) =>
    request.url().endsWith('titan-ch3cn.fits'),
  )
  const region = page.getByRole('region', { name: 'Rectangle 1', exact: true })
  await region.getByRole('button', { name: 'Cite' }).click()
  await expect.poll(() => asked).toBe(1)
  await region.getByRole('button', { name: 'Cancel' }).click()
  await expect(region.getByRole('button', { name: 'Cite' })).toBeVisible()
  // The rest of the file is not loaded for nobody.
  await ended
})
