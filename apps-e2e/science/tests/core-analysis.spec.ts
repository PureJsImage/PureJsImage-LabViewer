import { readFile } from 'node:fs/promises'
import { scenarioArtifact } from '@pji-workbench/test-corpus'
import { expect, test } from '@playwright/test'
import { draw } from './support/regions.js'
import { attachScenarioEvidence } from './support/scenario-evidence.js'
import {
  openAnalysisTask,
  openSample,
  openWorkbench,
  panelButton,
  waitForImage,
  waitForWorkbenchSettled,
} from './support/workbench.js'

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

test.afterEach(async ({ page }, testInfo) => {
  await attachScenarioEvidence(page, testInfo, scenarioArtifact('generated.touching-particles'), {
    capabilities: [
      'analysis.filters-transforms-background',
      'analysis.threshold-morphology-watershed',
      'export.bounded',
    ],
  })
})

test('previews, commits, plans, and executes threshold connected components', async ({ page }) => {
  test.setTimeout(60_000)
  await openSample(page)
  const task = await openAnalysisTask(page, 'Find areas past a threshold')
  await waitForWorkbenchSettled(page)
  await page.getByLabel('Threshold value').fill('175')
  await page.getByRole('button', { name: 'Preview threshold' }).click()
  await expect(task.getByText(/Preview ready in/)).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Apply threshold' }).click()
  await expect(task.getByText('The threshold is a step of this project now.')).toBeVisible()
  // The cost stands there before anything runs.
  await expect(task).toContainText(/Needs about \S+ [kMG]?B of memory/u)
  const run = task.getByRole('button', { name: 'Find connected regions' })
  await expect(run).toBeEnabled()
  await run.click()
  await expect(page.getByTestId('analysis-results')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('analysis-results')).toContainText(
    /\d+ connected regions.*Threshold: greater than/u,
  )
  await expect(page.getByRole('region', { name: 'Object measurements' })).toBeVisible()
  const firstLabel = page.getByRole('button', { name: /^Show object \d+ in the image$/u }).first()
  await firstLabel.click()
  await expect(firstLabel).toHaveAttribute('aria-pressed', 'true')
})

test('supports a keyboard-only threshold commit path', async ({ page }) => {
  await openSample(page)
  await page.getByRole('tab', { name: 'Analysis' }).focus()
  await page.keyboard.press('Enter')
  const task = page.getByRole('region', { name: 'Find areas past a threshold', exact: true })
  await task.getByRole('heading', { level: 3 }).getByRole('button').focus()
  await page.keyboard.press('Enter')
  await page.getByLabel('Threshold value').focus()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('175')
  await page.getByRole('button', { name: 'Preview threshold' }).focus()
  await page.keyboard.press('Enter')
  await expect(task.getByText(/Preview ready in/)).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Apply threshold' }).focus()
  await page.keyboard.press('Enter')
  await expect(task.getByText('The threshold is a step of this project now.')).toBeVisible()
})

test('searches, favorites, previews, cancels, and applies a toolbox operation', async ({
  page,
}) => {
  await openSample(page)
  const task = await openAnalysisTask(page, 'All operations')
  const found = task.getByRole('list', { name: 'Operations' })
  const unsharp = found.getByRole('button', { name: 'Sharpen (unsharp mask)', exact: true })
  await page.getByLabel('Search operations').fill('unsharp')
  await unsharp.click()
  const detail = page.getByRole('region', { name: 'Selected operation' })
  await expect(detail.getByRole('heading', { name: 'Sharpen (unsharp mask)' })).toBeVisible()
  const star = found.getByRole('button', { name: 'Keep Sharpen (unsharp mask) in the favorites' })
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await detail.getByRole('button', { name: 'Preview' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText(/Preview ready in/)).toBeVisible({ timeout: 15_000 })
  const results = page.getByTestId('analysis-results')
  await expect(results).toContainText('Preview, not saved.')
  await detail.getByRole('button', { name: 'Close preview' }).click()
  await expect(detail.getByText('Preview closed. Nothing was changed.')).toBeVisible()
  await expect(results).toHaveCount(0)
  await detail.getByRole('button', { name: 'Apply' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText(/Analysis completed in/)).toBeVisible({ timeout: 15_000 })
  await expect(results).toBeVisible()
  await expect(results).not.toContainText('Preview, not saved.')
  await page.getByLabel('Search operations').fill('')
  for (const shown of ['Used lately', 'Favorites']) {
    await task.getByLabel('Show', { exact: true }).selectOption({ label: shown })
    await expect(found.getByRole('listitem')).toHaveCount(1)
    await expect(unsharp).toBeVisible()
  }
})

test('puts operations that cannot run here last, and says where to find them', async ({ page }) => {
  await openSample(page)
  const task = await openAnalysisTask(page, 'All operations')
  const detail = page.getByRole('region', { name: 'Selected operation' })
  await expect(detail).toHaveCount(0)
  const items = task.getByRole('list', { name: 'Operations' }).getByRole('listitem')
  await expect(items.first()).toBeVisible()
  const refused: number[] = []
  const count = await items.count()
  for (let index = 0; index < count; index += 1) {
    await items.nth(index).getByRole('button').first().click()
    const reason = detail.locator('.task-refused')
    if ((await reason.count()) === 0) {
      await expect(detail.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled()
      continue
    }
    refused.push(index)
    const form = /“(.+)”/u.exec(await reason.innerText())?.[1]
    if (form !== undefined)
      await expect(
        page
          .getByRole('region', { name: 'Inspector' })
          .getByRole('heading', { level: 3, name: form }),
      ).toBeVisible()
  }
  expect(refused.length).toBeGreaterThan(0)
  expect(refused[0]).toBe(count - refused.length)
  await page.getByLabel('Search operations').fill('two images')
  await items.first().getByRole('button').first().click()
  await expect(detail).toContainText('This needs two images.')
})

test('chains crop and filtering into a line profile and bounded CSV export', async ({ page }) => {
  test.setTimeout(60_000)
  await openSample(page)
  await openAnalysisTask(page, 'All operations')
  const found = page.getByRole('list', { name: 'Operations' })
  await page.getByLabel('Search operations').fill('crop scientific')
  await found.getByRole('button').first().click()
  const detail = page.getByRole('region', { name: 'Selected operation' })
  await detail.getByLabel('x', { exact: true }).fill('0')
  await detail.getByLabel('y', { exact: true }).fill('0')
  await detail.getByLabel('width', { exact: true }).fill('64')
  await detail.getByLabel('height', { exact: true }).fill('64')
  await detail.getByRole('button', { name: 'Apply' }).click()
  await expect(page.getByText(/Analysis completed in/)).toBeVisible({ timeout: 15_000 })

  await page.getByLabel('Search operations').fill('mean box')
  await found.getByRole('button').first().click()
  await detail.getByRole('button', { name: 'Apply' }).click()
  await expect(page.getByText(/Analysis completed in/)).toBeVisible({ timeout: 15_000 })

  await page.getByRole('tab', { name: 'Measure' }).click()
  await page.getByRole('button', { name: 'Line', exact: true }).click()
  const canvas = page.getByRole('img', { name: /Scientific image viewport/ })
  const box = await canvas.boundingBox()
  expect(box).not.toBeNull()
  if (box === null) return
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5)
  await page.mouse.up()
  await openAnalysisTask(page, 'Values of a region')
  await page.getByRole('button', { name: 'Line profile', exact: true }).click()
  const results = page.getByTestId('analysis-results')
  await expect(results).toContainText('Line profile', { timeout: 15_000 })
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export CSV', exact: true }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('sample-sem-results.csv')
  const path = await download.path()
  expect(path).not.toBeNull()
  if (path !== null) {
    const csv = await readFile(path, 'utf8')
    expect(csv).toContain('distance')
    expect(csv.trim().split('\n').length).toBeGreaterThan(2)
  }
})

test('gives the histogram of a region the unit of its mean', async ({ page }) => {
  await panelButton(page, 'Examples').click()
  await page
    .getByRole('article', { name: 'Step height grid' })
    .getByRole('button', { name: 'Open example', exact: true })
    .click()
  await waitForImage(page)
  // The heights go from about 760 nm to more than 1000 nm.
  await draw(page, 'Rectangle', [66, 88], [169, 155])
  await expect(page.getByTestId('roi-inspector')).toContainText(/Mean 82\d\.\d nm/u)
  const task = await openAnalysisTask(page, 'Values of a region')
  await task.getByRole('button', { name: 'Histogram', exact: true }).click()
  const plot = page.getByTestId('analysis-results').getByRole('figure')
  await expect(plot).toContainText('(nm)')
  await expect(plot).toContainText('1000')
  await expect(plot).not.toContainText('(µm)')
})
