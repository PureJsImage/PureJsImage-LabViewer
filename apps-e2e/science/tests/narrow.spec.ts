import { expect, type Page, test } from '@playwright/test'
import { openSample, openWorkbench } from './support/workbench.js'

const image = (page: Page) => page.getByRole('img', { name: /Scientific image viewport/u })
const inspector = (page: Page) => page.getByRole('region', { name: 'Inspector' })
const tools = (page: Page) => page.getByRole('toolbar', { name: 'Image tools' })

async function box(page: Page, of: 'image' | 'panel') {
  const found = await (of === 'image' ? image(page) : inspector(page)).boundingBox()
  if (found === null) throw new Error(`The ${of} is on the screen.`)
  return found
}

/** How far the page, a button of a bar or a hint is out of its place at the right. */
const tooWide = (page: Page): Promise<number> =>
  page.evaluate(() =>
    Math.max(
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ...[
        ...document.querySelectorAll('.app-bar, .viewport-toolbar, .inspector-panel__tabs'),
      ].flatMap((bar) => [
        ...[...bar.querySelectorAll('button')].map(
          (button) => (button.getClientRects()[0]?.right ?? 0) - bar.getBoundingClientRect().right,
        ),
        ...[...bar.querySelectorAll('.ui-tooltip__bubble')].map(
          (hint) => (hint.getClientRects()[0]?.right ?? 0) - window.innerWidth,
        ),
      ]),
    ),
  )

test('the right panel lies over the image below 1100 pixels and opens by button', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 700 })
  await openWorkbench(page)
  await openSample(page)
  await expect(inspector(page)).toBeHidden()
  const before = await box(page, 'image')
  expect(before.width).toBe(1024 - 44)

  const contrast = page.getByRole('button', { name: 'Contrast', exact: true })
  await contrast.click()
  await expect(inspector(page)).toBeVisible()
  await expect(contrast).toHaveAttribute('aria-pressed', 'true')
  expect(await box(page, 'image')).toEqual(before)
  const panel = await box(page, 'panel')
  expect(panel.x + panel.width).toBe(1024)
  expect(panel.width).toBeLessThanOrEqual(320)

  await page.keyboard.press('Escape')
  await expect(inspector(page)).toBeHidden()
  await expect(contrast).toBeFocused()
  // The tab is chosen, but nobody sees it.
  await expect(contrast).toHaveAttribute('aria-pressed', 'false')

  await page.setViewportSize({ width: 1280, height: 700 })
  await expect(inspector(page)).toBeVisible()
  expect((await box(page, 'image')).width).toBeLessThan(1280 - 44 - 200)
})

test('a small window keeps four tools, and the others are in More', async ({ page }) => {
  await page.setViewportSize({ width: 680, height: 600 })
  await openWorkbench(page)
  await openSample(page)
  const names = await tools(page)
    .getByRole('button')
    .evaluateAll((buttons) => buttons.map((button) => button.textContent?.trim()))
  expect(names).toEqual(['Move', 'Point', 'Rectangle', 'More'])
  await tools(page).getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitemradio', { name: 'Line', exact: true }).click()
  await expect(tools(page).getByRole('button', { name: 'Line' })).toBeVisible()
  await page.keyboard.press('v')
  await expect(tools(page).getByRole('button', { name: 'More' })).toBeVisible()
})

test('no bar is wider than the window, from 320 to 1024 pixels', async ({ page }) => {
  const widths = [320, 390, 640, 768, 1024]
  // The tools move into the menu More after the window has its new size.
  const bars = (when: string) =>
    expect.soft.poll(() => tooWide(page), { message: when }).toBeLessThanOrEqual(0)
  await page.setViewportSize({ width: 320, height: 700 })
  await openWorkbench(page)
  for (const width of widths) {
    await page.setViewportSize({ width, height: 700 })
    await bars(`${width}, first screen`)
  }
  await openSample(page)
  const opens = page.getByRole('button', { name: 'Open the panel' })
  for (const width of widths) {
    await page.setViewportSize({ width, height: 700 })
    await expect(inspector(page)).toBeHidden()
    await bars(`${width}, image`)
    const [name, open] = await Promise.all([
      page.getByText('sample-sem.gsf').boundingBox(),
      page.getByRole('banner').getByRole('button', { name: 'Open', exact: true }).boundingBox(),
    ])
    expect.soft((name?.x ?? 0) + (name?.width ?? 0), `${width}`).toBeLessThanOrEqual(open?.x ?? 0)
    await opens.click()
    await expect(inspector(page)).toBeVisible()
    await bars(`${width}, panel`)
    await page.keyboard.press('Escape')
  }
})

test.describe('on a touch screen', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Only Chromium can play a phone.')
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

  test('each button is 40 pixels high, and the bars still fit', async ({ page }) => {
    await openWorkbench(page)
    expect(await tooWide(page)).toBeLessThanOrEqual(0)
    await openSample(page)
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 })
      expect(await tooWide(page)).toBeLessThanOrEqual(0)
    }
    const low = await page
      .locator('.app-bar button, .mode-rail button, .viewport-toolbar button')
      .evaluateAll((buttons) =>
        buttons.flatMap((button) => {
          const { height, width } = button.getBoundingClientRect()
          const name = button.getAttribute('aria-label') ?? button.textContent
          return width > 0 && (height < 40 || width < 40) ? [`${name} ${width} × ${height}`] : []
        }),
      )
    expect(low).toEqual([])
  })
})
