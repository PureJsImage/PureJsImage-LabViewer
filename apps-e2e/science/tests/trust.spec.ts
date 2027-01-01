import { readFile } from 'node:fs/promises'
import { expect, type Page, test } from '@playwright/test'
import {
  chooseFromMenu,
  chooseImageTool,
  openWorkbench,
  panelButton,
  pointerReadout,
  waitForWorkbenchSettled,
} from './support/workbench.js'

// Checks that a person can trust a measurement: the picture stays whole, contrast is
// repeatable and never changes a value, and regions stay where they were drawn.

const HELA = 'HeLa cell section topography'
const PARTICLES = 'Calibrated particle field'
const ECOLI = 'E. coli colony (real SEM)'

interface PixelPoint {
  readonly x: number
  readonly y: number
}

const viewport = (page: Page) => page.getByRole('img', { name: /Scientific image viewport/u })
const regionRows = (page: Page) =>
  page.getByRole('list', { name: 'Regions of interest' }).getByRole('listitem')

async function openExample(page: Page, title: string): Promise<void> {
  await panelButton(page, 'Examples').click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  await gallery.getByRole('searchbox', { name: 'Search' }).fill(title)
  await gallery
    .locator('.example-card')
    .filter({ has: page.getByRole('heading', { name: title }) })
    .getByRole('button', { name: /^Open (?:analyzed )?example$/u })
    .click()
  await expect(gallery).toBeHidden({ timeout: 30_000 })
  await waitForWorkbenchSettled(page)
}

async function chooseTool(page: Page, tool: string): Promise<void> {
  await page.getByRole('tab', { name: 'Measure', exact: true }).click()
  await chooseImageTool(page, tool)
}

/**
 * Screen position of a place in the image. Firefox and WebKit report whole screen pixels only, so
 * all browsers get whole ones. The place is then less than half an image pixel away.
 */
async function screenPoint(page: Page, point: PixelPoint): Promise<PixelPoint> {
  const canvas = viewport(page)
  const box = await canvas.boundingBox()
  if (box === null) throw new Error('The image is not visible.')
  const [zoom, centerX, centerY] = await canvas.evaluate((element) =>
    ['cameraZoom', 'cameraCenterX', 'cameraCenterY'].map((name) =>
      Number(element instanceof HTMLElement ? element.dataset[name] : Number.NaN),
    ),
  )
  if (zoom === undefined || centerX === undefined || centerY === undefined)
    throw new Error('The camera is not available.')
  return {
    x: Math.round(box.x + box.width / 2 + (point.x - centerX) * zoom),
    y: Math.round(box.y + box.height / 2 + (point.y - centerY) * zoom),
  }
}

async function drag(page: Page, from: PixelPoint, to: PixelPoint): Promise<void> {
  const start = await screenPoint(page, from)
  const end = await screenPoint(page, to)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 5 })
  await page.mouse.up()
}

async function click(page: Page, point: PixelPoint): Promise<void> {
  const at = await screenPoint(page, point)
  await page.mouse.click(at.x, at.y)
}

/** Chromium drops a download when a page starts more than ten in one second. */
const DOWNLOAD_PAUSE = 120

async function download(page: Page, name: string): Promise<Buffer> {
  await page.waitForTimeout(DOWNLOAD_PAUSE)
  const started = page.waitForEvent('download')
  await page.getByRole('button', { name, exact: true }).click()
  return readFile(await (await started).path())
}

const exportPng = (page: Page) => download(page, 'Save this view as PNG')

/** The limits of the contrast in the exported project, with all their digits. */
async function savedRange(page: Page): Promise<readonly [unknown, unknown]> {
  await page.waitForTimeout(DOWNLOAD_PAUSE)
  const started = page.waitForEvent('download')
  await chooseFromMenu(page, 'Project', 'Export')
  const text = await readFile(await (await started).path(), 'utf8')
  const found = /"mapping":(\{[^{}]*\})/u.exec(text)?.[1]
  const mapping: Record<string, unknown> = JSON.parse(found ?? '{}')
  return [mapping['minimum'], mapping['maximum']]
}

/** The regions of the exported project, with full numbers. */
async function regions(page: Page) {
  await page.waitForTimeout(DOWNLOAD_PAUSE)
  const started = page.waitForEvent('download')
  await chooseFromMenu(page, 'Project', 'Export')
  const text = await readFile(await (await started).path(), 'utf8')
  const project = JSON.parse(text) as Readonly<{
    analysis: { roiSet: { rois: readonly { geometry: Readonly<Record<string, unknown>> }[] } }
  }>
  return project.analysis.roiSet.rois
}

async function onlyRegion(page: Page) {
  const all = await regions(page)
  expect(all).toHaveLength(1)
  const region = all[0]
  if (region === undefined) throw new Error('There is no region.')
  return region.geometry
}

/** Largest difference between two regions in image pixels. Regions of two kinds never match. */
function distance(actual: unknown, expected: unknown): number {
  if (typeof actual === 'number' && typeof expected === 'number') return Math.abs(actual - expected)
  if (typeof actual !== 'object' || typeof expected !== 'object' || !actual || !expected)
    return actual === expected ? 0 : Number.POSITIVE_INFINITY
  const values = new Map(Object.entries(actual))
  const wanted = Object.entries(expected)
  if (values.size !== wanted.length) return Number.POSITIVE_INFINITY
  return Math.max(...wanted.map(([key, value]) => distance(values.get(key), value)))
}

/** Each end of a movement is less than half an image pixel away from its target. */
async function expectRegion(page: Page, expected: Readonly<Record<string, unknown>>) {
  let region = await onlyRegion(page)
  await expect
    .poll(async () => {
      region = await onlyRegion(page)
      return distance(region, expected)
    })
    .toBeLessThan(1)
  return region
}

/** The part of the picture that the image covers, in pixels of the screen. */
async function imageArea(page: Page, size: Readonly<{ width: number; height: number }>) {
  const box = await viewport(page).boundingBox()
  if (box === null) throw new Error('The image is not visible.')
  const from = await screenPoint(page, { x: 0, y: 0 })
  const to = await screenPoint(page, { x: size.width, y: size.height })
  return {
    left: Math.max(0, from.x - box.x + 2),
    top: Math.max(0, from.y - box.y + 2),
    right: Math.min(box.width, to.x - box.x - 2),
    bottom: Math.min(box.height, to.y - box.y - 2),
    width: box.width,
  }
}

/** Count the pixels that differ between two PNG files, and the empty pixels in the second. */
async function comparePictures(
  page: Page,
  before: Buffer,
  after: Buffer,
  area: Awaited<ReturnType<typeof imageArea>>,
) {
  return page.evaluate(
    async ({ files, area }) => {
      const [first, second] = await Promise.all(
        files.map(async (file) => {
          const bytes = Uint8Array.from(atob(file), (character) => character.charCodeAt(0))
          const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
          const context = canvas.getContext('2d')
          if (context === null) throw new Error('No 2D canvas')
          context.drawImage(bitmap, 0, 0)
          return context.getImageData(0, 0, bitmap.width, bitmap.height)
        }),
      )
      if (first === undefined || second === undefined) throw new Error('Two pictures are needed')
      if (first.width !== second.width || first.height !== second.height)
        throw new Error('The pictures have different sizes')
      const a = new Uint32Array(first.data.buffer)
      const b = new Uint32Array(second.data.buffer)
      let changed = 0
      for (let index = 0; index < a.length; index += 1) if (a[index] !== b[index]) changed += 1
      const ratio = second.width / area.width
      let empty = 0
      for (let y = Math.ceil(area.top * ratio); y < area.bottom * ratio; y += 1)
        for (let x = Math.ceil(area.left * ratio); x < area.right * ratio; x += 1) {
          const at = (y * second.width + x) * 4
          // The color around the image. The values of a gray image are equal to each other.
          if (second.data[at] === 3 && second.data[at + 1] === 4 && second.data[at + 2] === 6)
            empty += 1
        }
      return { changed, empty }
    },
    { files: [before, after].map((file) => file.toString('base64')), area },
  )
}

async function displayRange(page: Page): Promise<readonly [number, number]> {
  // In a narrow window this button also opens the panel.
  await page.getByRole('button', { name: 'Contrast', exact: true }).click()
  await page.getByLabel('Display range').selectOption('manual')
  return [
    Number(await page.getByLabel('Minimum', { exact: true }).inputValue()),
    Number(await page.getByLabel('Maximum', { exact: true }).inputValue()),
  ]
}

async function setDisplayRange(page: Page, minimum: number, maximum: number): Promise<void> {
  await page.getByRole('tab', { name: 'Display', exact: true }).click()
  await page.getByLabel('Display range').selectOption('manual')
  await page.getByLabel('Minimum', { exact: true }).fill(String(minimum))
  await page.getByLabel('Maximum', { exact: true }).fill(String(maximum))
  await waitForWorkbenchSettled(page)
}

/** All heights of the bundled HeLa file, read here without the Lab. */
async function helaHeights(): Promise<Float32Array> {
  const file = await readFile(
    new URL('../../../apps/science/public/examples/real/hela-z.gsf', import.meta.url),
  )
  const headerEnd = file.indexOf(0)
  const offset = headerEnd + (4 - (headerEnd % 4))
  expect(file.length - offset).toBe(300 * 300 * 4)
  return Float32Array.from({ length: 300 * 300 }, (_, index) =>
    file.readFloatLE(offset + index * 4),
  )
}

for (const { title, size, rectangle, line } of [
  {
    title: HELA,
    size: { width: 300, height: 300 },
    rectangle: [
      { x: 90, y: 80 },
      { x: 210, y: 190 },
    ],
    line: [
      { x: 40, y: 250 },
      { x: 260, y: 220 },
    ],
  },
  {
    title: PARTICLES,
    size: { width: 2048, height: 1536 },
    rectangle: [
      { x: 500, y: 400 },
      { x: 800, y: 700 },
    ],
    line: [
      { x: 300, y: 900 },
      { x: 1100, y: 950 },
    ],
  },
] as const) {
  test(`keeps the whole image after each measurement of ${title}`, async ({ page }) => {
    test.setTimeout(60_000)
    await openWorkbench(page)
    await openExample(page, title)
    // A measurement opens the results below the image. Open them first, so that all pictures
    // have the same size.
    await panelButton(page, 'Results').click()
    await waitForWorkbenchSettled(page)
    for (const [tool, [from, to], action] of [
      ['Rectangle', rectangle, 'Histogram'],
      ['Line', line, 'Line profile'],
    ] as const) {
      await chooseTool(page, tool)
      await drag(page, from, to)
      // The number stands at the region on the image too, as soon as it is known.
      await expect(page.getByRole('region', { name: `${tool} 1`, exact: true })).toContainText(
        /(?:Mean|Length) \d/u,
      )
      await page.getByRole('tab', { name: 'Analysis', exact: true }).click()
      await expect(page.getByRole('button', { name: action, exact: true })).toBeEnabled()
      const take = async () => ({ file: await exportPng(page), area: await imageArea(page, size) })
      const takeBoth = async () => {
        await page.getByRole('button', { name: 'Actual pixels', exact: true }).click()
        await waitForWorkbenchSettled(page)
        const oneToOne = await take()
        await page.getByRole('button', { name: 'Fit', exact: true }).click()
        await waitForWorkbenchSettled(page)
        return { oneToOne, fitted: await take() }
      }
      const before = await takeBoth()
      await page.getByRole('button', { name: action, exact: true }).click()
      await expect(page.getByTestId('analysis-results')).toBeVisible()
      await waitForWorkbenchSettled(page)
      const measured = await take()
      const after = await takeBoth()
      for (const [view, first, second] of [
        ['as measured', before.fitted, measured],
        ['1:1', before.oneToOne, after.oneToOne],
        ['Fit', before.fitted, after.fitted],
      ] as const)
        expect
          .soft(
            await comparePictures(page, first.file, second.file, second.area),
            `${action}, ${view}`,
          )
          .toEqual({ changed: 0, empty: 0 })
    }
  })
}

test('opens the same file with the same contrast eight times', async ({ page }) => {
  test.setTimeout(90_000)
  const ranges: (readonly [number, number])[] = []
  for (let opening = 0; opening < 8; opening += 1) {
    await page.setViewportSize(
      opening % 2 === 0 ? { width: 1920, height: 1080 } : { width: 1024, height: 700 },
    )
    await openWorkbench(page)
    await openExample(page, PARTICLES)
    ranges.push(await displayRange(page))
  }
  expect(new Set(ranges.map(([minimum, maximum]) => `${minimum} to ${maximum}`)).size).toBe(1)
})

test('takes the contrast of a height field from the whole plane', async ({ page }) => {
  await openWorkbench(page)
  await openExample(page, HELA)
  const heights = (await helaHeights()).sort()
  const shown = await displayRange(page)
  // One pixel in a thousand may be darker than black and one brighter than white, so that a dead
  // pixel or a spike does not hide the rest.
  const leftOut = Math.floor(heights.length / 1000)
  expect(leftOut).toBe(90)
  const exact = [heights[leftOut] ?? 0, heights[heights.length - 1 - leftOut] ?? 0]
  expect(shown).toEqual(exact.map((limit) => Number(limit.toPrecision(6))))
  expect(shown).not.toEqual(exact)

  // A field that nobody types in keeps every digit, also when the other one gets a new number.
  const minimum = page.getByLabel('Minimum', { exact: true })
  await minimum.focus()
  for (const key of ['Tab', 'Tab']) await page.keyboard.press(key)
  expect(await savedRange(page)).toEqual(exact)
  await minimum.fill('0.000001')
  await expect(page.getByLabel('Maximum', { exact: true })).toHaveValue(String(shown[1]))
  expect(await savedRange(page)).toEqual([0.000001, exact[1]])
})

test('never changes a measured value with the display range', async ({ page }) => {
  test.setTimeout(60_000)
  await openWorkbench(page)
  await openExample(page, HELA)
  await chooseTool(page, 'Rectangle')
  await drag(page, { x: 90, y: 80 }, { x: 210, y: 190 })
  await expect(regionRows(page)).toHaveCount(1)

  const heights = await helaHeights()
  const inside = Array.from(
    { length: 110 * 120 },
    (_, index) => heights[(80 + Math.floor(index / 120)) * 300 + 90 + (index % 120)] ?? Number.NaN,
  )
  const pictures = new Set<string>()
  for (const range of [
    undefined,
    [1.3e-6, 1.4e-6],
    [1.35e-6, 1.36e-6],
    [-5, 5],
    [1.5e-6, 2e-6],
  ] as const) {
    if (range !== undefined) await setDisplayRange(page, range[0], range[1])
    await page.getByRole('tab', { name: 'Measure', exact: true }).click()
    await expect(page.getByTestId('region-number')).toHaveText(/^Mean 1\.\d+ µm$/u)
    await waitForWorkbenchSettled(page)
    const [names, values] = (await download(page, 'Save numbers as CSV'))
      .toString('utf8')
      .split('\n')
      .map((line) => line.split(','))
    const statistics = Object.fromEntries(
      (names ?? []).map((name, index) => [name, Number(values?.[index])]),
    )
    const at = await screenPoint(page, { x: 150.5, y: 130.5 })
    await page.mouse.move(at.x, at.y)
    const readout = pointerReadout(page)
    await expect(readout).toContainText('Pixel 150, 130')
    await expect(readout).toContainText(
      `Value ${((heights[130 * 300 + 150] ?? 0) * 1e6).toPrecision(4)} µm`,
    )
    expect(statistics).toMatchObject({
      Samples: inside.length,
      Minimum: Math.min(...inside),
      Maximum: Math.max(...inside),
    })
    expect(statistics['Mean or value']).toBeCloseTo(
      inside.reduce((sum, value) => sum + value, 0) / inside.length,
      14,
    )
    pictures.add((await exportPng(page)).toString('base64'))
    if (range !== undefined) {
      await page.getByRole('tab', { name: 'Display', exact: true }).click()
      await expect(page.getByLabel('Display range')).toHaveValue('manual')
      await expect(page.getByLabel('Minimum', { exact: true })).toHaveValue(String(range[0]))
    }
  }
  // The ranges were really applied: each one gives another picture.
  expect(pictures.size).toBe(5)
})

test('keeps a region while a person corrects text', async ({ page }) => {
  await openWorkbench(page)
  await openExample(page, HELA)
  await chooseTool(page, 'Rectangle')
  await drag(page, { x: 90, y: 80 }, { x: 210, y: 190 })
  await expect(regionRows(page)).toHaveCount(1)

  const name = page.getByLabel('Rename Rectangle 1')
  await name.press('End')
  for (const key of ['Backspace', 'Delete', 'Backspace']) await name.press(key)
  await expect(name).toHaveValue('Rectangle')
  await name.blur()
  await expect(regionRows(page)).toHaveCount(1)
  await expect(regionRows(page)).toContainText('Rectangle')

  await page.getByRole('button', { name: 'Project', exact: true }).click()
  const title = page.getByLabel('Project name')
  const before = await title.inputValue()
  await title.press('End')
  await title.press('Backspace')
  await expect(title).toHaveValue(before.slice(0, -1))
  await expect(regionRows(page)).toHaveCount(1)

  await page.getByRole('button', { name: 'Search commands' }).click()
  const search = page.getByRole('combobox', { name: 'Search commands' })
  await search.pressSequentially('fit')
  await search.press('Backspace')
  await expect(search).toHaveValue('fi')
  await page.keyboard.press('Escape')
  await expect(regionRows(page)).toHaveCount(1)

  // The same key still removes the region when the image or its row has the focus.
  await viewport(page).focus()
  await page.keyboard.press('Delete')
  await expect(regionRows(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(regionRows(page)).toHaveCount(1)
  await regionRows(page)
    .getByRole('button', { name: /^Rectangle/u })
    .focus()
  await page.keyboard.press('Delete')
  await expect(regionRows(page)).toHaveCount(0)
})

test('moves corners of a region and undoes each finished change in one step', async ({ page }) => {
  test.setTimeout(60_000)
  await openWorkbench(page)
  await openExample(page, HELA)
  const undo = page.getByRole('button', { name: 'Undo', exact: true })
  await chooseTool(page, 'Rectangle')
  await drag(page, { x: 90, y: 80 }, { x: 210, y: 190 })
  await expect(regionRows(page)).toHaveCount(1)
  // The view shows more than one screen pixel for each image pixel, but edges are whole.
  const drawn = { kind: 'rectangle', x: 90, y: 80, width: 120, height: 110 }
  expect(await onlyRegion(page)).toEqual(drawn)

  await drag(page, { x: 210, y: 190 }, { x: 240, y: 160 })
  const moved = await expectRegion(page, {
    kind: 'rectangle',
    x: 90,
    y: 80,
    width: 150,
    height: 80,
  })
  // The corner can cross the opposite corner.
  await drag(page, { x: 240, y: 160 }, { x: 60, y: 40 })
  const crossed = await expectRegion(page, {
    kind: 'rectangle',
    x: 60,
    y: 40,
    width: 30,
    height: 40,
  })
  for (const { x, y, width, height } of [moved, crossed])
    expect([x, y, width, height].every(Number.isInteger)).toBe(true)

  await undo.click()
  await expect.poll(() => onlyRegion(page)).toEqual(moved)
  await undo.click()
  await expect.poll(() => onlyRegion(page)).toEqual(drawn)
  await undo.click()
  await expect.poll(async () => (await regions(page)).length).toBe(0)

  for (const [tool, from, to, handle, target, expected] of [
    [
      'Line',
      { x: 50, y: 60 },
      { x: 200, y: 100 },
      { x: 200, y: 100 },
      { x: 220, y: 240 },
      { kind: 'line-segment', start: { x: 50, y: 60 }, end: { x: 220, y: 240 } },
    ],
    [
      'Ellipse',
      { x: 100, y: 100 },
      { x: 200, y: 160 },
      { x: 200, y: 130 },
      { x: 240, y: 130 },
      { kind: 'ellipse', center: { x: 170, y: 130 }, radiusX: 70, radiusY: 30 },
    ],
  ] as const) {
    await chooseTool(page, tool)
    await drag(page, from, to)
    await expect(regionRows(page)).toHaveCount(1)
    await drag(page, handle, target)
    await expectRegion(page, expected)
    await undo.click()
    await undo.click()
    await expect.poll(async () => (await regions(page)).length).toBe(0)
  }
})

test('draws a polygon and a polyline with one click for each corner', async ({ page }) => {
  test.setTimeout(60_000)
  await openWorkbench(page)
  await openExample(page, HELA)
  const undo = page.getByRole('button', { name: 'Undo', exact: true })
  const corners = [
    { x: 60, y: 70 },
    { x: 200, y: 50 },
    { x: 250, y: 180 },
    { x: 150, y: 120 },
    { x: 80, y: 230 },
  ]
  for (const [tool, kind] of [
    ['Polygon', 'polygon'],
    ['Polyline', 'polyline'],
  ] as const) {
    await chooseTool(page, tool)
    for (const corner of corners) await click(page, corner)
    expect(await regions(page)).toHaveLength(0)
    await viewport(page).press('Enter')
    await expect(regionRows(page)).toHaveCount(1)
    const drawn = await expectRegion(page, { kind, points: corners })
    await expect(page.getByRole('button', { name: 'Move', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    await drag(page, { x: 150, y: 120 }, { x: 170, y: 90 })
    await expectRegion(page, {
      kind,
      points: corners.map((corner) => (corner.x === 150 ? { x: 170, y: 90 } : corner)),
    })
    await undo.click()
    await expect.poll(() => onlyRegion(page)).toEqual(drawn)
    await undo.click()
    await expect.poll(async () => (await regions(page)).length).toBe(0)
  }

  // Esc leaves nothing behind, and the next polygon starts with no corner.
  await chooseTool(page, 'Polygon')
  for (const corner of corners.slice(0, 3)) await click(page, corner)
  await viewport(page).press('Escape')
  expect(await regions(page)).toHaveLength(0)
  for (const corner of corners.slice(2)) await click(page, corner)
  // A click on the first corner closes the polygon without the keyboard.
  await click(page, corners[2] ?? { x: 0, y: 0 })
  await expect(regionRows(page)).toHaveCount(1)
  await expectRegion(page, { kind: 'polygon', points: corners.slice(2) })
  await undo.click()
  await expect.poll(async () => (await regions(page)).length).toBe(0)

  // Without a corner, Enter puts a new region in the middle. It has nothing of the cancelled one.
  await chooseTool(page, 'Polygon')
  for (const corner of corners.slice(0, 3)) await click(page, corner)
  await viewport(page).press('Escape')
  await viewport(page).press('Enter')
  await expect(regionRows(page)).toHaveCount(1)
  const middle = (await onlyRegion(page)) as {
    readonly points: readonly { x: number; y: number }[]
  }
  expect(middle.points).toHaveLength(3)
  for (const corner of corners.slice(0, 3)) expect(middle.points).not.toContainEqual(corner)
  for (const { x, y } of middle.points) {
    expect(Math.abs(x - 150)).toBeLessThan(75)
    expect(Math.abs(y - 150)).toBeLessThan(75)
  }
})

test('forgets a number when its region changes', async ({ page }) => {
  await openWorkbench(page)
  await openExample(page, HELA)
  await chooseTool(page, 'Rectangle')
  await drag(page, { x: 90, y: 80 }, { x: 210, y: 190 })
  const number = page.getByTestId('region-number')
  await expect(number).toHaveText(/^Mean /u)
  const first = await number.textContent()
  await page.getByRole('tab', { name: 'Analysis', exact: true }).click()
  await page.getByRole('button', { name: 'Histogram', exact: true }).click()
  const results = page.getByTestId('analysis-results')
  await expect(results).toContainText('Histogram')
  await page.getByRole('button', { name: 'Actual pixels', exact: true }).click()
  await waitForWorkbenchSettled(page)
  await drag(page, { x: 210, y: 190 }, { x: 240, y: 160 })
  await expect(results).toHaveCount(0)
  await page.getByRole('tab', { name: 'Measure', exact: true }).click()
  await expect(number).toHaveText(/^Mean /u)
  await expect(number).not.toHaveText(first ?? '')

  // Undo changes the region only. The view and the image stay as they are.
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect
    .poll(() => onlyRegion(page))
    .toEqual({ kind: 'rectangle', x: 90, y: 80, width: 120, height: 110 })
  await expect(viewport(page)).toHaveAttribute('data-camera-zoom', '1')
  await expect(number).toHaveText(first ?? '')
})

test('shows what the E. coli example counted and with which threshold', async ({ page }) => {
  await openWorkbench(page)
  await openExample(page, ECOLI)
  const results = page.getByTestId('analysis-results')
  await expect(results.locator('.result-count')).toHaveText('152 connected regions')
  await expect(results).toContainText(
    'Parts of cells and the text bar are among them. This is not a cell count.',
  )
  await expect(results).toContainText('Threshold: greater than 46\u2009260')
  await expect(page.locator('body')).not.toContainText(/objects found|\d+ particles/u)
  await expect(page.getByLabel('Threshold value')).toBeVisible()
  await expect(page.getByLabel('Threshold value')).toHaveValue('46260')
  await expect(page.getByRole('combobox', { name: /^Comparison/u })).toHaveValue('greater-than')
})

test('shows the same histogram of the plane in each view', async ({ page }) => {
  await openWorkbench(page)
  const plot = page.getByRole('img', { name: /^Values of this plane/u })
  const note = page.locator('.value-histogram__note')
  for (const [title, samples] of [
    // Its highest spikes would take more than half of the width.
    [HELA, '90 larger values up to 1.430 µm are not drawn'],
    // The plane has 48 tiles. 16 of them are read.
    [PARTICLES, 'From 1\u2009048\u2009576 samples'],
  ] as const) {
    await openExample(page, title)
    await page.getByRole('button', { name: 'Contrast', exact: true }).click()
    await expect(note).toHaveText(samples)
    const values = await plot.getAttribute('aria-label')
    await page.getByRole('button', { name: 'Actual pixels', exact: true }).click()
    await waitForWorkbenchSettled(page)
    await setDisplayRange(page, 0, 1)
    await expect(plot).toHaveAccessibleName(values ?? '')
    await expect(note).toHaveText(samples)
  }
})
