import { readFile } from 'node:fs/promises'
import { expect, type Page, test } from '@playwright/test'
import { gsfFile, scaledCube } from '../../../packages/imaging/tests/evidence-files.js'
import { grayTiff } from '../../../packages/imaging/tests/open-files.js'
import { chooseFiles, draw, onScreen, openFiles, openMeasureTab } from './support/regions.js'
import {
  chooseImageTool,
  openAnalysisTask,
  openSample,
  openWorkbench,
  waitForWorkbenchSettled,
} from './support/workbench.js'

test.beforeEach(({ page }) => openWorkbench(page))

const regions = (page: Page) => page.getByRole('list', { name: 'Regions of interest' })
const details = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const scale = (page: Page) => page.getByRole('region', { name: 'Pixel size', exact: true })

test('reads the numbers of every shape right after drawing', async ({ page }) => {
  // The value is x + y / 8.
  await openFiles(page, new File([gsfFile()], 'ramp.gsf'))

  // The number needs no button. It comes with the end of the drawing.
  await draw(page, 'Rectangle', [4, 8], [14, 16])
  const rectangle = details(page, 'Rectangle 1')
  await expect(rectangle).toContainText('Mean 9.938')
  await expect(rectangle).toContainText('The file gives no unit for its values.')
  await expect(rectangle).toContainText('Minimum to maximum5 to 14.88')
  await expect(rectangle).toContainText('Samples80, none missing')
  await expect(rectangle).toContainText('Size10 × 8 px')
  await expect(rectangle).toContainText('Top left corner4, 8 px')
  await expect(page.getByTestId('region-number')).toHaveText('Mean 9.938')
  await expect(page.getByRole('button', { name: 'Statistics' })).toHaveCount(0)

  await draw(page, 'Point', [20.5, 8.5])
  await expect(details(page, 'Point 1')).toContainText('Value 21')
  await expect(details(page, 'Point 1')).toContainText('Pixel20, 8')
  await draw(page, 'Line', [5, 20], [25, 20])
  await expect(details(page, 'Line 1')).toContainText('Length 20 px')
  await draw(page, 'Ellipse', [10, 10], [20, 20])
  await expect(details(page, 'Ellipse 1')).toContainText(/Mean 1[56]/u)
  await draw(page, 'Rectangle', [0, 0], [2, 2])
  await expect(regions(page).getByRole('listitem')).toHaveText([
    /^Rectangle 19\.938$/u,
    /^Point 121$/u,
    /^Line 120 px$/u,
    /^Ellipse 11[56]/u,
    /^Rectangle 20\.5625$/u,
  ])

  const saving = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save numbers as CSV' }).click()
  const saved = await saving
  expect(saved.suggestedFilename()).toBe('ramp-regions.csv')
  const [names, first, second] = (await readFile(await saved.path(), 'utf8')).split('\n')
  expect(names).toContain('Region,Shape,Mean or value,Minimum,Maximum,Standard deviation,Samples')
  expect(first).toMatch(
    /^Rectangle 1,Rectangle,9\.9375,5,14\.875,\d\.\d+,80,0,,,4,8,10,8,80,outline,number of samples,ramp\.gsf,/u,
  )
  expect(second).toMatch(/^Point 1,Point,21,,,,1,0,,,20,8,1,1,,,,ramp\.gsf,/u)
})

test('gives the whole range of a histogram and the unit of a distance', async ({ page }) => {
  await openFiles(page, new File([gsfFile()], 'ramp.gsf'))
  await draw(page, 'Rectangle', [4, 8], [14, 16])
  await expect(details(page, 'Rectangle 1')).toContainText('Minimum to maximum5 to 14.88')
  await openAnalysisTask(page, 'Values of a region')
  await page.getByRole('button', { name: 'Histogram', exact: true }).click()
  const plot = page.getByTestId('analysis-results').getByRole('img')
  // The last bar ends at the largest value, and does not start there.
  await expect(plot).toHaveAccessibleName(/ Value from 5 to 14\.88\.$/u)

  await draw(page, 'Line', [5, 20], [25, 20])
  await openAnalysisTask(page, 'Values of a region')
  await page.getByRole('button', { name: 'Line profile', exact: true }).click()
  // Some browsers give the mouse in whole pixels of the window, so the line can be a little shorter.
  await expect(plot).toHaveAccessibleName(/ Distance \(px\) from 0 px to (?:19\.9|20\.0)\d px\.$/u)
  const saving = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export CSV', exact: true }).click()
  expect(await readFile(await (await saving).path(), 'utf8')).toMatch(/^"distance \(px\)",/u)
})

test('gives a region its place with the keyboard alone', async ({ page }) => {
  await openFiles(page, new File([gsfFile()], 'ramp.gsf'))
  await draw(page, 'Rectangle', [4, 8], [14, 16])
  const rectangle = details(page, 'Rectangle 1')
  const edit = rectangle.getByRole('button', { name: 'Edit position' })
  await edit.press('Enter')
  const x = rectangle.getByLabel('x', { exact: true })
  await expect(x).toBeFocused()
  // The old number is chosen, so the first key takes its place.
  for (const text of ['0', '0', '3', '1']) {
    await page.keyboard.type(text)
    await page.keyboard.press('Tab')
  }
  await page.keyboard.press('Enter')
  await expect(rectangle).toContainText('Mean 1')
  await expect(rectangle).toContainText('Size3 × 1 px')
  await expect(edit).toBeFocused()
  // The ring is around the words and not on them.
  await expect(edit).toHaveCSS('outline', /2px/u)
  await expect(edit).toHaveCSS('outline-offset', '2px')
  await page.keyboard.press('Enter')
  await expect(x).toBeFocused()
  await rectangle.getByRole('button', { name: 'Cancel' }).press('Enter')
  await expect(edit).toBeFocused()
})

test('moves a region to an exact place, hides it, renames it and deletes it', async ({ page }) => {
  await openFiles(page, new File([gsfFile()], 'ramp.gsf'))
  await draw(page, 'Rectangle', [4, 8], [14, 16])
  const rectangle = details(page, 'Rectangle 1')
  await rectangle.getByRole('button', { name: 'Edit position' }).click()
  await rectangle.getByLabel('width').fill('40')
  await expect(rectangle.getByRole('alert')).toHaveText('Whole pixels inside of 40 × 30 px.')
  await expect(rectangle.getByRole('button', { name: 'Move region' })).toBeDisabled()
  await rectangle.getByLabel('x', { exact: true }).fill('0')
  await rectangle.getByLabel('y', { exact: true }).fill('0')
  await rectangle.getByLabel('width').fill('3')
  await rectangle.getByLabel('height').fill('1')
  await rectangle.getByLabel('height').press('Enter')
  await expect(rectangle).toContainText('Mean 1')
  await expect(rectangle).toContainText('Size3 × 1 px')

  await rectangle.getByLabel('Rename Rectangle 1').fill('Corner')
  await rectangle.getByLabel('Rename Rectangle 1').press('Enter')
  const corner = details(page, 'Corner')
  await corner.getByRole('button', { name: 'Hide' }).click()
  await expect(corner.getByRole('button', { name: 'Show' })).toBeVisible()
  await expect(corner).toContainText('Mean 1')
  await corner.getByRole('button', { name: 'Delete' }).click()
  await expect(corner).toHaveCount(0)
  await expect(page.getByText('Draw a rectangle to read its mean')).toBeVisible()
})

test('shows the value of a file with a scale, and its stored count beside it', async ({ page }) => {
  // Both first samples are missing, each with another marker.
  await openFiles(page, new File([scaledCube(-32_768, -32_767)], 'counts.cub'))
  await draw(page, 'Point', [3.5, 0.5])
  await expect(details(page, 'Point 1')).toContainText('Value 11.5')
  await expect(details(page, 'Point 1')).toContainText('Stored count3')

  await draw(page, 'Rectangle', [0, 0], [6, 1])
  const row = details(page, 'Rectangle 1')
  await expect(row).toContainText('Mean 11.75')
  await expect(row).toContainText('Mean of the stored counts3.5')
  await expect(row).toContainText('Samples4, 2 missing or not finite')
  await draw(page, 'Rectangle', [0, 0], [2, 1])
  await expect(details(page, 'Rectangle 2')).toContainText(
    'No valid number here. All 2 samples are missing or not finite.',
  )
  await expect(details(page, 'Rectangle 2').getByRole('button', { name: 'Cite' })).toHaveCount(0)
})

test('counts the pixels of an outline that crosses itself', async ({ page }) => {
  await openFiles(page, new File([gsfFile()], 'ramp.gsf'))
  await chooseImageTool(page, 'Polygon')
  // The lines pass no middle of a pixel, so the count is the same in every browser.
  const corners = [
    [10, 5],
    [34, 21],
    [34, 5],
    [10, 21],
  ] as const
  // A second click that comes too soon is a double click, and that closes the outline.
  for (const { x, y } of await onScreen(page, ...corners)) {
    await page.mouse.click(x, y)
    await page.waitForTimeout(350)
  }
  await page.keyboard.press('Enter')
  const outline = details(page, 'Polygon 1')
  await expect(outline).toContainText('Samples192, none missing')
  await expect(outline).toContainText('Area192 px²from the counted pixels')
  const saving = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save numbers as CSV' }).click()
  expect(await readFile(await (await saving).path(), 'utf8')).toContain(',192,counted pixels,')
})

test('asks before it measures a very large region, and can stop', async ({ page }) => {
  test.setTimeout(90_000)
  await chooseFiles(page, grayTiff(0, 2, 5_000, 4_000))
  // 20 million pixels take several seconds to draw.
  await expect(page.locator('[data-render-settled="true"]')).toBeVisible({ timeout: 60_000 })
  await waitForWorkbenchSettled(page)
  await draw(page, 'Rectangle', [0, 0], [5_000, 4_000])
  const all = details(page, 'Rectangle 1')
  await expect(all).toContainText('This region has 20 million pixels.')
  await all.getByRole('button', { name: 'Cancel' }).click()
  await expect(all).toContainText('This region was not measured.')
  await all.getByRole('button', { name: 'Measure', exact: true }).click()
  await expect(all).toContainText('Samples20\u2009000\u2009000, none missing', { timeout: 60_000 })
})

test('a resolution for printing gives no length until a person sets the pixel size', async ({
  page,
}) => {
  await openFiles(page, grayTiff(271, 2, 64, 48))
  await openMeasureTab(page)
  await expect(scale(page)).toContainText('Print resolution 271 dpi. Lengths are in pixels.')
  await draw(page, 'Rectangle', [8, 8], [40, 24])
  const rectangle = details(page, 'Rectangle 1')
  await expect(rectangle).toContainText('Area512 px²')
  await expect(rectangle).not.toContainText(/[µnmc]m/u)
  await expect(page.getByRole('status', { name: 'Workbench status' })).toContainText(
    'Print resolution 271 dpi',
  )

  await scale(page).getByRole('button', { name: 'Set pixel size…' }).click()
  await scale(page).getByLabel('Across').fill('20')
  await scale(page).getByLabel('Down').fill('20')
  await scale(page).getByLabel('Unit').fill('nm')
  await scale(page).getByRole('button', { name: 'Set pixel size', exact: true }).click()
  await expect(scale(page)).toContainText('20 nm per pixel, set by you.')
  await expect(rectangle).toContainText('Size640 × 320 nm')
  await expect(rectangle).toContainText('Area204\u2009800 nm²')
  await scale(page).getByRole('button', { name: 'Remove pixel size' }).click()
  await expect(rectangle).toContainText('Area512 px²')
})

test('a tab that is clicked while a region is saved stays open', async ({ page }) => {
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
      const kind = typeof message === 'object' && message !== null && 'kind' in message
      const wait = kind && message.kind === 'analysis.normalize-roi' ? 600 : 0
      const go = () => Reflect.apply(send, this, [message, ...rest])
      if (wait === 0) go()
      else setTimeout(go, wait)
    }
  })
  await openWorkbench(page)
  await openSample(page)
  await draw(page, 'Line', [400, 400], [900, 400])
  const analysis = page.getByRole('tab', { name: 'Analysis', exact: true })
  await analysis.click()
  await expect(page.getByRole('button', { name: 'Line profile', exact: true })).toBeEnabled()
  await expect(analysis).toHaveAttribute('aria-selected', 'true')
})
