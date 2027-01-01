import { readFile } from 'node:fs/promises'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { onScreen } from './support/regions.js'
import {
  openAnalysisTask,
  openSample,
  openWorkbench,
  panelButton,
  waitForWorkbenchSettled,
} from './support/workbench.js'

// The way from the settings to the numbers, and back.

const ECOLI = 'E. coli colony (real SEM)'
const viewport = (page: Page) => page.getByRole('img', { name: /Scientific image viewport/u })
const results = (page: Page) => page.getByTestId('analysis-results')
const headline = (page: Page) => page.locator('.result-count')
const output = (page: Page) => page.getByRole('region', { name: 'Analysis output' })
const table = (page: Page) => page.getByRole('region', { name: 'Object measurements' })
const pages = (page: Page) => page.getByRole('navigation', { name: 'Pages of the table' })

async function openEcoli(page: Page): Promise<void> {
  await panelButton(page, 'Examples').click()
  await page
    .getByRole('dialog', { name: 'Example library' })
    .getByRole('article')
    .filter({ hasText: ECOLI })
    .getByRole('button', { name: 'Open analyzed example', exact: true })
    .click()
  await expect(headline(page)).toHaveText('152 connected regions', { timeout: 30_000 })
  await waitForWorkbenchSettled(page)
}

/** The numbers of one column of the page on the screen. */
async function column(page: Page, title: string): Promise<readonly number[]> {
  const heads = await table(page).getByRole('columnheader').allTextContents()
  const index = heads.findIndex((head) => head.startsWith(title))
  expect(index, title).toBeGreaterThanOrEqual(0)
  const cells = await table(page)
    .locator(`tbody td:nth-child(${index + 1})`)
    .allTextContents()
  return cells.map((text) => Number(text.replace(/\s/gu, '')))
}

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

/** Counts from now on how often the tiles of the image or its colors change. */
async function watchTiles(page: Page): Promise<() => Promise<number>> {
  const changes = await viewport(page).evaluateHandle((canvas) => {
    const seen = { count: 0 }
    new MutationObserver((records) => {
      seen.count += records.length
    }).observe(canvas, { attributeFilter: ['data-tile-count', 'data-overlay-tile-count'] })
    return seen
  })
  return () => changes.evaluate(({ count }) => count)
}

test('shows the row of a region that is clicked in the image, on any page', async ({ page }) => {
  await openEcoli(page)
  // The image stays as it is while the table turns. A click in the meantime would hit nothing.
  const changes = await watchTiles(page)
  await expect(pages(page)).toContainText('1 to 50 of 152')
  await pages(page).getByRole('button', { name: 'Next' }).click()
  await expect(pages(page)).toContainText('51 to 100 of 152')
  const [labels, x, y, width, height, pixels] = [
    await column(page, 'Number'),
    await column(page, 'Center x'),
    await column(page, 'Center y'),
    await column(page, 'Box width'),
    await column(page, 'Box height'),
    await column(page, 'Area'),
  ]
  await pages(page).getByRole('button', { name: 'Previous' }).click()
  await expect(pages(page)).toContainText('1 to 50 of 152')
  expect(await changes()).toBe(0)

  // A wide region that fills its box has its center inside, so a click there hits it.
  const sizes = pixels.map((area, index) => {
    const [boxWidth = 0, boxHeight = 0] = [width[index], height[index]]
    return area > 0.6 * boxWidth * boxHeight ? Math.min(boxWidth, boxHeight) : 0
  })
  const widest = sizes.indexOf(Math.max(...sizes))
  const label = labels[widest] ?? Number.NaN
  // The image is drawn again after each change of the panel, and the regions come after it.
  await expect(viewport(page)).toHaveAttribute('data-overlay-tile-count', '6')
  const [place] = await onScreen(page, [(x[widest] ?? 0) + 0.5, (y[widest] ?? 0) + 0.5])
  if (place === undefined) throw new Error('The image has no place')
  await page.mouse.click(place.x, place.y)
  await expect(viewport(page)).toHaveAttribute('data-last-hit-label', String(label))
  await expect(pages(page)).toContainText('51 to 100 of 152')
  const row = table(page).getByRole('button', { name: `Show object ${label} in the image` })
  await expect(row).toHaveAttribute('aria-pressed', 'true')
  await expect(row).toBeInViewport()
})

test('sorts and filters the whole table, and keeps the count of the result', async ({ page }) => {
  await openEcoli(page)
  const area = table(page).getByRole('columnheader', { name: /^Area/u })
  await area.getByRole('button').click()
  await expect(area).toHaveAttribute('aria-sort', /^(?:ascending|descending)$/u)
  if ((await area.getAttribute('aria-sort')) === 'ascending') await area.getByRole('button').click()
  await expect(area).toHaveAttribute('aria-sort', 'descending')
  // The rows come from the Worker, a moment after the header.
  await expect(async () => {
    const rows = await column(page, 'Area')
    expect(rows).toEqual(rows.toSorted((a, b) => b - a))
  }).toPass({ timeout: 10_000 })
  const sorted = await column(page, 'Area')

  const limit = Math.round(sorted[9] ?? 0)
  const field = page.getByLabel('Area at least, in pixels')
  await field.fill(String(limit))
  await field.press('Enter')
  await expect(results(page)).toContainText(/\b10 of 152/u)
  await expect(headline(page)).toHaveText('152 connected regions')
  await field.fill('')
  await field.press('Enter')
  await expect(pages(page)).toContainText('1 to 50 of 152')
  await expect(results(page)).not.toContainText(/\d+ of 152\D*Number/u)
})

test('saves the page on the screen, and all rows', async ({ page }) => {
  await openEcoli(page)
  const save = async (click: () => Promise<void>): Promise<readonly string[]> => {
    const waiting = page.waitForEvent('download')
    await click()
    const text = await readFile(await (await waiting).path(), 'utf8')
    return text.trim().split('\n')
  }
  const all = await save(() =>
    output(page).getByRole('button', { name: 'Export CSV', exact: true }).click(),
  )
  const one = await save(async () => {
    await output(page).getByRole('button', { name: 'More', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Export this page as CSV' }).click()
  })
  expect(all).toHaveLength(153)
  expect(all[0]).toContain(',pixelArea (pixel²),')
  expect(one).toEqual(all.slice(0, 51))
})

test('closes a preview and shows the result before it', async ({ page }) => {
  await openEcoli(page)
  const canvas = viewport(page)
  const before = await canvas.getAttribute('data-analysis-overlay')
  const task = await openAnalysisTask(page, 'Find areas past a threshold')
  await expect(task.getByRole('button', { name: 'Close preview' })).toHaveCount(0)
  await task.getByLabel('Threshold value').fill('60000')
  await task.getByRole('button', { name: 'Preview threshold' }).click()
  await expect(task).toContainText('It is not saved.')
  await expect(canvas).not.toHaveAttribute('data-analysis-overlay', before ?? '')
  await task.getByRole('button', { name: 'Close preview' }).click()
  await expect(task).toContainText('Preview closed. Nothing was changed.')
  await expect(canvas).toHaveAttribute('data-analysis-overlay', before ?? '')
  await expect(headline(page)).toHaveText('152 connected regions')

  // A preview with numbers of its own takes the place of the table, and gives it back.
  const count = await openAnalysisTask(page, 'Count particles')
  await count.getByLabel('Threshold', { exact: true }).selectOption('manual')
  await count.getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(results(page)).toContainText('Preview, not saved.', { timeout: 30_000 })
  await count.getByRole('button', { name: 'Close preview' }).click()
  await expect(headline(page)).toHaveText('152 connected regions')
  await expect(results(page)).not.toContainText('Preview, not saved.')
  // The table can still be paged, so its result is still there.
  await pages(page).getByRole('button', { name: 'Next' }).click()
  await expect(pages(page)).toContainText('51 to 100 of 152')
})

test('ends a run with Escape, and keeps the result before it', async ({ page }) => {
  await openEcoli(page)
  const task = await openAnalysisTask(page, 'Count particles')
  await expect(task).toContainText(/Needs about/u)
  await task.getByRole('button', { name: 'Count particles', exact: true }).last().click()
  await expect(task.getByRole('progressbar')).toBeVisible()
  // The button that was pressed is gone. The focus went to the one in its place.
  await expect(task.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(task).toContainText('Cancelled. Nothing was changed.')
  await expect(task.getByRole('progressbar')).toHaveCount(0)
  await expect(headline(page)).toHaveText('152 connected regions')
  await expect(
    task.getByRole('button', { name: 'Count particles', exact: true }).last(),
  ).toBeEnabled()
})

test('leads from a result back to the settings that made it', async ({ page }) => {
  await openSample(page)
  const task = await openAnalysisTask(page, 'Count particles')
  const smallest = task.getByLabel('Ignore smaller than')
  await smallest.fill('321')
  await expect(task).toContainText(/Needs about/u)
  await task.getByRole('button', { name: 'Count particles', exact: true }).last().click()
  await expect(headline(page)).toHaveText(/^\d+ objects? found$/u, { timeout: 30_000 })
  await smallest.fill('4')
  await openAnalysisTask(page, 'Surface roughness')
  await page.getByRole('tab', { name: 'Display', exact: true }).click()

  await output(page).getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(smallest).toHaveValue('321')
  await expect(headline(page)).toHaveText(/^\d+ objects? found$/u)
})

test('says what to do before there is a result', async ({ page }) => {
  await openSample(page)
  await panelButton(page, 'Results').click()
  await expect(output(page)).toContainText('No result yet')
  await output(page).getByRole('button', { name: 'Open Analysis' }).click()
  await expect(page.getByRole('tab', { name: 'Analysis', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
})

// The styles of the Analysis tab come later than the others. Their order must not matter.
test('writes the main button of a task as strong as the one of the first screen', async ({
  page,
}) => {
  const weight = (button: Locator) =>
    button.evaluate((element) => getComputedStyle(element).fontWeight)
  const first = await weight(page.getByRole('button', { name: 'Open files', exact: true }).first())
  await openSample(page)
  const task = await openAnalysisTask(page, 'Count particles')
  const main = task.getByRole('button', { name: 'Count particles', exact: true }).last()
  await expect(main).toHaveClass(/ui-button--primary/u)
  expect(await weight(main)).toBe(first)
})
