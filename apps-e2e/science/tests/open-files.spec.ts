import { readFile } from 'node:fs/promises'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { citedByLibrary } from '../../../packages/imaging/tests/cited-by-library.js'
import { gsfFile, paperPdf } from '../../../packages/imaging/tests/evidence-files.js'
import { enviFiles } from '../../../packages/imaging/tests/open-files.js'
import { dropFiles, selectFiles } from './support/regions.js'
import { chooseFromMenu, openWorkbench, waitForWorkbenchSettled } from './support/workbench.js'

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

/** An empty project, so that nothing of the way before can pass for the next one. */
async function startAgain(page: Page): Promise<void> {
  await chooseFromMenu(page, 'Project', 'New')
  await expect(openFile(page)).toHaveCount(0)
  await expect(opened(page)).toHaveCount(0)
}

test.beforeEach(({ page }) => openWorkbench(page))
test.afterEach(({ page }) => expect(page.getByRole('alert')).toHaveCount(0))

const WAYS = [
  ['chosen', selectFiles],
  ['dropped', dropFiles],
] as const

test('opens a citation of data alone, chosen and dropped, and then its file', async ({ page }) => {
  for (const [way, open] of WAYS) {
    await open(page, await ofData())
    await expect(opened(page), way).toContainText('This citation needs ramp.gsf, 4848 bytes.')
    await chooseCited(page, data())
    await expect(opened(page), way).toContainText('This file matches the citation', CHECKED)
    await waitForWorkbenchSettled(page)
    await expect(openFile(page), way).toContainText('measured.txt')
    await expect(opened(page).getByRole('row', { name: /^Mean/u }), way).toHaveText(
      'Mean9.9389.938',
    )
    await startAgain(page)
  }
})

test('opens a citation of a paper alone, chosen and dropped, and then the paper', async ({
  page,
}) => {
  for (const [way, open] of WAYS) {
    await open(page, await ofPaper())
    await expect(opened(page), way).toContainText('This citation needs paper.pdf')
    await chooseCited(page, paper())
    await showsPaper(page, 'figure.bin')
    await expect(inspector(page), way).toContainText('This file matches the citation', CHECKED)
    await expect(inspector(page), way).toContainText('Saved asplace.txt')
    // The paper answers for its citation now. Nothing of it stays behind.
    await page.getByRole('button', { name: 'Close paper' }).click()
    await expect(openFile(page), way).toHaveCount(0)
    await expect(opened(page), way).toHaveCount(0)
  }
})

test('opens a paper, alone and with its citation, chosen and dropped', async ({ page }) => {
  for (const [way, open] of WAYS) {
    await open(page, paper())
    await showsPaper(page, 'figure.bin')
    await startAgain(page)
    await open(page, await ofPaper(), paper())
    await showsPaper(page, 'figure.bin')
    await expect(inspector(page), way).toContainText('This file matches the citation', CHECKED)
    await startAgain(page)
  }
})

test('opens data with its citation, chosen and dropped', async ({ page }) => {
  for (const [way, open] of WAYS) {
    await open(page, await ofData(), data())
    await expect(opened(page), way).toContainText('This file matches the citation', CHECKED)
    await waitForWorkbenchSettled(page)
    await expect(openFile(page), way).toContainText('measured.txt')
    await expect(opened(page), way).toContainText('This file matches the citation')
    await startAgain(page)
  }
})

test('opens an image with its other file, and an inventory, chosen and dropped', async ({
  page,
}) => {
  const inventory = await readFile('packages/imaging/tests/fixtures/scan-control.json', 'utf8')
  for (const [way, open] of WAYS) {
    const [header, samples] = enviFiles({ width: 8, height: 6, bands: 3 })
    await open(page, samples, header)
    await waitForWorkbenchSettled(page)
    await expect(openFile(page), way).toContainText('scan.hdr')
    await expect(image(page), way).toBeVisible()
    await startAgain(page)
    await open(page, new File([inventory], 'inventory.json'))
    const review = page.getByRole('dialog', { name: 'Review scan inventory' })
    await expect(review, way).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(review, way).toBeHidden()
  }

  // Without its checksum the same image opens in another way, so the list must not say never.
  const unchecked = inventory
    .replace(/,?\s*"sha256":\s*"[0-9a-f]{64}"/u, '')
    .replace(/"verifiedFiles":\s*1/u, '"verifiedFiles":0')
  await selectFiles(page, new File([unchecked], 'inventory.json'))
  const review = page.getByRole('dialog', { name: 'Review scan inventory' })
  await expect(review).toContainText('A full checksum is missing.')
  await expect(review.getByRole('button', { name: /^image\.gsf/u })).toContainText(
    'Not from this list',
  )
  await page.keyboard.press('Escape')
})

test('a list stays open when it is chosen right after the one before was closed', async ({
  page,
}) => {
  const inventory = await readFile('packages/imaging/tests/fixtures/scan-control.json', 'utf8')
  await selectFiles(page, new File([inventory], 'inventory.json'))
  const review = page.getByRole('dialog', { name: 'Review scan inventory' })
  await expect(review).toContainText('image.gsf')
  // The browser sends the event of the closed dialog after this function.
  await page.evaluate((text) => {
    document.querySelector<HTMLDialogElement>('dialog[open]')?.close()
    const input = document.querySelector<HTMLInputElement>(
      'input[aria-label="Choose local scientific files"]',
    )
    if (input === null) throw new Error('The page has no input for files')
    const next = new DataTransfer()
    next.items.add(new File([text], 'inventory.json'))
    input.files = next.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }, inventory)
  // Long enough for the late event to arrive.
  await page.waitForTimeout(300)
  await expect(review).toContainText('image.gsf')
  await page.keyboard.press('Escape')
  await expect(review).toBeHidden()
})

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
