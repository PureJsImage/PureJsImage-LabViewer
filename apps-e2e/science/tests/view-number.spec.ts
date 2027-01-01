import { resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { citedByLibrary } from '../../../packages/imaging/tests/cited-by-library.js'
import { gsfFile } from '../../../packages/imaging/tests/evidence-files.js'
import { fitsWithTwoImages } from './support/fits.js'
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

// The imaging Worker answers later than a person clicks. An answer for a plane that is no
// longer on the screen must not change the screen or the project.

const HEIGHTS = resolve('apps/science/public/registered-control/image.gsf')
const STACK = 'Drifting calibrated stack'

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
  await expect(page.getByRole('heading', { name: /^This project needs /u })).toBeVisible()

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

test('a region does not go into a file that opens while it is being saved', async ({ page }) => {
  await openSample(page)
  await holdNext(page, 'analysis.normalize-roi')
  await draw(page, 'Rectangle', [100, 100], [200, 200])
  await expect.poll(() => held(page)).toBe(1)
  await page.getByLabel('Choose local scientific files').setInputFiles(HEIGHTS)
  await expect(page.locator('.open-file')).toContainText('image.gsf')
  await waitForWorkbenchSettled(page)
  await release(page)
  await page.getByRole('tab', { name: 'Measure', exact: true }).click()
  await expect(page.getByText('Rectangle 1')).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a citation with its file stays when the file chosen before opens late', async ({ page }) => {
  await holdNext(page, 'source.open-local')
  await selectFiles(page, new File([gsfFile(50)], 'before.gsf'))
  await expect.poll(() => held(page)).toBe(1)
  await holdNext(page, 'check')
  const region = { x: 4, y: 8, width: 10, height: 8 }
  const citation = await citedByLibrary(gsfFile(), { name: 'ramp.gsf', region, measure: 'mean' })
  await selectFiles(page, new File([citation], 'number.json'), new File([gsfFile()], 'ramp.gsf'))
  await expect.poll(() => held(page)).toBe(2)
  // The older file comes while the citation is compared with its own file.
  await release(page, 1)
  await release(page)
  await expect(page.locator('.open-file')).toContainText('ramp.gsf')
  await waitForWorkbenchSettled(page)
  const opened = page.getByRole('region', { name: 'Opened citation' })
  await expect(opened.locator('[data-verdict]')).toHaveAttribute('data-verdict', 'yes')
  await expect(page.getByRole('alert')).toHaveCount(0)
})
