import AxeBuilder from '@axe-core/playwright'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { chooseImageTool, openWorkbench, panelButton, pointerReadout } from './support/workbench.js'

const first = [
  'Gold nanoparticles',
  'Step height grid',
  'Titan, seen by ALMA',
  'Petal cells in a paper',
  'Microtubules in a HeLa cell',
]

const start = (page: Page): Locator =>
  page.getByRole('region', { name: 'Open a scientific image, stack, spectrum or paper' })
const card = (page: Page, name: string): Locator =>
  start(page).getByRole('listitem').filter({ hasText: name })
const image = (page: Page): Locator => page.getByRole('img', { name: /Scientific image viewport/u })
const task = (page: Page, words: string): Locator =>
  page.getByRole('status').filter({ hasText: words })

/** A request for this file waits until the test lets it go on. */
async function hold(page: Page, path: string): Promise<() => void> {
  let go = (): void => undefined
  const free = new Promise<void>((resolve) => {
    go = resolve
  })
  await page.route(path, async (route) => {
    await free
    await route.continue().catch(() => undefined)
  })
  return go
}

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

test('shows what one can open, five examples and the way to all others', async ({ page }) => {
  await expect(start(page)).toBeVisible()
  await expect(start(page)).toContainText('or drop files here. Files stay on this device.')
  for (const name of first) await expect(start(page).getByRole('button', { name })).toBeVisible()
  await expect(card(page, 'Gold nanoparticles')).toContainText('Electron microscope, 15.5 nm wide')
  await expect(card(page, 'Gold nanoparticles')).toContainText('Measure a particle about 5 nm wide')
  await expect(card(page, 'Gold nanoparticles')).toContainText('Sytwu and others 2023, CC0')
  await expect(start(page).getByRole('button')).toHaveText([
    'Open files',
    'Open a citation',
    ...first.map((name) => new RegExp(`^${name}`, 'u')),
    'Show all examples',
    'Saved project',
    'Web address',
    'OME-Zarr folder or ZIP',
    'Which files can I open?',
  ])
})

test('chooses files and a citation from this computer', async ({ page }) => {
  for (const name of ['Open files', 'Open a citation']) {
    const chosen = page.waitForEvent('filechooser')
    await start(page).getByRole('button', { name }).click()
    const chooser = await chosen
    expect(chooser.isMultiple()).toBe(true)
    expect(await chooser.element().getAttribute('accept')).toContain('.json')
  }
})

test('opens files that are dropped anywhere in the window', async ({ page }) => {
  const dataTransfer = await page.evaluateHandle(async () => {
    const response = await fetch('/registered-control/image.gsf')
    const transfer = new DataTransfer()
    transfer.items.add(new File([await response.blob()], 'dropped.gsf'))
    return transfer
  })
  await page.dispatchEvent('.app-bar', 'dragover', { dataTransfer })
  await expect(start(page)).toHaveAttribute('data-dropping', 'true')
  // The files were taken away again.
  await expect(start(page)).toHaveAttribute('data-dropping', 'false')
  await page.dispatchEvent('.app-bar', 'drop', { dataTransfer })
  await expect(page.locator('.dataset-breadcrumb')).toContainText('dropped.gsf')
})

test('opens the links below the examples and gives the focus back', async ({ page }) => {
  for (const [name, dialog] of [
    ['Saved project', 'Recent projects'],
    ['Web address', 'Open remote scientific source'],
    ['Show all examples', 'Example library'],
  ] as const) {
    const button = start(page).getByRole('button', { name })
    await button.click()
    await expect(page.getByRole('dialog', { name: dialog })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: dialog })).toBeHidden()
    await expect(button).toBeFocused()
  }
  await start(page).getByRole('button', { name: 'OME-Zarr folder or ZIP' }).click()
  await expect(page.getByRole('menuitem')).toHaveText(['OME-Zarr folder', 'OME-Zarr ZIP'])
  await page.keyboard.press('Escape')
  await start(page).getByRole('button', { name: 'Which files can I open?' }).click()
  await expect(page.getByText('Supported formats')).toBeVisible()
})

test('opens the gold example ready to measure a particle', async ({ page }) => {
  await start(page).getByRole('button', { name: 'Gold nanoparticles' }).click()
  await expect(image(page)).toBeVisible({ timeout: 15_000 })
  await expect(image(page)).toBeFocused()
  const hint = task(page, 'Measure a particle about 5 nm wide')
  await expect(hint).toContainText('Drag a rectangle over one.')
  await expect(
    page
      .getByRole('toolbar', { name: 'Image tools' })
      .getByRole('button', { name: 'Rectangle', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  const box = await image(page).boundingBox()
  if (box === null) throw new Error('The image has no place.')
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6)
  await page.mouse.up()
  await expect(hint).toBeHidden()
})

test('opens Titan at plane 10 with the spectrum of pixel 24, 38', async ({ page }) => {
  await start(page).getByRole('button', { name: 'Titan, seen by ALMA' }).click()
  await expect(image(page)).toBeVisible({ timeout: 15_000 })
  const navigation = page.getByRole('region', { name: 'Dataset navigation' })
  await expect(navigation.getByRole('slider')).toHaveValue('10')
  await expect(page.locator('.viewer-controls')).toContainText('24, 38', { timeout: 15_000 })
  const hint = task(page, 'Click a pixel and read its spectrum')
  await expect(hint).toBeVisible()
  const box = await image(page).boundingBox()
  if (box === null) throw new Error('The image has no place.')
  await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.5)
  await expect(hint).toBeHidden()
  await expect(page.locator('.viewer-controls')).not.toContainText('24, 38')
})

test('opens the stack at plane 16 and keeps the task until another plane', async ({ page }) => {
  await start(page).getByRole('button', { name: 'Microtubules in a HeLa cell' }).click()
  await expect(image(page)).toBeVisible({ timeout: 15_000 })
  const slider = page.getByRole('region', { name: 'Dataset navigation' }).getByRole('slider')
  await expect(slider).toHaveValue('16')
  const hint = task(page, 'Step through 3.6 µm of depth')
  await expect(hint).toBeVisible()
  await slider.press('ArrowRight')
  await expect(slider).toHaveValue('17')
  await expect(hint).toBeHidden()
})

test('opens the paper at its figure, ready to choose a panel', async ({ page }) => {
  await start(page).getByRole('button', { name: 'Petal cells in a paper' }).click()
  const hint = task(page, 'Cite one panel of Figure 2')
  await expect(hint).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('textbox', { name: 'Page' })).toHaveValue('4')
  await expect(
    page.getByRole('toolbar', { name: 'Page tools' }).getByRole('button', { name: 'Region' }),
  ).toHaveAttribute('aria-pressed', 'true')
  await hint.getByRole('button', { name: 'Close this hint' }).click()
  await expect(hint).toBeHidden()
})

test('takes the task of the paper away when a place is chosen', async ({ page }) => {
  await start(page).getByRole('button', { name: 'Petal cells in a paper' }).click()
  const hint = task(page, 'Cite one panel of Figure 2')
  await expect(hint).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('textbox', { name: 'Page' })).toHaveValue('4')
  const box = await page.getByRole('region', { name: 'Image viewport' }).boundingBox()
  if (box === null) throw new Error('The page has no place.')
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await expect(async () => {
    await page.mouse.move(x - 60, y - 60)
    await page.mouse.down()
    await page.mouse.move(x + 20, y + 20, { steps: 4 })
    await page.mouse.up()
    await expect(hint).toBeHidden({ timeout: 1_000 })
  }).toPass()
})

test('shows the heights of the grid with their unit', async ({ page }) => {
  await start(page).getByRole('button', { name: 'Step height grid' }).click()
  await expect(image(page)).toBeVisible({ timeout: 15_000 })
  await expect(task(page, 'Read heights with their unit')).toBeVisible()
  const box = await image(page).boundingBox()
  if (box === null) throw new Error('The image has no place.')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await expect(pointerReadout(page)).toContainText('nm')
})

test('shows the way of an example on its card and stops it there', async ({ page }) => {
  const release = await hold(page, '**/examples/corpus/titan-ch3cn.fits')
  const titan = card(page, 'Titan, seen by ALMA')
  const before = await start(page).getByRole('listitem').evaluateAll(places)
  await titan.getByRole('button', { name: 'Titan, seen by ALMA' }).click()
  await expect(titan).toHaveAttribute('aria-busy', 'true')
  await expect(titan.getByRole('status')).toContainText('Opening, 1.')
  // Nothing moves, and the page stays as it is.
  expect(await start(page).getByRole('listitem').evaluateAll(places)).toEqual(before)
  await expect(page.getByText('Opening source in the imaging Worker')).toHaveCount(0)
  await titan.getByRole('button', { name: 'Cancel' }).click()
  await expect(titan).toHaveAttribute('aria-busy', 'false')
  await expect(titan.getByRole('status')).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
  release()
  await page.waitForTimeout(300)
  await expect(start(page)).toBeVisible()
  await start(page).getByRole('button', { name: 'Step height grid' }).click()
  await expect(page.locator('.dataset-breadcrumb')).toContainText('image_7.mi')
})

test('@a11y keeps the line of a card still for a person who wants less motion', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await hold(page, '**/examples/corpus/gold-hrtem-crop.gsf')
  const moving = () =>
    page.evaluate(
      () => document.getAnimations().filter(({ playState }) => playState === 'running').length,
    )
  await start(page)
    .getByRole('button', { name: /^Gold nanoparticles/ })
    .click()
  await expect(card(page, 'Gold nanoparticles')).toContainText('Opening')
  await expect.poll(moving).toBe(0)
  await page.getByRole('button', { name: 'Show all examples' }).click()
  await expect(page.getByRole('dialog', { name: 'Example library' })).toContainText('Opening')
  await expect.poll(moving).toBe(0)
})

test('says at the card that an example did not load, and tries again', async ({ page }) => {
  await page.route('**/examples/corpus/titan-ch3cn.fits', (route) => route.abort())
  const titan = card(page, 'Titan, seen by ALMA')
  await titan.getByRole('button', { name: 'Titan, seen by ALMA' }).click()
  await expect(titan.getByRole('alert')).toContainText('Check the connection')
  await expect(page.getByRole('alert')).toHaveCount(1)
  await page.unroute('**/examples/corpus/titan-ch3cn.fits')
  await titan.getByRole('button', { name: 'Try again' }).click()
  await expect(image(page)).toBeVisible({ timeout: 15_000 })
})

test('covers no words of a card while its example opens or did not load', async ({ page }) => {
  await page.route('**/examples/corpus/*', (route) => route.abort())
  for (const width of [1920, 1366, 1280, 1100, 760, 480, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    for (const name of first) {
      await start(page).getByRole('button', { name }).click()
      const state = card(page, name).getByRole('alert')
      await expect(state).toBeVisible()
      const words = await card(page, name).locator('.example-tile__task').boundingBox()
      const top = (await state.boundingBox())?.y ?? 0
      expect((words?.y ?? 0) + (words?.height ?? 0), `${name}, ${width}`).toBeLessThanOrEqual(top)
    }
  }
})

test('opens only the last example that a person chose', async ({ page }) => {
  const release = await hold(page, '**/examples/corpus/titan-ch3cn.fits')
  await start(page).getByRole('button', { name: 'Titan, seen by ALMA' }).click()
  await expect(card(page, 'Titan, seen by ALMA')).toHaveAttribute('aria-busy', 'true')
  await start(page).getByRole('button', { name: 'Step height grid' }).click()
  await expect(card(page, 'Titan, seen by ALMA')).toHaveAttribute('aria-busy', 'false')
  release()
  await expect(page.locator('.dataset-breadcrumb')).toContainText('image_7.mi', { timeout: 15_000 })
  await page.waitForTimeout(500)
  await expect(page.locator('.dataset-breadcrumb')).toContainText('image_7.mi')
})

test('loads only five small pictures before a click and keeps their room', async ({ page }) => {
  const requested: string[] = []
  page.on('request', (request) => requested.push(new URL(request.url()).pathname))
  await page.reload()
  await expect(start(page).locator('img')).toHaveCount(5)
  await page.waitForLoadState('networkidle')
  expect(requested.filter((path) => path.startsWith('/examples/')).sort()).toEqual([
    '/examples/thumbnails/gold-hrtem-crop.jpg',
    '/examples/thumbnails/image_7.jpg',
    '/examples/thumbnails/plos-0232992.jpg',
    '/examples/thumbnails/titan-ch3cn.jpg',
    '/examples/thumbnails/tubulin.jpg',
  ])
  await page.route('**/examples/thumbnails/*', (route) => route.abort())
  const withPictures = await start(page).getByRole('listitem').evaluateAll(places)
  await page.reload()
  expect(await start(page).getByRole('listitem').evaluateAll(places)).toEqual(withPictures)
})

test('@a11y goes through the first screen by keyboard in the order of reading', async ({
  page,
}) => {
  await start(page).getByRole('button', { name: 'Open files' }).focus()
  const seen: string[] = []
  for (let step = 0; step < 12; step += 1) {
    const focused = page.locator(':focus')
    seen.push((await focused.textContent()) ?? '')
    const outline = await focused.evaluate((element) => {
      const { outlineStyle, outlineWidth } = getComputedStyle(element)
      return outlineStyle === 'none' ? 0 : Number.parseFloat(outlineWidth)
    })
    expect(outline, seen.at(-1)).toBeGreaterThanOrEqual(2)
    await page.keyboard.press('Tab')
  }
  expect(seen.map((text) => text.trim().slice(0, 12))).toEqual(
    [
      'Open files',
      'Open a citation',
      ...first,
      'Show all examples',
      'Saved project',
      'Web address',
      'OME-Zarr folder or ZIP',
      'Which files can I open?',
    ].map((text) => text.slice(0, 12)),
  )
  await start(page).getByRole('button', { name: 'Step height grid' }).press('Enter')
  await expect(image(page)).toBeFocused({ timeout: 15_000 })
  await expect(
    page.getByRole('toolbar', { name: 'Image tools' }).getByRole('button', { name: 'Rectangle' }),
  ).toHaveAttribute('aria-pressed', 'true')
  await chooseImageTool(page, 'Move')
})

for (const theme of ['dark', 'light'] as const)
  test(`@a11y has no problem that axe finds on the first screen, ${theme}`, async ({ page }) => {
    if (theme === 'light') await page.getByRole('button', { name: 'Light theme' }).click()
    await page.route('**/examples/corpus/titan-ch3cn.fits', (route) => route.abort())
    await start(page).getByRole('button', { name: 'Titan, seen by ALMA' }).click()
    await expect(card(page, 'Titan, seen by ALMA').getByRole('alert')).toBeVisible()
    await hold(page, '**/examples/corpus/image_7.mi')
    await page.mouse.move(0, 0)
    const failed = await new AxeBuilder({ page }).include('.start').analyze()
    expect(failed.violations).toEqual([])
    await start(page).getByRole('button', { name: 'Step height grid' }).click()
    const opening = await new AxeBuilder({ page }).include('.start').analyze()
    expect(opening.violations).toEqual([])
    await page.keyboard.press('Control+K')
    await page.keyboard.press('Escape')
    await panelButton(page, 'Examples').click()
    const library = page.getByRole('dialog', { name: 'Example library' })
    await library.getByRole('button', { name: 'About' }).first().click()
    await expect(library.getByText('What you learn').first()).toBeVisible()
    const results = await new AxeBuilder({ page }).include('.example-gallery').analyze()
    expect(results.violations).toEqual([])
  })

for (const width of [1920, 1366, 1100, 760, 683, 390, 320])
  test(`@a11y fits the first screen and the library into ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 683 ? 384 : 844 })
    const overflow = (selector: string) =>
      page.locator(selector).evaluate((element) => element.scrollWidth - element.clientWidth)
    expect(await overflow('html')).toBe(0)
    expect(await overflow('.viewport-stage')).toBe(0)
    for (const button of await start(page).getByRole('button').all()) {
      const box = await button.boundingBox()
      expect(box?.height, (await button.textContent()) ?? '').toBeGreaterThanOrEqual(30)
      expect(box?.width).toBeGreaterThanOrEqual(30)
    }
    await panelButton(page, 'Examples').click()
    expect(await overflow('.example-gallery')).toBe(0)
    expect(await overflow('.example-gallery__results')).toBe(0)
  })

function places(elements: readonly Element[]): readonly (readonly number[])[] {
  return elements.map((element) => {
    const { height, width, x, y } = element.getBoundingClientRect()
    return [x, y, width, height]
  })
}
