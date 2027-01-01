import { expect, test } from '@playwright/test'
import { grayTiff } from '../../../packages/imaging/tests/open-files.js'
import { draw, openFiles, openMeasureTab } from './support/regions.js'
import { openWorkbench } from './support/workbench.js'

test.beforeEach(({ page }) => openWorkbench(page))

test('a resolution for printing gives no length until a person sets the pixel size', async ({
  page,
}) => {
  await openFiles(page, grayTiff(271, 2, 64, 48))
  await openMeasureTab(page)
  await draw(page, 'Rectangle', [8, 8], [40, 24])
  const regions = page.getByRole('list', { name: 'Regions of interest' })
  await expect(regions).toContainText('512')
  await expect(regions).not.toContainText(/[µnmc]m/u)
  await expect(page.getByRole('status', { name: 'Workbench status' })).toContainText(
    'Print resolution 271 dpi',
  )

  await page.getByLabel('X units / pixel').fill('20')
  await page.getByLabel('Y units / pixel').fill('20')
  await page.getByLabel('Unit', { exact: true }).fill('nm')
  await page.getByRole('button', { name: 'Set anisotropic scale' }).click()
  await expect(regions).toContainText('204800.00 nm²')
})
