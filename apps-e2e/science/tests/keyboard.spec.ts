import { expect, type Page, test } from '@playwright/test'
import {
  chooseFromMenu,
  openSample,
  openWorkbench,
  panelButton,
  waitForWorkbenchSettled,
} from './support/workbench.js'

const image = (page: Page) => page.getByRole('img', { name: /Scientific image viewport/u })
const tool = (page: Page, name: string) =>
  page.getByRole('toolbar', { name: 'Image tools' }).getByRole('button', { name, exact: true })

/** What has the focus now, in a few words. */
async function focused(page: Page): Promise<string> {
  return page.evaluate(() => {
    const element = document.activeElement
    if (element === null || element === document.body) return 'nothing'
    return (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 40)
  })
}

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

test('the Tab key needs few steps, and a row of tools is one of them', async ({
  browserName,
  page,
}) => {
  test.skip(browserName === 'webkit', 'Safari leaves buttons out of the Tab order.')
  await openSample(page)
  // The browser goes on from the last click. A person who starts anew begins at the first stop.
  await page
    .locator('button, a[href], input, select, [tabindex]')
    .and(page.locator(':not([tabindex="-1"])'))
    .first()
    .focus()
  const stops = [await focused(page)]
  for (let step = 0; step < 40; step += 1) {
    await page.keyboard.press('Tab')
    const name = await focused(page)
    if (name === 'nothing' || stops.includes(name)) break
    stops.push(name)
  }
  expect(stops[0]).toBe('Skip to the image')
  expect(stops.length, stops.join(', ')).toBeLessThanOrEqual(18)
  for (const name of ['Point', 'Line', 'Rectangle', 'Undo', 'Scripts'])
    expect(stops).not.toContain(name)

  await tool(page, 'Move').focus()
  await page.keyboard.press('ArrowRight')
  await expect(tool(page, 'Point')).toBeFocused()
  await page.keyboard.press('End')
  await expect(tool(page, 'More')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(tool(page, 'Move')).toBeFocused()
  await panelButton(page, 'Files').focus()
  await page.keyboard.press('ArrowDown')
  await expect(panelButton(page, 'Results')).toBeFocused()
})

test('the first link leads to the image', async ({ page }) => {
  await openSample(page)
  const skip = page.getByRole('button', { name: 'Skip to the image' })
  await skip.focus()
  await expect(skip).toBeInViewport()
  await page.keyboard.press('Enter')
  await expect(image(page)).toBeFocused()
})

test('F6 goes from area to area and back', async ({ page }) => {
  await openSample(page)
  await image(page).focus()
  await page.keyboard.press('F6')
  await expect(page.getByRole('tab', { selected: true })).toBeFocused()
  await page.keyboard.press('F6')
  await expect(
    page.getByRole('banner').getByRole('button', { name: 'Open', exact: true }),
  ).toBeFocused()
  await page.keyboard.press('Shift+F6')
  await page.keyboard.press('Shift+F6')
  await expect(image(page)).toBeFocused()
  await page.keyboard.press('Shift+F6')
  await expect(tool(page, 'Move')).toBeFocused()
})

test('draws, moves and removes a region without a mouse', async ({ page }) => {
  await openSample(page)
  await page.keyboard.press('r')
  await expect(tool(page, 'Rectangle')).toHaveAttribute('aria-pressed', 'true')
  await expect(image(page)).toBeFocused()
  await page.keyboard.press('Enter')
  const undo = page.getByRole('button', { name: 'Undo', exact: true })
  await expect(undo).toBeEnabled()
  await expect(page.getByRole('region', { name: 'Rectangle 1', exact: true })).toBeVisible()

  await image(page).focus()
  const project = async (): Promise<unknown> => {
    const download = page.waitForEvent('download')
    await chooseFromMenu(page, 'Project', 'Export')
    const stream = await (await download).createReadStream()
    const parts: Buffer[] = []
    for await (const part of stream) parts.push(Buffer.from(part))
    const saved = JSON.parse(Buffer.concat(parts).toString('utf8'))
    return saved.workspace?.analysis?.roiSet?.rois ?? saved.analysis?.roiSet?.rois
  }
  const geometry = async (): Promise<{ x: number; y: number }> => {
    const rois = (await project()) as readonly { geometry: { x: number; y: number } }[]
    const first = rois[0]
    if (first === undefined) throw new Error('The project has a region.')
    return first.geometry
  }
  const before = await geometry()
  await image(page).focus()
  await page.keyboard.down('Shift')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.up('Shift')
  await expect.poll(async () => (await geometry()).x).toBe(before.x + 2)
  expect((await geometry()).y).toBe(before.y - 1)

  await image(page).focus()
  await page.keyboard.press('Delete')
  await expect.poll(async () => ((await project()) as readonly unknown[]).length).toBe(0)
})

test('a letter does nothing in a text field and in a panel', async ({ page }) => {
  await openSample(page)
  await page.getByRole('banner').getByRole('button', { name: 'Project', exact: true }).click()
  await page.getByLabel('Project name').fill('')
  await page.keyboard.type('rpv?')
  await expect(page.getByLabel('Project name')).toHaveValue('rpv?')
  await expect(page.getByRole('dialog', { name: 'Keys' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'Info' }).focus()
  await page.keyboard.press('r')
  await expect(tool(page, 'Move')).toHaveAttribute('aria-pressed', 'true')
})

test('the zoom keys work on the image, and Ctrl+O opens files', async ({ page }) => {
  await openSample(page)
  const zoom = page.getByTestId('zoom')
  await page.keyboard.press('1')
  await expect(zoom).toHaveText(/^100\s%$/u)
  await page.keyboard.press('+')
  await expect(zoom).toHaveText(/^125\s%$/u)
  await page.keyboard.press('-')
  await expect(zoom).toHaveText(/^100\s%$/u)
  const chooser = page.waitForEvent('filechooser')
  await page.keyboard.press('Control+o')
  expect((await chooser).isMultiple()).toBe(true)
})

test('Ctrl+O opens files while the plane slider has the focus', async ({ page }) => {
  await panelButton(page, 'Examples').click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  await gallery.getByRole('searchbox', { name: 'Search' }).fill('Titan')
  await gallery.getByRole('button', { name: 'Open example', exact: true }).first().click()
  await expect(gallery).toBeHidden({ timeout: 30_000 })
  await waitForWorkbenchSettled(page)
  const slice = page.getByRole('region', { name: 'Dataset navigation' }).getByRole('slider')
  await slice.focus()
  await expect(slice).toBeFocused()
  // Without an answer of the Lab, the browser shows its own dialog and replaces the Lab.
  const chooser = page.waitForEvent('filechooser', { timeout: 5_000 })
  await page.keyboard.press('Control+o')
  expect((await chooser).isMultiple()).toBe(true)
})

test('the keys for planes go to the next plane and stop at the ends', async ({ page }) => {
  const stack = 'Drifting calibrated stack'
  await panelButton(page, 'Examples').click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  await gallery.getByRole('searchbox', { name: 'Search' }).fill(stack)
  await gallery
    .locator('.example-card')
    .filter({ has: page.getByRole('heading', { name: stack }) })
    .getByRole('button', { name: /^Open (?:analyzed )?example$/u })
    .click()
  await expect(gallery).toBeHidden({ timeout: 30_000 })
  await waitForWorkbenchSettled(page)
  const slice = page.getByRole('region', { name: 'Dataset navigation' }).getByRole('slider')
  await image(page).focus()
  await expect(slice).toHaveValue('1')
  await page.keyboard.press('[')
  await page.keyboard.press(']')
  await expect(slice).toHaveValue('2')
  await page.keyboard.press('PageDown')
  await expect(slice).toHaveValue('3')
  // Only a plane that the reader has confirmed is a step to undo.
  await waitForWorkbenchSettled(page)
  await page.keyboard.press('PageUp')
  await expect(slice).toHaveValue('2')
  await waitForWorkbenchSettled(page)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(slice).toHaveValue('3')
})

test('the help shows all keys and gives the focus back', async ({ page }) => {
  await openSample(page)
  await image(page).focus()
  await page.keyboard.press('?')
  const help = page.getByRole('dialog', { name: 'Keys' })
  await expect(help).toBeVisible()
  await expect(help).toContainText('Put a region in the middle, or close a polygon')
  await page.keyboard.press('r')
  await page.keyboard.press('Escape')
  await expect(help).toHaveCount(0)
  await expect(image(page)).toBeFocused()
  await expect(tool(page, 'Move')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Keys', exact: true }).click()
  await expect(help).toBeVisible()
})
