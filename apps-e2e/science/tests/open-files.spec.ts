import { readFile } from 'node:fs/promises'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { citedByLibrary } from '../../../packages/imaging/tests/cited-by-library.js'
import { gsfFile, paperPdf } from '../../../packages/imaging/tests/evidence-files.js'
import { enviFiles } from '../../../packages/imaging/tests/open-files.js'
import { dropFiles, selectFiles } from './support/regions.js'
import { openWorkbench, waitForWorkbenchSettled } from './support/workbench.js'

/** The Lab reads the place again before it says so. On a busy machine that took 3 to 5 s. */
const CHECKED = { timeout: 20_000 }

// The names say nothing about the files, because people rename them.
const data = () => new File([gsfFile()], 'measured.txt')
const paper = () => new File([paperPdf()], 'figure.bin')
const ofData = async () =>
  new File(
    [
      await citedByLibrary(gsfFile(), {
        name: 'ramp.gsf',
        region: { x: 4, y: 8, width: 10, height: 8 },
        measure: 'mean',
      }),
    ],
    'number.txt',
  )
const ofPaper = async () =>
  new File(
    [
      await citedByLibrary(paperPdf(), {
        name: 'paper.pdf',
        page: 1,
        region: { x: 60, y: 70, width: 270, height: 50 },
      }),
    ],
    'place.txt',
  )

const opened = (page: Page): Locator => page.getByRole('region', { name: 'Opened citation' })
const inspector = (page: Page): Locator => page.getByRole('region', { name: 'Inspector' })
const openFile = (page: Page): Locator => page.locator('.open-file')
const image = (page: Page): Locator => page.getByRole('img', { name: /Scientific image viewport/u })

async function showsPaper(page: Page, name: string): Promise<void> {
  await expect(openFile(page)).toContainText(name, CHECKED)
  await expect(openFile(page).locator('.context-chip')).toHaveText('Paper')
  await expect(page.locator('.paper-room')).toHaveAttribute('data-settled', 'true', CHECKED)
}

async function chooseCited(page: Page, file: File): Promise<void> {
  await opened(page)
    .getByLabel('Cited file')
    .setInputFiles({
      name: file.name,
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(await file.arrayBuffer()),
    })
}

test.beforeEach(({ page }) => openWorkbench(page))
test.afterEach(({ page }) => expect(page.getByRole('alert')).toHaveCount(0))

for (const [way, open] of [
  ['chosen', selectFiles],
  ['dropped', dropFiles],
] as const) {
  test(`opens a citation of data that is ${way} alone, and then its file`, async ({ page }) => {
    await open(page, await ofData())
    await expect(opened(page)).toContainText('This citation needs ramp.gsf, 4848 bytes.')
    await chooseCited(page, data())
    await expect(opened(page)).toContainText('This file matches the citation', CHECKED)
    await waitForWorkbenchSettled(page)
    await expect(openFile(page)).toContainText('measured.txt')
    await expect(opened(page).getByRole('row', { name: /^Mean/u })).toHaveText('Mean9.9389.938')
  })

  test(`opens a citation of a paper that is ${way} alone, and then the paper`, async ({ page }) => {
    await open(page, await ofPaper())
    await expect(opened(page)).toContainText('This citation needs paper.pdf')
    await chooseCited(page, paper())
    await showsPaper(page, 'figure.bin')
    await expect(inspector(page)).toContainText('This file matches the citation', CHECKED)
    await expect(inspector(page)).toContainText('Saved asplace.txt')
    // The paper answers for its citation now. Nothing of it stays behind.
    await page.getByRole('button', { name: 'Close paper' }).click()
    await expect(openFile(page)).toHaveCount(0)
    await expect(opened(page)).toHaveCount(0)
  })

  test(`opens a paper that is ${way}`, async ({ page }) => {
    await open(page, paper())
    await showsPaper(page, 'figure.bin')
  })

  test(`opens a paper that is ${way} with its citation`, async ({ page }) => {
    await open(page, await ofPaper(), paper())
    await showsPaper(page, 'figure.bin')
    await expect(inspector(page)).toContainText('This file matches the citation', CHECKED)
  })

  test(`opens data that is ${way} with its citation`, async ({ page }) => {
    await open(page, await ofData(), data())
    await expect(opened(page)).toContainText('This file matches the citation', CHECKED)
    await waitForWorkbenchSettled(page)
    await expect(openFile(page)).toContainText('measured.txt')
    await expect(opened(page)).toContainText('This file matches the citation')
  })

  test(`opens an inventory that is ${way}`, async ({ page }) => {
    const inventory = await readFile('packages/imaging/tests/fixtures/scan-control.json')
    await open(page, new File([inventory], 'inventory.json'))
    await expect(page.getByRole('dialog', { name: 'Review scan inventory' })).toBeVisible()
  })

  test(`opens an image that is ${way} with its other file`, async ({ page }) => {
    const [header, samples] = enviFiles({ width: 8, height: 6, bands: 3 })
    await open(page, samples, header)
    await waitForWorkbenchSettled(page)
    await expect(openFile(page)).toContainText('scan.hdr')
    await expect(image(page)).toBeVisible()
  })
}

test('says so when data and a citation do not belong together', async ({ page }) => {
  await selectFiles(page, await ofData(), new File([gsfFile(50)], 'ramp.gsf'))
  await expect(opened(page)).toContainText('This file does not match the citation', CHECKED)
  await waitForWorkbenchSettled(page)
  await expect(openFile(page)).toContainText('ramp.gsf')
  await opened(page).getByRole('button', { name: 'Close citation' }).click()
})

test('closes a citation with its file, and keeps one that waits for its file', async ({ page }) => {
  const other = (value: number) => new File([gsfFile(value)], `other-${value}.gsf`)
  await selectFiles(page, await ofData(), data())
  await expect(opened(page)).toContainText('This file matches the citation', CHECKED)
  await expect(openFile(page)).toContainText('measured.txt')
  await selectFiles(page, other(50))
  await expect(openFile(page)).toContainText('other-50.gsf')
  await expect(opened(page)).toHaveCount(0)

  await selectFiles(page, await ofData())
  await expect(opened(page)).toContainText('This citation needs ramp.gsf')
  await selectFiles(page, other(60))
  await expect(openFile(page)).toContainText('other-60.gsf')
  await waitForWorkbenchSettled(page)
  await expect(opened(page)).toContainText('This citation needs ramp.gsf')
})

test('closes a paper for a citation that is about data', async ({ page }) => {
  await selectFiles(page, data())
  // The empty page is settled too. Without the image the paper would take its place.
  await expect(image(page)).toBeVisible()
  await waitForWorkbenchSettled(page)
  await selectFiles(page, paper())
  await showsPaper(page, 'figure.bin')
  await dropFiles(page, await ofData())
  // The image before is back, and it is the cited file.
  await expect(opened(page)).toContainText('This file matches the citation', CHECKED)
  await expect(openFile(page)).toContainText('measured.txt')
  await expect(image(page)).toBeVisible()
})

test('opens only the last file when two are chosen quickly', async ({ page }) => {
  await selectFiles(page, paper())
  await selectFiles(page, new File([gsfFile(50)], 'first.gsf'))
  await selectFiles(page, new File([gsfFile()], 'second.gsf'))
  await expect(openFile(page)).toContainText('second.gsf')
  await waitForWorkbenchSettled(page)
  await expect(openFile(page)).toContainText('second.gsf')
  await expect(openFile(page).locator('.context-chip')).not.toHaveText('Paper')
})
