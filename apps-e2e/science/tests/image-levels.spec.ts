import { expect, type Page, test } from '@playwright/test'
import {
  twoLevelOmeZarrStore,
  zipStore,
} from '../../../packages/imaging/tests/ome-zarr-fixtures.js'
import { draw, onScreen, openMeasureTab, type Tool } from './support/regions.js'
import {
  chooseImageTool,
  openWorkbench,
  pointerReadout,
  waitForWorkbenchSettled,
} from './support/workbench.js'

test.beforeEach(({ page }) => openWorkbench(page))

const details = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

async function openStore(page: Page, translation: boolean): Promise<void> {
  await page.getByLabel('Choose OME-Zarr ZIP').setInputFiles({
    name: 'two-levels.zarr.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipStore(twoLevelOmeZarrStore({ translation }))),
  })
  await expect(page.getByRole('img', { name: /Scientific image viewport/u })).toBeVisible()
  await waitForWorkbenchSettled(page)
}

/** Draws a new region, and waits until it is saved. It is in front in Measure then. */
async function drawNew(
  page: Page,
  tool: Exclude<Tool, 'Move'>,
  number: number,
  from: readonly [x: number, y: number],
  to = from,
): Promise<void> {
  await draw(page, tool, from, to)
  await expect(details(page, `${tool} ${number}`)).toBeVisible()
}

async function showLevel(page: Page, level: 0 | 1): Promise<void> {
  await page.getByRole('tab', { name: 'Display', exact: true }).click()
  await page.getByLabel('Resolution level').selectOption(String(level))
  await waitForWorkbenchSettled(page)
}

async function positionAt(page: Page, x: number, y: number): Promise<string> {
  const [point] = await onScreen(page, [x, y])
  if (point === undefined) throw new Error('The image has no place')
  await page.mouse.move(point.x, point.y)
  await expect(pointerReadout(page)).toContainText('Value')
  return (await pointerReadout(page).textContent()) ?? ''
}

for (const translation of [true, false])
  test(`measures one object the same at two levels, ${translation ? 'with' : 'without'} a translation in the file`, async ({
    page,
  }) => {
    await openStore(page, translation)
    const status = page.getByRole('status', { name: 'Workbench status' })
    await expect(status).toContainText('500 nm per pixel, from the file')
    // The object is 4 x 2 µm. It starts 2 µm from the left and the top edge.
    await drawNew(page, 'Rectangle', 1, [4, 4], [12, 8])
    await drawNew(page, 'Line', 1, [4, 6], [12, 6])
    await drawNew(page, 'Ellipse', 1, [4, 4], [12, 8])
    await drawNew(page, 'Point', 1, [8.5, 6.5])

    await showLevel(page, 1)
    await expect(status).toContainText('1 µm per pixel, from the file')
    await drawNew(page, 'Rectangle', 2, [2, 2], [6, 4])
    await drawNew(page, 'Line', 2, [2, 3], [6, 3])
    await drawNew(page, 'Ellipse', 2, [2, 2], [6, 4])

    const list = page.getByRole('list', { name: 'Regions of interest' })
    const facts = async (name: string): Promise<string> => {
      await openMeasureTab(page)
      await list.getByRole('button', { name: new RegExp(`^${name}`, 'u') }).click()
      const region = details(page, name)
      await expect(region).not.toContainText('Measuring')
      return ((await region.textContent()) ?? '').replace(/^.*?(?=Mean|Length)/u, '')
    }
    for (const level of [1, 0] as const) {
      await showLevel(page, level)
      const rectangle = await facts('Rectangle 1')
      expect(rectangle).toContain('Mean 200')
      expect(rectangle).toContain('Samples32, none missing')
      expect(rectangle).toContain('Size4 × 2 µm')
      expect(rectangle).toContain('Area8 µm²')
      expect(rectangle).toContain('Top left corner2.00, 2.00 µm')
      expect(await facts('Rectangle 2')).toBe(rectangle)
      const line = await facts('Line 1')
      expect(line).toContain('4 µm')
      expect(await facts('Line 2')).toBe(line)
      const ellipse = await facts('Ellipse 1')
      expect(ellipse).toContain('Area6.283 µm²')
      expect(await facts('Ellipse 2')).toBe(ellipse)
      await facts('Point 1')
      await expect(details(page, 'Point 1')).toContainText('Value 200')
    }

    // One place of the object has one position, and the regions lie on it at both levels. It counts
    // from the image corner, as the corner of a region does.
    await chooseImageTool(page, 'Move')
    const full = await positionAt(page, 8, 6)
    expect(full).toMatch(/x 4\.00 µm.*y 3\.00 µm/u)
    expect(full).not.toContain('smaller version')
    await showLevel(page, 1)
    expect(await positionAt(page, 4, 3)).toMatch(
      /x 4\.00 µm.*y 3\.00 µm.*Value .*from a smaller version of the image$/u,
    )
    await openMeasureTab(page)
    await list.getByRole('button', { name: /^Point 1/u }).click()
    const [corner] = await onScreen(page, [6, 4])
    if (corner === undefined) throw new Error('The image has no place')
    await page.mouse.click(corner.x, corner.y)
    await expect(details(page, 'Rectangle 2').or(details(page, 'Rectangle 1'))).toBeVisible()
  })

test('keeps the edges of a region that are not moved, also at a smaller level', async ({
  page,
}) => {
  await openStore(page, true)
  await drawNew(page, 'Rectangle', 1, [3, 3], [11, 9])
  await showLevel(page, 1)
  await openMeasureTab(page)
  await expect(details(page, 'Rectangle 1')).toContainText('Top left corner1.50, 1.50 µm')
  // The lower right corner is at 5.5, 4.5 of this level. It moves to 7, 6.
  await draw(page, 'Move', [5.5, 4.5], [7, 6])
  await expect(details(page, 'Rectangle 1')).toContainText('Size5.500 × 4.500 µm')
  await expect(details(page, 'Rectangle 1')).toContainText('Top left corner1.50, 1.50 µm')
})

test('a pixel size of a person holds for every level', async ({ page }) => {
  await openStore(page, true)
  await drawNew(page, 'Rectangle', 1, [4, 4], [12, 8])
  await showLevel(page, 1)
  await openMeasureTab(page)
  const scale = page.getByRole('region', { name: 'Pixel size', exact: true })
  await expect(scale).toContainText('500 nm per pixel, from the file.')
  await expect(scale).toContainText('The image shows level 1.')
  await scale.getByRole('button', { name: 'Change', exact: true }).click()
  await scale.getByLabel('Across').fill('2')
  await scale.getByLabel('Down').fill('2')
  await scale.getByLabel('Unit').fill('nm')
  await scale.getByRole('button', { name: 'Set pixel size', exact: true }).click()
  await expect(details(page, 'Rectangle 1')).toContainText('Size16 × 8 nm')
  const status = page.getByRole('status', { name: 'Workbench status' })
  await expect(status).toContainText('4 nm per pixel, set by you')
  await showLevel(page, 0)
  await expect(status).toContainText('2 nm per pixel, set by you')
})

test('cites the same place and number at two levels', async ({ page }) => {
  await openStore(page, true)
  const cite = async (): Promise<string> => {
    const region = details(page, 'Rectangle 1')
    await region.getByRole('button', { name: 'Cite' }).click()
    await expect(region.getByText('Citation checked against the file')).toBeVisible({
      timeout: 20_000,
    })
    const saving = page.waitForEvent('download')
    await region.getByRole('button', { name: 'Save citation' }).click()
    const stream = await (await saving).createReadStream()
    const parts: Buffer[] = []
    for await (const part of stream) parts.push(Buffer.from(part as Uint8Array))
    return Buffer.concat(parts).toString('utf8')
  }
  await drawNew(page, 'Rectangle', 1, [4, 4], [12, 8])
  const full = await cite()
  expect(JSON.parse(full)).toMatchObject({ value: { kind: 'mean', value: 200 } })
  await page.reload()
  await waitForWorkbenchSettled(page)
  await openStore(page, true)
  await showLevel(page, 1)
  await drawNew(page, 'Rectangle', 1, [2, 2], [6, 4])
  expect(await cite()).toBe(full)
})
