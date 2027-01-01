import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { scenarioArtifact } from '@pji-workbench/test-corpus'
import { expect, type Locator, type Page, test } from '@playwright/test'

import { markedPage, pagesPdf } from '../../../apps/science/tests/paper-files.js'
import { paperPdf } from '../../../packages/imaging/tests/evidence-files.js'
import { attachScenarioEvidence } from './support/scenario-evidence.js'
import { chooseFromMenu, openSample, openWorkbench, panelButton } from './support/workbench.js'

/** The Lab reads the place again before it says so. On a busy machine that took 3 to 5 s. */
const CHECKED = { timeout: 20_000 }

const PAPER = 'takehara.plos-0232992'
const PLOS = 'apps/science/public/examples/corpus/plos-0232992.pdf'
const GOLD = 'apps/science/public/examples/corpus/gold-hrtem-crop.gsf'

const problems: string[] = []

test.beforeEach(async ({ page }) => {
  problems.length = 0
  page.on('pageerror', (error) => problems.push(error.message))
  await openWorkbench(page)
})
test.afterEach(() => {
  expect(problems).toEqual([])
})

const pdf = (name: string, bytes: Uint8Array) => ({
  name,
  mimeType: 'application/pdf',
  buffer: Buffer.from(bytes),
})
const choose = (page: Page, ...files: ReturnType<typeof pdf>[]) =>
  page.getByLabel('Choose local scientific files').setInputFiles(files)

const room = (page: Page): Locator => page.locator('.paper-room')
const openFile = (page: Page): Locator => page.locator('.open-file')
const image = (page: Page): Locator => page.getByRole('img', { name: /Scientific image viewport/u })

async function showsPaper(page: Page, name: string): Promise<void> {
  await expect(openFile(page)).toContainText(name, { timeout: 20_000 })
  await expect(openFile(page).locator('.context-chip')).toHaveText('Paper')
  await expect(room(page)).toHaveAttribute('data-settled', 'true', { timeout: 20_000 })
}

/** Draws on the page between two places, in points from its top left corner. */
async function drawRegion(page: Page, pageWidth: number, from: number[], to: number[]) {
  await page.getByRole('button', { name: 'Region', exact: true }).click()
  const box = await room(page).boundingBox()
  const sheet = (await room(page).getAttribute('data-sheet')) ?? ''
  const [x = 0, y = 0, width = 0] = sheet.split(' ').map(Number)
  const ratio = await page.evaluate(() => devicePixelRatio)
  const at = ([across = 0, down = 0]: number[]) =>
    [
      (box?.x ?? 0) + (x + (across * width) / pageWidth) / ratio,
      (box?.y ?? 0) + (y + (down * width) / pageWidth) / ratio,
    ] as const
  await page.mouse.move(...at(from))
  await page.mouse.down()
  await page.mouse.move(...at(to), { steps: 3 })
  await page.mouse.up()
}

async function savedCitation(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save citation' }).click(),
  ])
  return {
    name: download.suggestedFilename(),
    mimeType: 'application/json',
    buffer: await readFile(await download.path()),
  }
}

test('@scenario opens the example paper, cites a panel of Figure 2 and finds it again', async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000)
  const artifact = scenarioArtifact(PAPER)
  try {
    await panelButton(page, 'Examples').click()
    const gallery = page.getByRole('dialog', { name: 'Example library' })
    await gallery.getByRole('searchbox', { name: 'Search' }).fill(artifact.scenarioTitle)
    await gallery.getByRole('button', { name: 'Open example', exact: true }).click()
    await expect(gallery).toBeHidden({ timeout: 30_000 })
    await showsPaper(page, 'plos-0232992.pdf')
    await expect(page.getByText('of 8', { exact: true })).toBeVisible()
    await expect(page.getByRole('status', { name: 'Workbench status' })).toContainText(
      'PLOS ONE · Takehara and others · CC BY 4.0',
    )

    // The example opens at its figure, ready to draw. A click on the figure needs the Move tool.
    await expect(page.getByRole('textbox', { name: 'Page' })).toHaveValue('4')
    await page
      .getByRole('toolbar', { name: 'Page tools' })
      .getByRole('button', { name: 'Move' })
      .click()
    await expect(room(page)).toHaveAttribute('data-settled', 'true', { timeout: 20_000 })
    const panel = page.getByRole('region', { name: 'Inspector' })
    await page.locator('.paper-figure').click({ force: true })
    await expect(panel).toContainText('2220 × 1521 px, JPEG')
    await page.getByRole('button', { name: 'Fit page' }).click()
    await expect(room(page)).toHaveAttribute('data-settled', 'true', { timeout: 20_000 })

    // Where the corpus says that panel C lies.
    await drawRegion(page, 612, [446.2, 285.5], [571.7, 458])
    await expect(panel.locator('.paper-chip')).toHaveText('Page region')
    await page.getByRole('button', { name: 'Cite', exact: true }).click()
    await expect(panel).toContainText('Citation checked against the file', CHECKED)
    const citation = await savedCitation(page)

    await page.getByRole('button', { name: 'Close paper' }).click()
    await expect(room(page)).toHaveCount(0)
    await expect(openFile(page)).toHaveCount(0)

    // The file and its citation, chosen together.
    await choose(page, citation, pdf('copy.pdf', await readFile(PLOS)))
    await showsPaper(page, 'copy.pdf')
    await expect(panel).toContainText('This file matches the citation', CHECKED)
    await expect(page.getByRole('textbox', { name: 'Page' })).toHaveValue('4')
  } finally {
    await attachScenarioEvidence(page, testInfo, artifact, {
      capabilities: ['paper.cite-and-check'],
    })
  }
})

test('lies over the image and gives it back', async ({ page }) => {
  await openSample(page)
  const name = (await openFile(page).textContent()) ?? ''
  await choose(page, pdf('paper.pdf', paperPdf()))
  await showsPaper(page, 'paper.pdf')
  await expect(image(page)).toHaveCount(0)
  // No command reaches the image that nobody sees.
  await page.keyboard.press('Control+k')
  await page.getByRole('combobox', { name: 'Search commands' }).fill('fit')
  await expect(page.getByRole('option', { name: /fit/iu }).first()).toBeDisabled()
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Close paper' }).click()
  await expect(image(page)).toBeVisible()
  await expect(openFile(page)).toHaveText(name)

  // An image takes the place of a paper.
  await choose(page, pdf('paper.pdf', paperPdf()))
  await showsPaper(page, 'paper.pdf')
  const chooser = page.waitForEvent('filechooser')
  await page.keyboard.press('Control+o')
  await (await chooser).setFiles(GOLD)
  await expect(room(page)).toHaveCount(0)
  await expect(image(page)).toBeVisible()
  await expect(openFile(page)).toContainText('gold-hrtem-crop.gsf')
})

test('stops opening also while the code of the view is still on its way', async ({ page }) => {
  await openSample(page)
  const name = (await openFile(page).textContent()) ?? ''
  let arrive = (): void => undefined
  const late = new Promise<void>((resolve) => {
    arrive = resolve
  })
  await page.route(/paper-view/u, async (route) => {
    await late
    await route.continue()
  })
  await choose(page, pdf('paper.pdf', paperPdf()))
  const bar = page.locator('.paper-opening')
  await expect(bar).toContainText('Opening paper.pdf')
  // The image before stays and works.
  await expect(image(page)).toBeVisible()
  await bar.getByRole('button', { name: 'Cancel' }).click()
  await expect(bar).toHaveCount(0)
  arrive()
  await expect(openFile(page)).toHaveText(name)
  await choose(page, pdf('paper.pdf', paperPdf()))
  await showsPaper(page, 'paper.pdf')
})

test('keeps the image when a paper does not open', async ({ page }) => {
  await openSample(page)
  const name = (await openFile(page).textContent()) ?? ''
  await choose(page, pdf('broken.pdf', Buffer.from('%PDF-1.7\nnothing else')))
  await expect(page.getByRole('alert')).toContainText('Could not open broken.pdf')
  await expect(page.getByRole('alert')).toContainText('This PDF is damaged and cannot be opened.')
  await expect(openFile(page)).toHaveText(name)
  await expect(image(page)).toBeVisible()
})

test('knows a PDF by its first bytes, also when it is dropped', async ({ page }) => {
  await choose(page, { ...pdf('figure.bin', paperPdf()), mimeType: 'application/octet-stream' })
  await showsPaper(page, 'figure.bin')

  const data = await page.evaluateHandle(
    (bytes) => {
      const transfer = new DataTransfer()
      const binary = Uint8Array.from(atob(bytes), (letter) => letter.charCodeAt(0))
      transfer.items.add(new File([binary], 'dropped.pdf', { type: 'application/pdf' }))
      return transfer
    },
    Buffer.from(pagesPdf(Array.from({ length: 20 }, (_, index) => markedPage(index + 1)))).toString(
      'base64',
    ),
  )
  await page
    .getByRole('region', { name: 'Image viewport' })
    .dispatchEvent('drop', { dataTransfer: data })
  await showsPaper(page, 'dropped.pdf')
  await expect(page.getByText('of 20', { exact: true })).toBeVisible()
})

test('says why a citation is damaged, and keeps the paper', async ({ page }) => {
  await choose(page, pdf('paper.pdf', paperPdf()))
  await showsPaper(page, 'paper.pdf')
  await drawRegion(page, 612, [60, 70], [330, 120])
  await page.getByRole('button', { name: 'Cite', exact: true }).click()
  const citation = await savedCitation(page)
  const json = JSON.parse(citation.buffer.toString())
  json.regions[0].x = 1e6
  await choose(page, { ...citation, buffer: Buffer.from(JSON.stringify(json)) })
  const alert = page.getByRole('alert')
  await expect(alert).toContainText(
    /This citation is damaged: "x" must be a whole number from 0 to \d+\. Nothing was checked\./u,
  )
  await expect(alert).not.toContainText('cite()')
  await showsPaper(page, 'paper.pdf')
})

test('checks the same citation in another file', async ({ page }) => {
  await choose(page, pdf('value.pdf', paperPdf({ depth: '85' })))
  await showsPaper(page, 'value.pdf')
  await drawRegion(page, 612, [60, 70], [330, 120])
  await page.getByRole('button', { name: 'Cite', exact: true }).click()
  const citation = await savedCitation(page)
  const panel = page.getByRole('region', { name: 'Inspector' })

  await choose(page, pdf('paper.pdf', paperPdf()))
  await showsPaper(page, 'paper.pdf')
  await choose(page, citation)
  await expect(panel).toContainText('This file does not match the citation')
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Choose another file' }).click(),
  ])
  await chooser.setFiles(pdf('value.pdf', paperPdf({ depth: '85' })))
  await showsPaper(page, 'value.pdf')
  await expect(panel).toContainText('This file matches the citation', CHECKED)

  // A person who closes the citation is done with it.
  await page.getByRole('button', { name: 'Close citation' }).click()
  await choose(page, pdf('paper.pdf', paperPdf()))
  await showsPaper(page, 'paper.pdf')
  await expect(panel).toContainText('Draw a region on the page')
})

test('reaches the panel in a narrow window', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 900 })
  await choose(page, pdf('paper.pdf', paperPdf()))
  await showsPaper(page, 'paper.pdf')
  const panel = page.getByRole('region', { name: 'Inspector' })
  await expect(panel).toBeHidden()
  await drawRegion(page, 612, [60, 70], [330, 120])
  await page.getByRole('button', { name: 'Open the panel' }).click()
  await expect(panel.getByRole('tab', { name: 'Place' })).toBeFocused()
  await page.getByRole('button', { name: 'Cite', exact: true }).click()
  await expect(panel).toContainText('Citation checked against the file', CHECKED)
  await page.getByRole('button', { name: 'Close panel' }).click()
  await expect(panel).toBeHidden()
  await expect(page.getByRole('button', { name: 'Open the panel' })).toBeFocused()
})

test('shows the whole label of a region at the right edge of a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await choose(page, pdf('paper.pdf', paperPdf()))
  await showsPaper(page, 'paper.pdf')
  await drawRegion(page, 612, [420, 300], [590, 420])
  const label = page.locator('.paper-tag')
  await expect(label).toContainText(/Page region.*mm/u)
  const box = await label.boundingBox()
  if (box === null) throw new Error('The label is on the screen.')
  expect(box.x).toBeGreaterThan(44)
  expect(box.x + box.width).toBeLessThanOrEqual(390)
})

test('shows a panel beside its original file, and beside a file of a person', async ({ page }) => {
  await openSample(page)
  const before = (await openFile(page).textContent()) ?? ''
  await choose(page, pdf('figure paper.pdf', await readFile(PLOS)))
  await showsPaper(page, 'figure paper.pdf')
  await page.getByRole('button', { name: 'Page 4, 1 picture' }).click()
  await expect(page.getByRole('textbox', { name: 'Page' })).toHaveValue('4')
  await expect(room(page)).toHaveAttribute('data-settled', 'true', { timeout: 20_000 })
  await drawRegion(page, 612, [446.2, 285.5], [571.7, 458])
  const panel = page.getByRole('region', { name: 'Inspector' })
  await page.getByRole('button', { name: 'Open the original, 1.3 MB' }).focus()
  await page.keyboard.press('Enter')

  const sides = page.locator('.paper-compared__name')
  await expect(sides).toHaveText([
    'Panel C of the paper figure paper.pdf',
    'Original file j_petal_3.tif',
  ])
  const second = page.locator('.paper-second')
  await expect(second).toHaveAccessibleName('j_petal_3.tif, 1280 × 1024 px')
  // Gray values of the file, from another decoder. 511 and 512 lie in two tiles.
  const grays = await second.locator('canvas').evaluate((canvas) => {
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error('no canvas')
    const context = canvas.getContext('2d')
    return [
      [0, 0],
      [511, 511],
      [512, 512],
      [640, 300],
      [1279, 959],
    ].map(([x = 0, y = 0]) => context?.getImageData(x, y, 1, 1).data[0])
  })
  expect(grays).toEqual([121, 97, 99, 93, 117])
  await expect(panel).toContainText('The new bar is 3.6 % too short for 10 µm.')
  await expect(panel).toContainText('The Lab did not measure it.')
  // The focus stays where the person works.
  await expect(page.getByRole('button', { name: 'Stop comparing' })).toBeFocused()
  const { violations } = await new AxeBuilder({ page })
    .include('.paper-compared')
    .include('.inspector-panel')
    .analyze()
  expect(violations).toEqual([])
  await expect(panel).toContainText('CC BY 4.0')
  const license = panel.getByRole('link', { name: 'License' })
  await expect(license).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/')

  // The panel fills the left side, and the page is still a page.
  await expect(room(page)).toHaveAttribute('data-settled', 'true', { timeout: 20_000 })
  const [place, left] = [
    await page.locator('.paper-region').boundingBox(),
    await room(page).boundingBox(),
  ]
  if (!place || !left) throw new Error('no region')
  expect(place.x).toBeGreaterThanOrEqual(left.x)
  expect(place.x + place.width).toBeLessThanOrEqual(left.x + left.width)
  expect(Math.max(place.width / left.width, place.height / left.height)).toBeGreaterThan(0.7)

  await page.keyboard.press('Escape')
  await expect(sides).toHaveCount(0)
  await expect(panel.locator('.paper-chip')).toHaveText('Page region')

  // Any other file is only a chosen file. Nothing says that it belongs to the panel.
  const chooser = panel.getByLabel('Choose a file to compare')
  await chooser.setInputFiles('apps/science/public/examples/corpus/gold-hrtem-crop.gsf')
  await expect(sides).toHaveText([
    'Region of page 4 figure paper.pdf',
    'Chosen file gold-hrtem-crop.gsf',
  ])
  await expect(panel).toContainText('It does not check if they belong together.')
  await expect(panel).not.toContainText('scale bar')
  await chooser.setInputFiles(pdf('notes.txt', Buffer.from('no image')))
  await expect(panel.getByRole('alert')).toContainText('Could not open notes.txt.')
  await expect(sides).toHaveCount(0)

  // All of this left the image alone.
  await page.getByRole('button', { name: 'Close paper' }).click()
  await expect(image(page)).toBeVisible()
  await expect(openFile(page)).toHaveText(before)
})

test('a new project starts without the paper', async ({ page }) => {
  await choose(page, pdf('paper.pdf', paperPdf()))
  await showsPaper(page, 'paper.pdf')
  await chooseFromMenu(page, 'Project', 'New')
  await expect(room(page)).toHaveCount(0)
})
