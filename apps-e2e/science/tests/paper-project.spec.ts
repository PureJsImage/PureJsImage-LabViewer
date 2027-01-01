import { resolve } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { gsfFile, paperPdf } from '../../../packages/imaging/tests/evidence-files.js'
import { curveFile } from './support/curve.js'
import { held, holdNext, keepAnswersBack, release } from './support/late-answers.js'
import { draw, openFiles, selectFiles } from './support/regions.js'
import {
  chooseFromMenu,
  openSample,
  openWorkbench,
  saveProject,
  waitForWorkbenchSettled,
} from './support/workbench.js'

// A paper, and a spectrum without an image, are views. They are no part of a project.

const HEIGHTS = resolve('apps/science/public/registered-control/image.gsf')
const ramp = () => new File([gsfFile()], 'ramp.gsf')
const views = [
  { file: () => new File([paperPdf()], 'paper.pdf'), close: 'Close the paper' },
  { file: curveFile, close: 'Close the spectrum' },
] as const

const openFile = (page: Page): Locator => page.locator('.open-file')
const image = (page: Page): Locator => page.getByRole('img', { name: /Scientific image viewport/u })
const undo = (page: Page): Locator => page.getByRole('button', { name: 'Undo', exact: true })
const regions = (page: Page): Locator =>
  page.getByRole('list', { name: 'Regions of interest' }).getByRole('listitem')

async function cover(page: Page, file: File): Promise<void> {
  await selectFiles(page, file)
  await expect(openFile(page)).toContainText(file.name, { timeout: 20_000 })
  await expect(image(page)).toHaveCount(0)
}

test.beforeEach(async ({ page }) => {
  await keepAnswersBack(page)
  await openWorkbench(page)
})

for (const { close, file } of views) {
  test(`undo waits for the image: ${close}`, async ({ page }) => {
    await openFiles(page, ramp())
    await draw(page, 'Rectangle', [4, 8], [14, 16])
    await expect(regions(page)).toHaveCount(1)
    await draw(page, 'Point', [20.5, 20.5])
    await expect(regions(page)).toHaveCount(2)
    await undo(page).click()
    await expect(regions(page)).toHaveCount(1)
    await waitForWorkbenchSettled(page)

    await cover(page, file())
    await expect(undo(page)).toBeDisabled()
    await undo(page).locator('..').hover()
    await expect(page.getByRole('tooltip', { name: `${close} to undo` })).toBeVisible()
    const redo = page.getByRole('button', { name: 'Redo', exact: true })
    await expect(redo).toBeDisabled()
    await page.keyboard.press('Control+z')
    await page.keyboard.press('Control+Shift+z')
    await page.keyboard.press('Control+k')
    await page.getByRole('combobox', { name: 'Search commands' }).fill('undo')
    await expect(page.getByRole('option', { name: /^Undo/u })).toBeDisabled()
    await page.keyboard.press('Escape')

    await page.getByRole('button', { name: /^Close (?:paper|spectrum)$/u }).click()
    await expect(image(page)).toBeVisible()
    await page.getByRole('tab', { name: 'Measure', exact: true }).click()
    await expect(regions(page)).toHaveCount(1)
    await redo.click()
    await expect(regions(page)).toHaveCount(2)
  })

  test(`a saved project takes the place of the view: ${close}`, async ({ page }) => {
    await openSample(page)
    await saveProject(page)
    const name = (await openFile(page).textContent()) ?? ''
    await cover(page, file())
    // A copy is the same work under another name, so the view stays.
    await chooseFromMenu(page, 'Project', 'Save as')
    await expect(page.getByText('Saved on this device', { exact: true })).toBeVisible()
    await expect(openFile(page)).toContainText(file().name)
    // This is the project that is open already.
    await chooseFromMenu(page, 'Project', 'Open project')
    await page
      .getByRole('dialog', { name: 'Saved projects' })
      .locator('.recent-project')
      .first()
      .click()
    await expect(image(page)).toBeVisible()
    await expect(openFile(page)).toHaveText(name)

    await cover(page, file())
    await chooseFromMenu(page, 'Project', 'New')
    await expect(openFile(page)).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Open a scientific image' })).toBeVisible()
  })

  test(`a project gets its file back under the view: ${close}`, async ({ page }) => {
    await page.getByLabel('Choose local scientific files').setInputFiles(HEIGHTS)
    await expect(image(page)).toBeVisible()
    await waitForWorkbenchSettled(page)
    await draw(page, 'Rectangle', [1, 1], [4, 4])
    await expect(regions(page)).toHaveCount(1)
    const downloading = page.waitForEvent('download')
    await chooseFromMenu(page, 'Project', 'Export')
    const project = await (await downloading).path()
    await chooseFromMenu(page, 'Project', 'New')
    await page.getByLabel('Import PureJsImage Lab project').setInputFiles(project)
    const missing = page.getByRole('heading', { name: 'This project needs image.gsf' })
    await expect(missing).toBeVisible()

    await cover(page, file())
    await page.getByRole('button', { name: /^Close (?:paper|spectrum)$/u }).click()
    await expect(missing).toBeVisible()
    await cover(page, file())
    await page.getByLabel('Rebind local source files').setInputFiles(HEIGHTS)
    await expect(image(page)).toBeVisible()
    await expect(openFile(page)).toContainText('image.gsf')
    await page.getByRole('tab', { name: 'Measure', exact: true }).click()
    await expect(regions(page)).toHaveCount(1)
    await expect(page.getByRole('alert')).toHaveCount(0)
  })
}

test('a file that opens during an undo is the one that stays', async ({ page }) => {
  await openSample(page)
  await openFiles(page, ramp())
  await holdNext(page, 'source.open-sample')
  await undo(page).click()
  await expect.poll(() => held(page)).toBe(1)
  await selectFiles(page, new File([gsfFile(50)], 'later.gsf'))
  await expect(openFile(page)).toContainText('later.gsf')
  await waitForWorkbenchSettled(page)
  await release(page)
  await expect(openFile(page)).toContainText('later.gsf')
  await expect(image(page)).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  // The image can still be read.
  await draw(page, 'Point', [3.5, 0.5])
  await expect(page.getByRole('region', { name: 'Point 1', exact: true })).toContainText('Value 53')
})

test('reading a project can be stopped and started again', async ({ page }) => {
  await openSample(page)
  const name = (await openFile(page).textContent()) ?? ''
  await openFiles(page, ramp())
  await holdNext(page, 'source.open-sample')
  await undo(page).click()
  await expect.poll(() => held(page)).toBe(1)
  await page.getByRole('status').getByRole('button', { name: 'Cancel' }).click()
  await release(page)
  await expect(page.getByRole('heading', { name: /is not open$/u })).toBeVisible()
  await expect(image(page)).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.getByRole('button', { name: 'Open it again' }).click()
  await expect(image(page)).toBeVisible()
  await expect(openFile(page)).toHaveText(name)
})
