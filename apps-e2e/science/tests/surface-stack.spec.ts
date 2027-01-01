import { scenarioArtifact } from '@pji-workbench/test-corpus'
import { expect, type Page, test } from '@playwright/test'
import { attachScenarioEvidence } from './support/scenario-evidence.js'
import {
  openAnalysisTask,
  openWorkbench,
  panelButton,
  pointerReadout,
  waitForImage,
  waitForWorkbenchSettled,
} from './support/workbench.js'

test.setTimeout(75_000)

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

async function openSurface(page: Page, title: string): Promise<void> {
  await panelButton(page, 'Examples').click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  await gallery.getByRole('searchbox', { name: 'Search' }).fill(title)
  await gallery
    .locator('.example-card')
    .filter({ hasText: title })
    .getByRole('button', { name: 'Open example', exact: true })
    .click()
  await waitForImage(page)
}

async function measureSurface(page: Page, correction: 'first-order-plane' | 'none'): Promise<void> {
  const surface = await openAnalysisTask(page, 'Surface roughness')
  await surface.getByLabel('Subtract first').selectOption(correction)
  await expect(surface).toContainText(/Needs about \S+ [kMG]?B of memory/u, { timeout: 15_000 })
  await surface.getByRole('button', { name: 'Measure roughness', exact: true }).click()
  await waitForWorkbenchSettled(page)
  const results = page.getByTestId('analysis-results')
  await expect(results.locator('.result-count')).toContainText('Rq ', { timeout: 15_000 })
  await expect(results.getByRole('img', { name: /^Surface profile\. Height/u })).toBeVisible()
  await expect(page.locator('.dataset-breadcrumb')).toContainText(
    correction === 'none' ? 'raw surface' : 'leveled surface',
  )
}

test('@scenario levels and measures the generated AFM surface', async ({ page }, testInfo) => {
  const scenario = scenarioArtifact('generated.afm-tilted-surface')
  try {
    await openSurface(page, scenario.scenarioTitle)
    await measureSurface(page, 'first-order-plane')
  } finally {
    await attachScenarioEvidence(page, testInfo, scenario, {
      capabilities: ['analysis.afm-leveling-roughness'],
    })
  }
})

test('@scenario measures HeLa topography without leveling', async ({ page }, testInfo) => {
  const scenario = scenarioArtifact('zenodo.hela-z')
  try {
    await openSurface(page, scenario.scenarioTitle)
    await page.getByRole('button', { name: 'Actual pixels', exact: true }).click()
    await waitForWorkbenchSettled(page)
    const box = await page.locator('.scientific-viewport canvas').boundingBox()
    if (!box) throw new Error('Missing HeLa viewport.')
    const readout = pointerReadout(page)
    const left = box.x + box.width / 2 - 150
    const top = box.y + box.height / 2 - 150
    // Use integer screen coordinates across browsers. XY follows the pointer within the pixel.
    for (const [x, y, height] of [
      [144, 81, '1.366'],
      [81, 144, '1.358'],
    ] as const) {
      const screenX = Math.ceil(left + x)
      const screenY = Math.ceil(top + y)
      // A place is exact to a tenth of a pixel, here 8 nm.
      const xUm = ((39_080 + ((screenX - left) * 25_000) / 300) / 1000).toFixed(3)
      const yUm = ((26_870 + ((screenY - top) * 25_000) / 300) / 1000).toFixed(3)
      await page.mouse.move(screenX, screenY)
      await expect(readout).toHaveText(`x ${xUm} µmy ${yUm} µmPixel ${x}, ${y}Value ${height} µm`)
    }

    await measureSurface(page, 'none')
    await expect(page.getByTestId('analysis-results')).toContainText(
      'Rq 6.230 nm · Ra 4.332 nm · Rz 141.6 nm',
    )
  } finally {
    await attachScenarioEvidence(page, testInfo, scenario, {
      capabilities: ['analysis.afm-leveling-roughness', 'viewport.navigation-value-readout'],
    })
  }
})
