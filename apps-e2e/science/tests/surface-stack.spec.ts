import { scenarioArtifact } from '@pji-workbench/test-corpus'
import { expect, type Page, test } from '@playwright/test'
import { attachScenarioEvidence } from './support/scenario-evidence.js'
import { openWorkbench, waitForWorkbenchSettled } from './support/workbench.js'

test.setTimeout(75_000)

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

async function openSurface(page: Page, title: string): Promise<void> {
  await page.getByRole('button', { name: 'Examples mode' }).click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  await gallery.getByRole('searchbox', { name: 'Search' }).fill(title)
  await gallery
    .locator('.example-card')
    .filter({ hasText: title })
    .getByRole('button', { name: 'Open example', exact: true })
    .click()
  await waitForWorkbenchSettled(page)
}

async function measureSurface(page: Page, correction: 'first-order-plane' | 'none'): Promise<void> {
  await page.getByRole('tab', { name: 'Analysis' }).click()
  const materials = page.getByTestId('advanced-materials')
  const surface = materials.locator('details').filter({ hasText: 'AFM/SPM surface workspace' })
  await surface.locator('summary').click()
  await surface.locator('select:has(option[value="first-order-plane"])').selectOption(correction)
  await surface.getByRole('button', { name: 'Plan AFM surface' }).click()
  await expect(materials).toContainText('SURFACE plan admitted', { timeout: 15_000 })
  await surface.getByRole('button', { name: 'Run AFM surface' }).click()
  await waitForWorkbenchSettled(page)
  await expect(page.getByTestId('analysis-results')).toContainText('roughness', { timeout: 15_000 })
  await expect(page.getByTestId('analysis-results')).toContainText('surfaceProfile')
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
    const readout = page.locator('.mock-viewport__readout span').first()
    const left = box.x + box.width / 2 - 150
    const top = box.y + box.height / 2 - 150
    // Use integer screen coordinates across browsers. XY follows the pointer within the pixel.
    for (const [x, y, height] of [
      [144, 81, '0.0000013661'],
      [81, 144, '0.0000013583'],
    ] as const) {
      const screenX = Math.ceil(left + x)
      const screenY = Math.ceil(top + y)
      const xNm = (39_080 + ((screenX - left) * 25_000) / 300).toFixed(2)
      const yNm = (26_870 + ((screenY - top) * 25_000) / 300).toFixed(2)
      await page.mouse.move(screenX, screenY)
      await expect(readout).toHaveText(`${x}, ${y} px · ${xNm}, ${yNm} nm · ${height}`)
    }

    await measureSurface(page, 'none')
    await expect(page.getByTestId('analysis-results')).toContainText(
      'Rq 6.230e-9 · Ra 4.332e-9 · Rz 1.416e-7',
    )
  } finally {
    await attachScenarioEvidence(page, testInfo, scenario, {
      capabilities: ['analysis.afm-leveling-roughness', 'viewport.navigation-value-readout'],
    })
  }
})
