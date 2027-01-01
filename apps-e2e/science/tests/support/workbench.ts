import { expect, type Locator, type Page } from '@playwright/test'

export interface WorkbenchMetrics {
  readonly reactRenders: number
  readonly viewportFrames: number
  readonly tilesTransferred: number
  readonly tileBytesTransferred: number
  readonly tilePixelsTransferred: number
  readonly largestTilePixels: number
  readonly sourceBytes: number
  readonly datasetPixels: number
  readonly firstTileMilliseconds: number | null
  readonly projectId: string
  readonly invocationIds: readonly string[]
}

export async function installDeterministicBrowserState(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const storageResetKey = '__pji_playwright_storage_reset__'
    if (window.sessionStorage.getItem(storageResetKey) === null) {
      window.localStorage.clear()
      window.sessionStorage.setItem(storageResetKey, 'true')
    }
    let uuid = 0
    Object.defineProperty(window.crypto, 'randomUUID', {
      configurable: true,
      value: () => {
        uuid += 1
        return `00000000-0000-4000-8000-${uuid.toString().padStart(12, '0')}`
      },
    })
    Object.defineProperties(Date.prototype, {
      toLocaleString: { configurable: true, value: () => 'Jan 15, 2026, 12:00:00 PM' },
      toLocaleTimeString: { configurable: true, value: () => '12:00:00 PM' },
    })
  })
}

/**
 * Waits until nothing is loading, drawing or calculating. It looks at every frame. An assertion
 * looks again after up to a second, and nearly every test waits here several times. On a busy
 * computer the 48 tiles of the sample image can take more than 5 s in WebKit. How fast the Lab is, is
 * measured in performance.spec.ts and not here.
 */
export async function waitForWorkbenchSettled(page: Page): Promise<void> {
  for (const [name, timeout] of [
    ['data-workbench-ready', 30_000],
    ['data-render-settled', 15_000],
    ['data-analysis-settled', 30_000],
  ] as const)
    await page.waitForFunction(
      (attribute) =>
        document.querySelector('[data-workbench-ready]')?.getAttribute(attribute) === 'true',
      name,
      { timeout },
    )
  await page.evaluate(() => document.fonts.ready)
}

/** An empty Lab is settled too. After a file was chosen, this waits for its image first. */
export async function waitForImage(page: Page): Promise<void> {
  await expect(page.getByRole('img', { name: /Scientific image viewport/u })).toBeVisible({
    timeout: 30_000,
  })
  await waitForWorkbenchSettled(page)
}

/**
 * Catches every file dialog from now on. A test that only starts to wait when it presses a key can
 * come too late on a busy computer, and then the dialog is lost.
 */
export function catchFileDialogs(page: Page): void {
  page.on('filechooser', () => undefined)
}

export async function openWorkbench(page: Page): Promise<void> {
  catchFileDialogs(page)
  await installDeterministicBrowserState(page)
  await page.goto('/')
  await waitForWorkbenchSettled(page)
}

/** The generated SEM image with a known scale. The command palette has it at any time. */
export async function openSample(page: Page): Promise<void> {
  await page.keyboard.press('Control+K')
  await page.getByRole('option', { name: /Open sample SEM image/u }).click()
  await expect(page.getByRole('img', { name: /Scientific image viewport/u })).toBeVisible({
    timeout: 15_000,
  })
  await waitForWorkbenchSettled(page)
}

/** A button of the strip at the left edge. */
export function panelButton(
  page: Page,
  name: 'Files' | 'Results' | 'Examples' | 'Scripts' | 'Agent',
): Locator {
  return page.getByRole('navigation', { name: 'Panels' }).getByRole('button', { name, exact: true })
}

export async function chooseFromMenu(
  page: Page,
  menu: 'Open' | 'Project',
  item: string,
): Promise<void> {
  await page.getByRole('banner').getByRole('button', { name: menu, exact: true }).click()
  await page.getByRole('menuitem', { name: item, exact: true }).click()
}

/** Choose a tool above the image. Ellipse, Polygon and Polyline are in the menu "More". */
export async function chooseImageTool(page: Page, tool: string): Promise<void> {
  const tools = page.getByRole('toolbar', { name: 'Image tools' })
  const button = tools.getByRole('button', { name: tool, exact: true })
  if ((await button.count()) > 0) {
    await button.press('Enter')
  } else {
    await tools.getByRole('button', { name: 'More', exact: true }).press('Enter')
    await page.getByRole('menuitemradio', { name: tool, exact: true }).press('Enter')
  }
  await expect(
    button.and(page.locator('[aria-pressed="true"], [data-pressed="true"]')),
  ).toBeVisible()
}

export async function saveProject(page: Page): Promise<void> {
  await chooseFromMenu(page, 'Project', 'Save')
  await expect(page.getByText('Saved on this device', { exact: true })).toBeVisible()
}

export async function renameProject(page: Page, title: string): Promise<void> {
  await page.getByRole('banner').getByRole('button', { name: 'Project', exact: true }).click()
  await page.getByLabel('Project name').fill(title)
  await page.getByLabel('Project name').blur()
  await page.keyboard.press('Escape')
}

/** What the status bar says about the pixel under the pointer, for example "Value". */
export function pointerReadout(page: Page): Locator {
  return page.getByTestId('pointer-readout')
}

/** Opens one question of the Analysis tab, by its title, and returns its section. */
export async function openAnalysisTask(page: Page, title: string): Promise<Locator> {
  await page.getByRole('tab', { name: 'Analysis', exact: true }).click()
  const task = page.getByRole('region', { name: title, exact: true })
  const heading = task.getByRole('heading', { level: 3 }).getByRole('button')
  if ((await heading.getAttribute('aria-expanded')) !== 'true') await heading.click()
  await expect(heading).toHaveAttribute('aria-expanded', 'true')
  return task
}

/** The threshold of connected regions. */
export async function openLegacyAnalysisControls(page: Page): Promise<void> {
  await openAnalysisTask(page, 'Find areas past a threshold')
}

export async function centerViewportReadout(page: Page): Promise<string> {
  const canvas = page.getByRole('img', { name: /Scientific image viewport/u })
  const box = await canvas.boundingBox()
  expect(box).not.toBeNull()
  if (box === null) return ''
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const value = pointerReadout(page)
  await expect
    .poll(
      async () => {
        await page.mouse.move(center.x + 1, center.y)
        await page.mouse.move(center.x, center.y)
        return (await value.textContent()) ?? ''
      },
      { timeout: 15_000 },
    )
    .toMatch(/Pixel.+Value[^\d−-]*[−-]?\d/u)
  return (await value.textContent()) ?? ''
}

export async function readWorkbenchMetrics(page: Page): Promise<WorkbenchMetrics> {
  return page.evaluate<WorkbenchMetrics>(() => Reflect.get(window, '__PJI_WORKBENCH_METRICS__'))
}
