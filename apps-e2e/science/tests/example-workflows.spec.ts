import { scenarioTestArtifacts } from '@pji-workbench/test-corpus'
import { expect, test } from '@playwright/test'
import {
  chooseFromMenu,
  openWorkbench,
  panelButton,
  renameProject,
  saveProject,
} from './support/workbench.js'

const prScenarios = scenarioTestArtifacts(['pr'])

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

test('browses, filters, opens, and prepares verified example workflows without network', async ({
  page,
}) => {
  await panelButton(page, 'Examples').click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  await expect(gallery).toContainText(`${prScenarios.length + 1} examples`)
  await expect(gallery.locator('.example-card')).toHaveCount(prScenarios.length + 1)
  await gallery.getByRole('searchbox', { name: 'Search' }).fill('roughness')
  const afm = gallery.locator('.example-card').filter({ hasText: 'Tilted AFM surface' })
  await expect(afm).toContainText('CC0-1.0')
  const openExample = afm.getByRole('button', { name: 'Open example', exact: true })
  const [cardBounds, actionBounds] = await Promise.all([
    afm.boundingBox(),
    openExample.boundingBox(),
  ])
  expect(cardBounds).not.toBeNull()
  expect(actionBounds).not.toBeNull()
  if (cardBounds !== null && actionBounds !== null) {
    expect(actionBounds.y).toBeGreaterThanOrEqual(cardBounds.y)
    expect(actionBounds.y + actionBounds.height).toBeLessThanOrEqual(
      cardBounds.y + cardBounds.height,
    )
  }
  await openExample.click()
  await expect(gallery).toBeHidden()
  await expect(page.locator('.dataset-breadcrumb')).toContainText('afm-tilted-surface.gsf')
  await expect(page.getByRole('status', { name: 'Workbench status' })).toContainText(
    '2 nm per pixel, from the file',
  )
  await renameProject(page, 'AFM corpus replay')
  // The project is written after the click. A reload before that loses it.
  await saveProject(page)
  await page.reload()
  await expect(page.locator('.dataset-breadcrumb')).toContainText('afm-tilted-surface.gsf')
  await expect(page.getByRole('img', { name: /Scientific image viewport/ })).toBeVisible()
  await chooseFromMenu(page, 'Project', 'New')

  await panelButton(page, 'Examples').click()
  await expect(
    gallery.locator('.example-card').filter({ hasText: 'Tilted AFM surface' }),
  ).toContainText('Recent')
  await gallery.getByRole('searchbox', { name: 'Search' }).fill('radial peaks')
  const fft = gallery.locator('.example-card').filter({ hasText: 'Periodic lattice and FFT' })
  await fft.getByRole('button', { name: 'Show the script' }).click()
  const studio = page.getByRole('dialog', { name: 'Script Studio' })
  await expect(studio).toBeVisible()
  await expect(studio.locator('.script-studio__artifact[aria-pressed="true"]')).toContainText(
    'FFT radial-profile script',
  )
  await studio.getByRole('tab', { name: 'Tests' }).click()
  await expect(studio.getByText('generated.periodic-lattice', { exact: true })).toBeVisible()
  await studio.getByRole('button', { name: 'Close Script Studio' }).click()

  await panelButton(page, 'Examples').click()
  // Planned datasets are not offered.
  await expect(gallery.getByRole('tab')).toHaveCount(0)
  await gallery.getByRole('searchbox', { name: 'Search' }).fill('Aperio')
  await expect(gallery.locator('.example-card')).toHaveCount(0)
  // The steps for a paper are for a person, so its card has no script to run or to read.
  await gallery.getByRole('searchbox', { name: 'Search' }).fill('Petal cells')
  const paper = gallery.locator('.example-card')
  await expect(paper).toHaveCount(1)
  await expect(paper.getByRole('button')).toHaveText(['Open example', 'About'])
  await expect(paper).toContainText('Try this:')
})

test('prepares the NIH original with its own Script Studio fixture', async ({ page }) => {
  await panelButton(page, 'Examples').click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  await gallery.getByRole('searchbox', { name: 'Search' }).fill('HeLa')
  const original = gallery
    .locator('.example-card')
    .filter({ hasText: 'Dividing HeLa cells (original JPEG)' })
  await original.getByRole('button', { name: 'Show the script' }).click()
  const studio = page.getByRole('dialog', { name: 'Script Studio' })
  await studio.getByRole('tab', { name: 'Tests' }).click()
  await expect(studio.getByText('nih.hela-cells-3709-jpeg', { exact: true })).toBeVisible()
  await expect(studio.locator('.script-studio__artifact[aria-pressed="true"]')).toContainText(
    'HeLa JPEG inspection',
  )
})
