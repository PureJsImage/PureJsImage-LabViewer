import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { scenarioArtifact } from '@pji-workbench/test-corpus'
import { expect, test } from '@playwright/test'
import { attachScenarioEvidence } from './support/scenario-evidence.js'
import {
  openAnalysisTask,
  openSample,
  openWorkbench,
  panelButton,
  pointerReadout,
  saveProject,
  waitForImage,
  waitForWorkbenchSettled,
} from './support/workbench.js'

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

test.afterEach(async ({ page }, testInfo) => {
  await attachScenarioEvidence(page, testInfo, scenarioArtifact('generated.periodic-lattice'), {
    capabilities: ['analysis.fft-profile-d-spacing'],
  })
})

test('runs a bounded FFT workspace with calibrated frequency cursor, peaks, export, and replay', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await openSample(page)
  await page.getByRole('tab', { name: 'Measure' }).click()
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click()
  const canvas = page.getByRole('img', { name: /Scientific image viewport/ })
  const box = await canvas.boundingBox()
  expect(box).not.toBeNull()
  if (box === null) return
  await page.mouse.move(box.x + box.width / 2 - 45, box.y + box.height / 2 - 45)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 45, box.y + box.height / 2 + 45)
  await page.mouse.up()
  await expect(page.getByRole('list', { name: 'Regions of interest' }).locator('li')).toHaveCount(1)

  const advanced = await openAnalysisTask(page, 'Spatial frequencies (FFT)')
  await advanced.getByLabel('Where').selectOption({ index: 1 })
  const run = advanced.getByRole('button', { name: 'Transform', exact: true })
  await expect(run).toBeDisabled()
  await expect(advanced).toContainText(/Needs about \S+ [kMG]?B of memory/u, { timeout: 30_000 })
  await expect(run).toBeEnabled()
  await run.click()
  await expect(advanced.getByText(/Analysis completed in/)).toBeVisible({ timeout: 60_000 })
  await waitForWorkbenchSettled(page)

  const results = page.getByTestId('analysis-results')
  await expect(results).toContainText('Peaks')
  await expect(
    results.getByRole('img', { name: /^Radial profile\. Mean magnitude.+Spatial frequency/u }),
  ).toBeVisible()
  await expect(
    results.getByRole('img', { name: /^Azimuthal profile\. Mean magnitude.+Azimuth/u }),
  ).toBeVisible()
  await expect(canvas).toHaveAttribute('data-analysis-annotation-count', /[1-9][0-9]*/u)
  await expect(results.getByRole('region', { name: 'Peaks' })).toBeVisible()
  const exportPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export CSV', exact: true }).click()
  const download = await exportPromise
  const path = await download.path()
  expect(path).not.toBeNull()
  if (path !== null) {
    const csv = await readFile(path, 'utf8')
    expect(csv).toContain('radialFrequency')
    expect(csv).toContain('dSpacing')
  }

  await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.5)
  await expect(pointerReadout(page)).toContainText('1/nm')
  await expect(pointerReadout(page)).toContainText(/d \d/u)
  const accessibility = await new AxeBuilder({ page })
    .include('.analysis-tab')
    .include('.results')
    .analyze()
  expect(
    accessibility.violations.filter(({ impact }) => impact === 'critical' || impact === 'serious'),
  ).toEqual([])

  await saveProject(page)
  await page.reload()
  await waitForWorkbenchSettled(page)
  await panelButton(page, 'Results').click()
  await page.getByRole('tab', { name: 'Steps' }).click()
  await expect(page.getByRole('region', { name: 'Analysis output' })).toContainText(
    'Spatial frequencies (FFT)',
  )
})

test('finds the waves that the lattice example promises, and does not count the center', async ({
  page,
}) => {
  await panelButton(page, 'Examples').click()
  const card = page
    .getByRole('dialog', { name: 'Example library' })
    .locator('.example-card')
    .filter({ hasText: 'Periodic lattice and FFT' })
  // At 0.08 nm per pixel the waves are 2.56, 3.84 and 5.43 nm apart. The peaks lie on the nearest
  // steps of the transform.
  await expect(card).toContainText('Waves of 32, 48 and 67.9 pixels')
  await card.getByRole('button', { name: 'Open example', exact: true }).click()
  await waitForImage(page)

  const task = await openAnalysisTask(page, 'Spatial frequencies (FFT)')
  const headline = page.locator('.result-count')
  const transform = async (): Promise<void> => {
    await expect(task).toContainText(/Needs about/u, { timeout: 30_000 })
    await task.getByRole('button', { name: 'Transform', exact: true }).click()
  }
  const spacings = async (): Promise<readonly string[]> =>
    page
      .getByRole('region', { name: 'Peaks', exact: true })
      .locator('tbody td:first-child')
      .allTextContents()
  await transform()
  await expect(headline).toHaveText('4 peaks', { timeout: 60_000 })
  expect(await spacings()).toEqual(['center', '2.560', '2.560', '3.901', '3.901'])

  await task.getByText('More settings').click()
  await task.getByLabel('Higher than').fill('2000000')
  await transform()
  await expect(headline).toHaveText('6 peaks', { timeout: 60_000 })
  expect((await spacings()).slice(5)).toEqual(['5.266', '5.266'])
})
