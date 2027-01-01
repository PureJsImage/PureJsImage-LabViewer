import { expect, test } from '@playwright/test'
import {
  chooseFromMenu,
  openLegacyAnalysisControls,
  openSample,
  openWorkbench,
  panelButton,
  waitForWorkbenchSettled,
} from './support/workbench.js'

interface UxMetrics {
  readonly events: readonly {
    readonly durationMilliseconds: number
    readonly kind: 'interaction' | 'task'
    readonly name: string
  }[]
  readonly layoutShiftScore: number
}

function readUxMetrics(): UxMetrics {
  const value = Reflect.get(window, '__PJI_UX_METRICS__')
  if (typeof value !== 'object' || value === null) throw new Error('UX metrics were not enabled.')
  return value as UxMetrics
}

function hexToRgb(hex: string): string {
  const normalized = hex.trim().replace('#', '')
  if (!/^[0-9a-f]{6}$/iu.test(normalized)) {
    throw new Error(`Expected a 6-digit hex color, received ${hex}`)
  }
  const red = Number.parseInt(normalized.slice(0, 2), 16)
  const green = Number.parseInt(normalized.slice(2, 4), 16)
  const blue = Number.parseInt(normalized.slice(4, 6), 16)
  return `rgb(${red}, ${green}, ${blue})`
}

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

test('@a11y keeps primary pointer targets at instrument-control size', async ({ page }) => {
  await openSample(page)
  const targets = page.locator(
    '.app-bar button:visible, .mode-rail button:visible, .viewport-toolbar button:visible',
  )
  const sizes = await targets.evaluateAll((elements) =>
    elements.map((element) => {
      const bounds = element.getBoundingClientRect()
      return {
        height: bounds.height,
        label: element.getAttribute('aria-label'),
        width: bounds.width,
      }
    }),
  )
  expect(sizes.length).toBeGreaterThan(8)
  for (const size of sizes) {
    expect.soft(size.height, `${size.label ?? 'labeled control'} height`).toBeGreaterThanOrEqual(30)
    expect.soft(size.width, `${size.label ?? 'labeled control'} width`).toBeGreaterThanOrEqual(30)
  }

  await page.getByRole('button', { name: 'Light theme' }).focus()
  const tooltip = page.getByRole('tooltip', { name: 'Light theme' })
  await expect(tooltip).toBeVisible()
  const bounds = await tooltip.boundingBox()
  const viewportWidth = await page.evaluate(() => window.innerWidth)
  expect(bounds).not.toBeNull()
  if (bounds !== null) {
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewportWidth)
  }
})

test('opens the contrast from the line above the image', async ({ page }) => {
  await openSample(page)
  const contrast = page.getByRole('button', { name: 'Contrast', exact: true })
  await expect(contrast).toHaveAttribute('aria-pressed', 'false')
  await contrast.click()
  await expect(contrast).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('tab', { name: 'Display' })).toHaveAttribute('aria-selected', 'true')

  // People type one digit after the other, and the first ones alone can make no sense.
  const errors: string[] = []
  page.on('pageerror', ({ message }) => errors.push(message))
  await page.getByLabel('Display range').selectOption('manual')
  const minimum = page.getByLabel('Minimum', { exact: true })
  const maximum = page.getByLabel('Maximum', { exact: true })
  const image = page.getByRole('img', { name: /Scientific image viewport/u })
  const pictures = [await image.screenshot()]
  for (const [low, high] of [
    ['-5', '20.50'],
    ['5000', '60000'],
  ] as const) {
    await minimum.press('ControlOrMeta+a')
    await minimum.pressSequentially(low)
    await maximum.press('ControlOrMeta+a')
    await maximum.pressSequentially(high)
    await expect(minimum).toHaveValue(low)
    await expect(maximum).toHaveValue(high)
    await waitForWorkbenchSettled(page)
    pictures.push(await image.screenshot())
  }
  expect(new Set(pictures.map((picture) => picture.toString('base64'))).size).toBe(3)
  await maximum.press('Backspace')
  await maximum.press('Backspace')
  await maximum.press('Backspace')
  await expect(page.getByText('The maximum must be larger than the minimum.')).toBeVisible()
  // The picture keeps the last range that made sense.
  await waitForWorkbenchSettled(page)
  expect((await image.screenshot()).equals(pictures[2] ?? Buffer.alloc(0))).toBe(true)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(maximum).not.toHaveValue('60')
  expect(errors).toEqual([])
})

test('@a11y themes modal surfaces, contains keyboard focus, and restores the trigger', async ({
  page,
}) => {
  const projectsTrigger = page.getByRole('button', { name: 'Project', exact: true })
  await chooseFromMenu(page, 'Project', 'Open project')
  const projects = page.getByRole('dialog', { name: 'Saved projects' })
  const importProject = projects.getByRole('button', { name: 'Import a project file' })
  await expect(projects).toHaveAttribute('aria-modal', 'true')
  await expect(importProject).toBeFocused()
  await expect
    .poll(async () => {
      const theme = await projects.evaluate((element) => {
        const style = getComputedStyle(element)
        return {
          actualBackground: style.backgroundColor,
          actualText: style.color,
          expectedBackground: style.getPropertyValue('--wb-surface').trim(),
          expectedText: style.getPropertyValue('--wb-text').trim(),
        }
      })
      return (
        theme.actualBackground === hexToRgb(theme.expectedBackground) &&
        theme.actualText === hexToRgb(theme.expectedText)
      )
    })
    .toBe(true)
  await importProject.press('Tab')
  await expect(projects.getByRole('button', { name: 'Close' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(projects).toBeHidden()
  await expect(projectsTrigger).toBeFocused()

  const urlTrigger = page.getByRole('button', { name: 'Open', exact: true })
  await chooseFromMenu(page, 'Open', 'Web address')
  const remote = page.getByRole('dialog', { name: 'Open a web address' })
  const sourceUrl = remote.getByRole('textbox', { name: 'Address' })
  await expect(remote).toHaveAttribute('aria-modal', 'true')
  await expect(sourceUrl).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(remote).toBeHidden()
  await expect(urlTrigger).toBeFocused()
})

test('@a11y keeps example actions visible and the search on the active theme', async ({ page }) => {
  await panelButton(page, 'Examples').click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  const firstCard = gallery.locator('.example-card').first()
  const primaryAction = firstCard.getByRole('button', { name: 'Open example' })
  const [cardBounds, actionBounds] = await Promise.all([
    firstCard.boundingBox(),
    primaryAction.boundingBox(),
  ])
  expect(cardBounds).not.toBeNull()
  expect(actionBounds).not.toBeNull()
  if (cardBounds !== null && actionBounds !== null) {
    expect(actionBounds.y).toBeGreaterThanOrEqual(cardBounds.y)
    expect(actionBounds.y + actionBounds.height).toBeLessThanOrEqual(
      cardBounds.y + cardBounds.height,
    )
  }

  const search = gallery.getByRole('searchbox', { name: 'Search' })
  const searchTheme = await search.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      background: style.backgroundColor,
      color: style.color,
      expectedBackground: style.getPropertyValue('--wb-surface-raised').trim(),
      expectedColor: style.getPropertyValue('--wb-text').trim(),
    }
  })
  expect(searchTheme.background).toBe(hexToRgb(searchTheme.expectedBackground))
  expect(searchTheme.color).toBe(hexToRgb(searchTheme.expectedColor))
})

test('@a11y keeps the page and the library usable at a view of 200 percent', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 450 })
  await page.reload()
  await waitForWorkbenchSettled(page)
  await expect(
    page.getByRole('heading', { name: 'Open a scientific image, stack, spectrum or paper' }),
  ).toBeVisible()
  const overflow = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth)
  await panelButton(page, 'Examples').click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  const results = gallery.locator('.example-gallery__results')
  await expect(gallery).toBeVisible()
  await expect
    .poll(async () => (await results.boundingBox())?.height ?? 0)
    .toBeGreaterThanOrEqual(80)
  const openExample = gallery
    .locator('.example-card')
    .first()
    .getByRole('button', { name: 'Open example' })
  await openExample.scrollIntoViewIfNeeded()
  await expect(openExample).toBeVisible()
  expect(
    await gallery.evaluate((element) => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(0)
  await page.keyboard.press('Escape')
  await openSample(page)
  await expect(page.getByRole('img', { name: /Scientific image viewport/u })).toBeVisible()
})

test('@a11y honors reduced motion for interactive shell controls', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(
    true,
  )
  const timing = await page
    .locator('.mode-rail__button')
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element)
      const seconds = (value: string): number =>
        Math.max(...value.split(',').map((part) => Number.parseFloat(part) || 0))
      return {
        animationSeconds: seconds(style.animationDuration),
        transitionSeconds: seconds(style.transitionDuration),
      }
    })
  expect(timing.animationSeconds).toBeLessThanOrEqual(0.000_001)
  expect(timing.transitionSeconds).toBeLessThanOrEqual(0.000_001)
})

test('@a11y gives every text its new color at once with reduced motion', async ({ page }) => {
  await openSample(page)
  const colors = await page.getByTestId('zoom').evaluate(async (deep) => {
    const light = document.querySelector<HTMLElement>('button[aria-label="Light theme"]')
    const root = deep.closest('.workbench-theme')
    if (light === null || root === null) throw new Error('The page has a theme.')
    light.click()
    // React changes the theme, and the next frame is the first one with it.
    for (let frame = 0; frame < 2; frame += 1)
      await new Promise((resolve) => requestAnimationFrame(resolve))
    return [getComputedStyle(root).color, getComputedStyle(deep).color]
  })
  expect(colors[1]).toBe(colors[0])
  expect(colors[0]).toBe('rgb(21, 28, 52)')
})

test('@performance records local task, interaction, and layout-stability evidence', async ({
  browserName,
  page,
}) => {
  test.setTimeout(60_000)
  await openSample(page)
  await page.getByRole('tab', { name: 'Measure' }).click()
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click()
  const canvas = page.getByRole('img', { name: /Scientific image viewport/u })
  const box = await canvas.boundingBox()
  if (box === null) throw new Error('Scientific viewport was unavailable.')
  await page.mouse.move(box.x + box.width * 0.42, box.y + box.height * 0.42)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.56, box.y + box.height * 0.56)
  await page.mouse.up()
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5)
  await page.mouse.wheel(0, -220)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(box.x + box.width * 0.56, box.y + box.height * 0.52, { steps: 3 })
  await page.mouse.up({ button: 'middle' })
  await canvas.focus()
  await page.keyboard.press('ArrowRight')
  await page.getByRole('tab', { name: 'Analysis' }).click()
  await openLegacyAnalysisControls(page)
  await page.getByRole('button', { name: 'Preview threshold' }).click()
  await expect(page.getByText(/Preview ready in/u)).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(50)

  const metrics = await page.evaluate(readUxMetrics)
  const names = new Set(metrics.events.map(({ name }) => name))
  for (const name of [
    'source.open',
    'inspector.tab',
    'roi.create',
    'viewport.zoom',
    'viewport.pan',
    'threshold.preview',
  ]) {
    expect(names, `${name} evidence`).toContain(name)
  }
  if (browserName === 'chromium') {
    for (const event of metrics.events.filter(({ kind }) => kind === 'interaction')) {
      expect.soft(event.durationMilliseconds, `${event.name} next paint`).toBeLessThan(250)
    }
    expect(metrics.layoutShiftScore).toBeLessThanOrEqual(0.1)
  }
})

test('supports narrow and wide desktop layouts without page overflow', async ({ page }) => {
  for (const viewport of [
    { width: 960, height: 720 },
    { width: 1_280, height: 720 },
    { width: 1_440, height: 900 },
    { width: 1_920, height: 1_080 },
  ]) {
    await page.setViewportSize(viewport)
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      )
      .toBeLessThanOrEqual(0)
    await expect(page.getByRole('main')).toBeVisible()
  }
})
