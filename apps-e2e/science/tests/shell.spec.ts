import { scenarioArtifact } from '@pji-workbench/test-corpus'
import { expect, type Page, test } from '@playwright/test'
import { draw } from './support/regions.js'
import { attachScenarioEvidence } from './support/scenario-evidence.js'
import {
  openAnalysisTask,
  openSample,
  openWorkbench,
  panelButton,
  waitForWorkbenchSettled,
} from './support/workbench.js'

/** Two small FITS pictures in one file. */
function twoImages(): Buffer {
  const image = (first: boolean) => {
    const cards = [
      first ? 'SIMPLE  =                    T' : "XTENSION= 'IMAGE   '",
      'BITPIX  =                    8',
      'NAXIS   =                    2',
      'NAXIS1  =                   32',
      'NAXIS2  =                   32',
      ...(first
        ? ['EXTEND  =                    T']
        : ['PCOUNT  =                    0', 'GCOUNT  =                    1']),
      'END',
    ]
    return Buffer.concat([
      Buffer.from(
        cards
          .map((card) => card.padEnd(80))
          .join('')
          .padEnd(2880),
      ),
      Buffer.alloc(2880, first ? 17 : 83, 'latin1'),
    ])
  }
  return Buffer.concat([image(true), image(false)])
}

/** A gray TIFF of 2 by 2 pixels with 300 dots for each inch. */
function scannedTiff(): Buffer {
  const entries = [
    [256, 3, 2],
    [257, 3, 2],
    [258, 3, 8],
    [259, 3, 1],
    [262, 3, 1],
    [273, 4, 160],
    [277, 3, 1],
    [278, 3, 2],
    [279, 4, 4],
    [282, 5, 164],
    [283, 5, 164],
    [296, 3, 2],
  ] as const
  const file = Buffer.alloc(172)
  file.write('II*')
  file.writeUInt32LE(8, 4)
  file.writeUInt16LE(entries.length, 8)
  entries.forEach(([tag, type, value], index) => {
    file.writeUInt16LE(tag, 10 + 12 * index)
    file.writeUInt16LE(type, 12 + 12 * index)
    file.writeUInt32LE(1, 14 + 12 * index)
    file.writeUInt32LE(value, 18 + 12 * index)
  })
  file.writeUInt32LE(300, 164)
  file.writeUInt32LE(1, 168)
  return file
}

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

test.afterEach(async ({ page }, testInfo) => {
  await attachScenarioEvidence(page, testInfo, scenarioArtifact('generated.calibrated-particles'), {
    capabilities: ['accessibility.keyboard'],
  })
})

/** Text below 11 px, and controls with one line that have none of the three heights. */
async function offTheScale(page: Page): Promise<readonly string[]> {
  return page.evaluate(() => {
    const found: string[] = []
    // These parts belong to other pages of the program and have cards instead of controls.
    const others = '.viewport-stage:not(.viewport-stage--has-data)'
    for (const element of document.querySelectorAll<HTMLElement>('.workbench-theme *')) {
      const box = element.getBoundingClientRect()
      if (box.width === 0 || box.height === 0 || element.closest('.visually-hidden')) continue
      const style = getComputedStyle(element)
      if (style.visibility === 'hidden') continue
      const name = `${element.tagName} ${element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 30)}`
      const text = [...element.childNodes].filter(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
      )
      if (text.length > 0 && Number.parseFloat(style.fontSize) < 11)
        found.push(`${style.fontSize} ${name}`)
      if (element.closest(others) || element.matches('[role="tab"]')) continue
      const field = 'input:not([type="checkbox"], [type="radio"], [type="range"]), select'
      if (!element.matches(`button, ${field}`)) continue
      const range = document.createRange()
      range.selectNodeContents(element)
      const lines = new Set(
        [...range.getClientRects()].map(({ top, height }) => Math.round((top + height / 2) / 8)),
      )
      if (!element.matches(field) && lines.size > 1) continue
      if (![24, 30, 32].includes(Math.round(box.height * 10) / 10))
        found.push(`${box.height} ${name}`)
    }
    return [...new Set(found)]
  })
}

test('has three heights for controls and no small text', async ({ page }) => {
  await openSample(page)
  const tabs = page.getByRole('region', { name: 'Inspector' }).getByRole('tab')
  for (const tab of await tabs.all()) {
    await tab.click()
    expect(await offTheScale(page), (await tab.textContent()) ?? '').toEqual([])
  }
  await panelButton(page, 'Files').click()
  await panelButton(page, 'Results').click()
  for (const tab of ['Results', 'Steps']) {
    await page.getByRole('tab', { name: tab, exact: true }).click()
    expect(await offTheScale(page), tab).toEqual([])
  }
  for (const [menu, item] of [
    ['Open', 'Web address'],
    ['Project', 'Open project'],
  ] as const) {
    await page.getByRole('banner').getByRole('button', { name: menu, exact: true }).click()
    expect(await offTheScale(page), menu).toEqual([])
    await page.getByRole('menuitem', { name: item, exact: true }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    expect(await offTheScale(page), item).toEqual([])
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  // The dialog gives the focus back before the next one opens.
  await expect(page.getByRole('button', { name: 'Project', exact: true })).toBeFocused()
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('combobox', { name: 'Search commands' })).toBeFocused()
  expect(await offTheScale(page), 'Search commands').toEqual([])
  await page.keyboard.press('Escape')
  await panelButton(page, 'Agent').click()
  await expect(page.getByRole('dialog', { name: 'Agent settings' })).toBeVisible()
  expect(await offTheScale(page), 'Agent').toEqual([])
})

test('exposes the workbench landmarks and local-first source controls', async ({ page }) => {
  await expect(page).toHaveTitle('PureJsImage Lab · Scientific image analysis')
  await expect(page.getByRole('banner')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'PureJsImage Lab' })).toBeVisible()
  const start = page.getByRole('region', { name: 'Image viewport' })
  await expect(start.getByRole('button', { name: 'Open files' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Panels' })).toBeVisible()
  await expect(page.getByRole('status', { name: 'Workbench status' })).toContainText(
    'Files stay on this device',
  )

  await page.getByRole('button', { name: 'Open', exact: true }).press('Enter')
  const items = page.getByRole('menuitem')
  await expect(items).toHaveText([
    'Files',
    'Web address',
    'OME-Zarr folder',
    'OME-Zarr ZIP',
    'OME-Zarr web address',
  ])
  await expect(items.first()).toBeFocused()
  await page.keyboard.press('End')
  await expect(items.last()).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(items.first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Open', exact: true })).toBeFocused()
})

test('shows the results, and in one place the steps that led to them', async ({ page }) => {
  await openSample(page)
  await panelButton(page, 'Results').click()
  const output = page.getByRole('region', { name: 'Analysis output' })
  await expect(output.getByRole('tab')).toHaveText(['Results', 'Steps'])
  await output.getByRole('tab', { name: 'Steps' }).click()
  await expect(output.getByRole('region', { name: 'Analysis steps' })).toContainText(
    'No steps yet. They are saved with this project.',
  )
  const changes = output.getByRole('region', { name: 'Changes of the project' })
  await expect(changes).toContainText('Opened sample-sem.gsf')
  await draw(page, 'Rectangle', [40, 40], [90, 90])
  const task = await openAnalysisTask(page, 'Find areas past a threshold')
  await task.getByRole('button', { name: 'Find connected regions' }).click()
  await expect(output.getByTestId('analysis-results')).toBeVisible()
  await output.getByRole('tab', { name: 'Steps' }).click()
  await expect(changes).toContainText(/Changed the analysis, now \d+ steps/u)
  await expect(changes).toContainText('Added Rectangle 1')
  await expect(output.getByRole('region', { name: 'Log' })).toContainText('The image was there')
  // Nobody has to know how the Lab is built to read what happened.
  await expect(output).not.toContainText(
    /ROI|pipeline|graph|dataset|mapping|purejsimage|revision/iu,
  )
})

test('gives the image more than half of the window', async ({ page }) => {
  for (const { width, height, image } of [
    { width: 1366, height: 768, image: { x: 44, y: 80, width: 1034, height: 664 } },
    { width: 1920, height: 1080, image: { x: 44, y: 80, width: 1556, height: 976 } },
  ]) {
    await page.setViewportSize({ width, height })
    await page.reload()
    await waitForWorkbenchSettled(page)
    await openSample(page)
    for (const name of ['Files', 'Analysis output'])
      await expect(page.getByRole('region', { name, exact: true })).toBeHidden()
    await expect(page.getByRole('region', { name: 'Inspector' })).toBeVisible()
    const box = await page.getByRole('img', { name: /Scientific image viewport/u }).boundingBox()
    expect(box).toEqual(image)
    expect((image.width * image.height) / (width * height)).toBeGreaterThan(0.55)
    const overflow = await page.evaluate(() => {
      const { scrollWidth, scrollHeight, clientWidth, clientHeight } = document.documentElement
      return [scrollWidth - clientWidth, scrollHeight - clientHeight]
    })
    expect(overflow).toEqual([0, 0])
  }
})

test('shows the whole image again when a panel takes some of its room', async ({ page }) => {
  await openSample(page)
  const image = page.getByRole('img', { name: /Scientific image viewport/u })
  for (const name of ['Results', 'Files'] as const) {
    await panelButton(page, name).click()
    await waitForWorkbenchSettled(page)
    const box = await image.boundingBox()
    // The sample has 2048 x 1536 pixels, and the view keeps 12 pixels free around it.
    const fit = Math.min(((box?.width ?? 0) - 24) / 2048, ((box?.height ?? 0) - 24) / 1536)
    await expect
      .poll(async () => Number(await image.getAttribute('data-camera-zoom')))
      .toBeCloseTo(fit, 4)
  }
})

test('opens the files of a source with several images', async ({ page }) => {
  await page.getByLabel('Choose local scientific files').setInputFiles({
    name: 'two-images.fits',
    mimeType: 'application/octet-stream',
    buffer: twoImages(),
  })
  const files = page.getByRole('region', { name: 'Files', exact: true })
  await expect(files).toBeVisible()
  await files.getByRole('button', { name: 'Close files' }).click()
  await expect(files).toBeHidden()
  await expect(panelButton(page, 'Files')).toHaveAttribute('aria-pressed', 'false')
  const info = page.getByTestId('file-info')
  await expect(info).toContainText('2 images in one file')
  await expect(info).toContainText('On the screen: one image')
  await info.getByRole('button', { name: 'Show all images' }).click()
  await expect(files).toBeVisible()
})

test('does not show the resolution for printing as the size of a pixel', async ({ page }) => {
  await page
    .getByLabel('Choose local scientific files')
    .setInputFiles({ name: 'scan.tif', mimeType: 'image/tiff', buffer: scannedTiff() })
  await waitForWorkbenchSettled(page)
  const status = page.getByRole('status', { name: 'Workbench status' })
  await expect(status).toContainText('Print resolution 300 dpi')
  await expect(status).not.toContainText('per pixel')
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

  await panelButton(page, 'Files').click()
  const navigatorSplitter = page.getByRole('separator', { name: 'Resize files' })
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
  const trigger = page.getByRole('button', { name: 'Search commands' })
  await trigger.focus()
  await page.keyboard.press('Control+K')
  const palette = page.getByRole('dialog', { name: 'Search commands' })
  await expect(palette).toBeVisible()
  const search = page.getByRole('combobox', { name: 'Search commands' })
  const theme = page.getByRole('option', { name: /^Switch between dark and light/u })
  await expect(search).toBeFocused()
  await search.fill('theme')
  await expect(theme).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(palette).toBeHidden()
  await expect(trigger).toBeFocused()

  await page.keyboard.press('Control+K')
  await search.fill('theme')
  await theme.click()
  await expect(palette).toBeHidden()
  await expect(page.locator('.workbench-theme')).toHaveAttribute('data-theme', 'light')
})

test('runs a command from the search with the keyboard alone', async ({ page }) => {
  await page.keyboard.press('Control+K')
  const search = page.getByRole('combobox', { name: 'Search commands' })
  const chosen = page.getByRole('option', { selected: true })
  await expect(chosen).toHaveText(/^Open files/u)
  await page.keyboard.press('ArrowDown')
  await expect(chosen).toHaveText(/^Open a saved project|^New project/u)
  await expect(search).toHaveAttribute('aria-activedescendant', /.+/u)
  // The focus stays in the field, so the page behind it gets no key.
  await page.keyboard.press('Tab')
  await expect(search).toBeFocused()
  await search.fill('zzz')
  await expect(page.getByRole('option')).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'No command' })).toBeVisible()
  // An operation is found by its words and by the name that scripts use, and says what it needs.
  await search.fill('unsharp')
  await expect(page.getByRole('option')).toHaveCount(0)
  await search.fill('light')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.workbench-theme')).toHaveAttribute('data-theme', 'light')

  await openSample(page)
  await page.keyboard.press('Control+K')
  await search.fill('unsharp')
  await expect(chosen).toHaveText('Sharpen (unsharp mask)Operation')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('region', { name: 'Selected operation' })).toContainText(
    'Sharpen (unsharp mask)',
  )
})

test('leaves the focus where a person put it while a menu opens', async ({ page }) => {
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('button[aria-haspopup="menu"]')?.click()
    // A menu that is open belongs to the top layer at once.
    const items = document.querySelectorAll<HTMLElement>(':popover-open [role="menuitem"]')
    items[items.length - 1]?.focus()
  })
  // The browser reports the open menu in a later task.
  await page.waitForTimeout(100)
  await expect(page.getByRole('menuitem').last()).toBeFocused()
})

test('persists theme, panel preferences, and source names without file contents', async ({
  page,
}) => {
  await openSample(page)
  await page.getByRole('button', { name: 'Light theme' }).click()
  await expect(page.locator('.workbench-theme')).toHaveAttribute('data-theme', 'light')
  await panelButton(page, 'Files').click()
  const splitter = page.getByRole('separator', { name: 'Resize files' })
  await splitter.focus()
  await page.keyboard.press('ArrowRight')
  const width = await splitter.getAttribute('aria-valuenow')
  const persisted = await page.evaluate(() => ({ ...localStorage }))
  expect(JSON.stringify(persisted)).not.toContain('Generated calibrated SEM-like surface')
  await page.reload()
  await expect(page.locator('.workbench-theme')).toHaveAttribute('data-theme', 'light')
  await panelButton(page, 'Files').click()
  await expect(page.getByRole('separator', { name: 'Resize files' })).toHaveAttribute(
    'aria-valuenow',
    width ?? '',
  )
  const files = page.getByRole('region', { name: 'Files' })
  await expect(files.getByRole('heading', { name: 'Opened before' })).toBeVisible()
  await expect(files.getByRole('listitem').getByText('sample-sem.gsf')).toBeVisible()
})

test('moves through the tabs with the arrow keys', async ({ page }) => {
  await openSample(page)
  const tabs = page.getByRole('region', { name: 'Inspector' }).getByRole('tab')
  await tabs.first().focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(tabs.nth(2)).toBeFocused()
  await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Home')
  await expect(tabs.first()).toBeFocused()
})

test('closes a hint when a panel opens', async ({ page }) => {
  await openSample(page)
  const files = panelButton(page, 'Files')
  const hint = page.getByRole('tooltip').getByText('Files', { exact: true })
  await files.hover()
  await expect(hint).toHaveCSS('opacity', '1')
  await page.keyboard.press('Control+k')
  await page.keyboard.press('Escape')
  await expect(hint).toHaveCSS('opacity', '0')
  // The pointer has to leave the button and come back.
  await page.mouse.move(600, 400)
  await files.hover()
  await expect(hint).toHaveCSS('opacity', '1')
  await files.click()
  await expect(page.getByRole('region', { name: 'Files' })).toBeVisible()
  await files.click()
  await expect(page.getByRole('region', { name: 'Files' })).toHaveCount(0)
  await expect(hint).toHaveCSS('opacity', '0')
})

test('lays the files over the image in a narrow window', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 720 })
  await openSample(page)
  const image = page.getByRole('img', { name: /Scientific image viewport/u })
  const before = await image.boundingBox()
  await panelButton(page, 'Files').click()
  const files = page.getByRole('region', { name: 'Files', exact: true })
  await expect(files).toBeVisible()
  await page.getByRole('button', { name: 'Open the panel' }).click()
  await expect(page.getByRole('region', { name: 'Inspector' })).toBeVisible()
  await expect(files).toBeVisible()
  expect(await image.boundingBox()).toEqual(before)
})

test('opens an original from the library, then replaces it without closing the source twice', async ({
  page,
}) => {
  test.setTimeout(60_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const all = page.getByRole('button', { name: 'Show all examples' })
  await all.click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  await gallery.getByRole('searchbox').fill('Gold nanoparticles')
  const cards = gallery.locator('.example-card')
  await expect(cards).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(all).toBeFocused()
  await panelButton(page, 'Examples').click()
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
  await expect(page.getByTestId('file-info')).toContainText('3260 px')
  await expect(page.getByTestId('file-info')).toContainText('2646 px')
  await expect(page.getByTestId('file-info')).toContainText('Pixel sizenot in this file')
  await panelButton(page, 'Examples').click()
  await expect(gallery.getByRole('searchbox')).toHaveValue('')
  const ecoli = gallery
    .locator('.example-card')
    .filter({ hasText: 'E. coli colony (original JPEG)' })
  await ecoli.getByRole('button', { name: 'Open example', exact: true }).click()
  await expect(gallery).toBeHidden({ timeout: 30_000 })
  await expect(page.getByTestId('file-info')).toContainText('700 px')
  await expect(page.getByTestId('file-info')).toContainText('475 px')
  expect(errors).toEqual([])
})

test('lists registered formats and keeps OME-Zarr source actions keyboard accessible', async ({
  page,
}) => {
  await panelButton(page, 'Files').click()
  await page.getByText('Supported formats (140)').click()
  await expect(page.getByText('Delmic Odemis HDF5')).toBeVisible()
  const trigger = page.getByRole('button', { name: 'Open', exact: true })
  await trigger.press('Enter')
  await expect(page.getByRole('menuitem').first()).toBeFocused()
  await page.keyboard.press('End')
  await expect(page.getByRole('menuitem', { name: 'OME-Zarr web address' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Open OME-Zarr from the web' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(page.getByRole('menuitem', { name: 'OME-Zarr ZIP' })).toBeHidden()
})

test('shows all source actions and a dismissible inspector at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Light theme' }).click()
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await page.getByRole('banner').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  }
  const toolbar = page.getByRole('toolbar', { name: 'Workspace actions' })
  expect(await toolbar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await toolbar.getByRole('button', { name: 'Open', exact: true }).click()
  for (const item of await page.getByRole('menuitem').all())
    await expect(item).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  const examples = page.getByRole('button', { name: 'Show all examples' })
  await examples.click()
  const search = page.getByRole('searchbox', { name: 'Search' })
  await expect(search).toBeFocused()
  await expect(search).toBeInViewport({ ratio: 1 })
  expect((await search.boundingBox())?.width).toBeGreaterThan(140)
  await page.keyboard.press('Escape')
  await expect(examples).toBeFocused()
  const inspector = page.getByRole('region', { name: 'Inspector' })
  await expect(inspector).toBeHidden()
  await openSample(page)
  await expect(inspector).toBeHidden()
  const open = page.getByRole('button', { name: 'Open the panel' })
  await open.press('Enter')
  await expect(inspector).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Info' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(inspector).toBeHidden()
  await expect(open).toBeFocused()
  await page.getByRole('button', { name: 'Contrast', exact: true }).click()
  await expect(inspector.getByRole('tab', { name: 'Display' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await page.getByRole('button', { name: 'Close panel' }).click()
  await expect(inspector).toBeHidden()
})

test('shows rows of a result at phone width, and only they scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openSample(page)
  const inspector = page.getByRole('region', { name: 'Inspector' })
  await page.getByRole('button', { name: 'Open the panel' }).click()
  const task = await openAnalysisTask(page, 'Find areas past a threshold')
  await task.getByRole('button', { name: 'Find connected regions' }).click()
  const output = page.getByRole('region', { name: 'Analysis output' })
  await expect(output.getByRole('region', { name: 'Object measurements' })).toBeVisible()
  await inspector.getByRole('button', { name: 'Close panel' }).click()

  // The names of the columns and three rows. A row is wider than the screen.
  const third = await output.getByRole('row').nth(3).boundingBox()
  const panel = await output.boundingBox()
  if (third === null || panel === null) throw new Error('The result has three rows.')
  expect(third.y + third.height).toBeLessThanOrEqual(panel.y + panel.height)
  const scrolled = await output.evaluate((part) =>
    [...part.querySelectorAll('*')]
      .filter((element) => {
        const { overflowY } = getComputedStyle(element)
        return overflowY === 'auto' && element.scrollHeight > element.clientHeight
      })
      .map(({ className }) => className),
  )
  expect(scrolled).toEqual(['result-table'])
  // The image is still the largest part.
  const image = await page.getByRole('img', { name: /Scientific image viewport/u }).boundingBox()
  expect(image?.height).toBeGreaterThan(400)
  await output.getByRole('button', { name: 'Make results larger' }).click()
  await output.getByRole('button', { name: 'Make results smaller' }).click()
  await expect.poll(async () => (await output.boundingBox())?.height).toBe(338)
})

test('keeps the rail free of the results with a page zoom of 200 percent', async ({ page }) => {
  // A window of 1366 by 768 pixels has half of them then.
  await page.setViewportSize({ width: 683, height: 384 })
  await openSample(page)
  const agent = panelButton(page, 'Agent')
  const before = await agent.boundingBox()
  await panelButton(page, 'Results').click()
  const output = page.getByRole('region', { name: 'Analysis output' })
  await expect(output).toBeVisible()
  const panel = await output.boundingBox()
  expect(await agent.boundingBox()).toEqual(before)
  for (const button of await page
    .getByRole('navigation', { name: 'Panels' })
    .getByRole('button')
    .all()) {
    const box = await button.boundingBox()
    if (box === null || panel === null) throw new Error('The rail and the results are there.')
    expect(box.x + box.width).toBeLessThanOrEqual(panel.x)
  }
  await agent.click()
  await expect(page.getByRole('heading', { name: 'Agent' })).toBeVisible()
})

test('ends a long status with three dots on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: /^Petal cells in a paper/u }).click()
  const bar = page.getByRole('contentinfo')
  await expect(bar).toContainText('PLOS ONE', { timeout: 20_000 })
  await page.getByRole('img', { name: /^Page/u }).hover()
  await expect(bar).toContainText('From the top')
  const credit = bar.locator('.ui-status-item').filter({ hasText: 'PLOS ONE' })
  const [text, room] = await credit.evaluate((item) => [item.scrollWidth, item.clientWidth])
  expect(text).toBeGreaterThan(room ?? 0)
  await expect(credit).toHaveCSS('text-overflow', 'ellipsis')
  expect((await credit.boundingBox())?.width).toBeGreaterThan(20)
})

test('keeps the value under the pointer in sight on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: /^Titan, seen by ALMA/u }).click()
  const image = page.getByRole('img', { name: /Scientific image viewport/u })
  await waitForWorkbenchSettled(page)
  await image.hover()
  const value = page.getByTestId('pointer-readout').getByText(/^Value/u)
  await expect(value).toContainText('Jy/beam')
  const box = await value.boundingBox()
  if (box === null) throw new Error('The value is on the screen.')
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(390)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})
