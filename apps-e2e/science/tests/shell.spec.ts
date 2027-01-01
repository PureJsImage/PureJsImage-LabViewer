import { scenarioArtifact } from '@pji-workbench/test-corpus'
import { expect, test } from '@playwright/test'
import { attachScenarioEvidence } from './support/scenario-evidence.js'
import { openSample, openWorkbench } from './support/workbench.js'

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

test.afterEach(async ({ page }, testInfo) => {
  await attachScenarioEvidence(page, testInfo, scenarioArtifact('generated.calibrated-particles'), {
    capabilities: ['accessibility.keyboard'],
  })
})

test('exposes the workbench landmarks and local-first source controls', async ({ page }) => {
  await expect(page).toHaveTitle('PureJsImage Lab · Scientific image analysis')
  await expect(page.getByRole('banner')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'PureJsImage Lab' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open files' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open URL' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Project contents' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Image viewport' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Inspector' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Analysis output' })).toBeVisible()
  await expect(page.getByRole('status', { name: 'Workbench status' })).toContainText(
    'Files stay on this device',
  )
})

test('supports keyboard tab navigation and splitter resizing', async ({ page }) => {
  await openSample(page)
  const inspectorSplitter = page.getByRole('separator', { name: 'Resize inspector' })
  await inspectorSplitter.focus()
  const previous = Number(await inspectorSplitter.getAttribute('aria-valuenow'))
  await page.keyboard.press('ArrowLeft')
  await expect(inspectorSplitter).toHaveAttribute('aria-valuenow', String(previous - 16))

  const infoTab = page.getByRole('tab', { name: 'Info' })
  await infoTab.focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'Display' })).toHaveAttribute('aria-selected', 'true')

  const navigatorSplitter = page.getByRole('separator', { name: 'Resize navigator' })
  const box = await navigatorSplitter.boundingBox()
  expect(box).not.toBeNull()
  if (box === null) return
  const beforeDrag = Number(await navigatorSplitter.getAttribute('aria-valuenow'))
  await page.mouse.move(box.x + box.width / 2, box.y + 30)
  await page.mouse.down()
  await page.mouse.move(box.x + 42, box.y + 30)
  await page.mouse.up()
  await expect(navigatorSplitter).toHaveAttribute('aria-valuenow', String(beforeDrag + 40))
})

test('opens, filters, closes, and restores focus around the command palette', async ({ page }) => {
  const trigger = page.getByRole('button', { name: 'Open command palette' })
  await trigger.focus()
  await page.keyboard.press('Control+K')
  const palette = page.getByRole('dialog', { name: 'Command palette' })
  await expect(palette).toBeVisible()
  const search = page.getByRole('textbox', { name: 'Search commands' })
  await expect(search).toBeFocused()
  await search.fill('theme')
  await expect(page.getByRole('option', { name: /Toggle color theme/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(palette).toBeHidden()
  await expect(trigger).toBeFocused()

  await page.keyboard.press('Control+K')
  await page.getByRole('textbox', { name: 'Search commands' }).fill('theme')
  await page.getByRole('option', { name: /Toggle color theme/ }).click()
  await expect(palette).toBeHidden()
  await expect(page.locator('.workbench-theme')).toHaveAttribute('data-theme', 'light')
})

test('persists theme, panel preferences, and source names without file contents', async ({
  page,
}) => {
  await openSample(page)
  await page.getByRole('button', { name: 'Use light theme' }).click()
  await expect(page.locator('.workbench-theme')).toHaveAttribute('data-theme', 'light')
  const splitter = page.getByRole('separator', { name: 'Resize navigator' })
  await splitter.focus()
  await page.keyboard.press('ArrowRight')
  const width = await splitter.getAttribute('aria-valuenow')
  const persisted = await page.evaluate(() => ({ ...localStorage }))
  expect(JSON.stringify(persisted)).not.toContain('Generated calibrated SEM-like surface')
  await page.reload()
  await expect(page.locator('.workbench-theme')).toHaveAttribute('data-theme', 'light')
  await expect(page.getByRole('separator', { name: 'Resize navigator' })).toHaveAttribute(
    'aria-valuenow',
    width ?? '',
  )
  await expect(page.getByRole('button', { name: 'sample-sem.gsf recent' })).toBeVisible()
})

test('collapses the navigator on a narrow desktop while preserving the viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 960, height: 720 })
  await expect(page.getByRole('region', { name: 'Workspace navigator' })).toBeHidden()
  await expect(page.getByRole('region', { name: 'Image viewport' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Inspector' })).toBeVisible()
})

test('opens a featured original, then replaces it without closing the source twice', async ({
  page,
}) => {
  test.setTimeout(60_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const featured = page.getByRole('button', { name: /Gold nanoparticles/ })
  await featured.click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  await expect(gallery.getByRole('searchbox')).toHaveValue('Gold nanoparticles')
  const cards = gallery.locator('.example-card')
  await expect(cards).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(featured).toBeFocused()
  await page.getByRole('button', { name: 'Examples mode' }).click()
  await gallery.getByRole('searchbox').fill('HeLa')
  await expect(cards).toHaveCount(4)
  for (const name of [
    'Dividing HeLa cells (original JPEG)',
    'Dividing HeLa cells (real EM)',
    'HeLa cell section topography',
  ]) {
    await expect(cards.getByRole('heading', { name, exact: true })).toBeVisible()
  }
  const original = gallery
    .locator('.example-card')
    .filter({ hasText: 'Dividing HeLa cells (original JPEG)' })
  await original.getByRole('button', { name: 'Open example', exact: true }).click()
  await expect(gallery).toBeHidden({ timeout: 30_000 })
  await expect(page.locator('.inspector-facts')).toContainText('3260')
  await expect(page.locator('.inspector-facts')).toContainText('2646')
  await expect(page.locator('.inspector-facts')).toContainText('Uncalibrated')
  await page.getByRole('button', { name: 'Examples mode' }).click()
  await expect(gallery.getByRole('searchbox')).toHaveValue('')
  const ecoli = gallery
    .locator('.example-card')
    .filter({ hasText: 'E. coli colony (original JPEG)' })
  await ecoli.getByRole('button', { name: 'Open example', exact: true }).click()
  await expect(gallery).toBeHidden({ timeout: 30_000 })
  await expect(page.locator('.inspector-facts')).toContainText('700')
  await expect(page.locator('.inspector-facts')).toContainText('475')
  expect(errors).toEqual([])
})

test('lists registered formats and keeps OME-Zarr source actions keyboard accessible', async ({
  page,
}) => {
  await page.getByText('Supported formats (138)').click()
  await expect(page.getByText('Delmic Odemis HDF5')).toBeVisible()
  const trigger = page.getByRole('button', { name: 'OME-Zarr', exact: true })
  await trigger.press('Enter')
  await expect(page.getByRole('button', { name: 'Open OME-Zarr ZIP' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open OME-Zarr directory' })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Open OME-Zarr URL' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Open remote OME-Zarr store' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(page.getByRole('button', { name: 'Open OME-Zarr ZIP' })).toBeHidden()
})

test('shows all source actions and a dismissible inspector at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Use light theme' }).click()
  const toolbar = page.getByRole('toolbar', { name: 'Workspace actions' })
  expect(await toolbar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await expect(page.getByRole('button', { name: 'OME-Zarr', exact: true })).toBeInViewport()
  const specimen = page.getByRole('button', { name: /Gold nanoparticles/ })
  await specimen.click()
  const search = page.getByRole('searchbox', { name: 'Search' })
  await expect(search).toBeFocused()
  await expect(search).toBeInViewport({ ratio: 1 })
  expect((await search.boundingBox())?.width).toBeGreaterThan(140)
  await page.keyboard.press('Escape')
  await expect(specimen).toBeFocused()
  const inspector = page.getByRole('region', { name: 'Inspector' })
  await expect(inspector).toBeHidden()
  const browse = page.getByRole('button', { name: 'Browse mode' })
  await browse.press('Enter')
  await expect(inspector).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Info' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(inspector).toBeHidden()
  await expect(browse).toBeFocused()
  await openSample(page)
  await page.getByRole('button', { name: 'ROI mode' }).click()
  await expect(inspector.getByRole('tab', { name: 'ROI' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('button', { name: 'Close inspector' }).click()
  await expect(inspector).toBeHidden()
})
