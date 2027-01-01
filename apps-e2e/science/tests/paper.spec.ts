import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { expect, type Locator, type Page, test } from '@playwright/test'

import { servePaperPage } from '../../../apps/science/tests/evidence-page.js'
import type {} from '../../../apps/science/tests/evidence-page-entry.js'
import { markedPage, pagesPdf, slowPage } from '../../../apps/science/tests/paper-files.js'
import {
  type FileBytes,
  grayAt,
  lockedPdf,
  PICTURE,
  paperPdf,
} from '../../../packages/imaging/tests/evidence-files.js'

const PLOS = 'apps/science/public/examples/corpus/plos-0232992.pdf'
const corpus = process.env['PJI_CORPUS']

let server: Awaited<ReturnType<typeof servePaperPage>>
const problems: string[] = []

test.beforeAll(async () => {
  server = await servePaperPage()
})
test.afterAll(() => server.close())

test.beforeEach(async ({ page }) => {
  problems.length = 0
  page.on('pageerror', (error) => problems.push(error.message))
  // Also every conflict with the security policy. Words of a paper must not be here.
  page.on('console', (message) => {
    // Firefox says this about the address of the test, when a page loads twice without a click.
    if (!message.text().includes('has been classified as a bounce tracker'))
      problems.push(message.text())
  })
  await page.goto(server.url)
})
test.afterEach(() => {
  expect(problems).toEqual([])
})

const choose = (page: Page, name: string, bytes: FileBytes | Buffer) =>
  page
    .getByLabel('Choose local scientific files')
    .setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) })

/** The Lab reads the place again before it says so. On a busy machine that took 3 to 5 s. */
const CHECKED = { timeout: 20_000 }

const settled = (page: Page) =>
  expect(page.locator('.paper-room')).toHaveAttribute('data-settled', 'true', { timeout: 20_000 })

/** Opens a paper and waits until its first page is sharp. */
async function open(page: Page, name: string, bytes: FileBytes | Buffer): Promise<void> {
  await choose(page, name, bytes)
  await expect(page.locator('.app-bar')).toHaveText(name, { timeout: 20_000 })
  await settled(page)
}

const goTo = async (page: Page, number: number): Promise<void> => {
  const field = page.getByRole('textbox', { name: 'Page' })
  await field.fill(String(number))
  await field.press('Enter')
  await expect(field).toHaveValue(String(number))
  await settled(page)
}

const canvas = (page: Page) => page.locator('.paper-room > canvas')

/** Where the page lies in the room, in pixels of the screen. */
async function sheet(page: Page) {
  const text = (await page.locator('.paper-room').getAttribute('data-sheet')) ?? ''
  const [x = 0, y = 0, width = 0, height = 0, turn = 0] = text.split(' ').map(Number)
  return { x, y, width, height, turn }
}

/** The box of a mark, from the top left of the page, in points. */
async function inPoints(page: Page, mark: Locator, pageWidth: number): Promise<number[]> {
  const [room, box, { x, y, width }, ratio] = [
    await page.locator('.paper-room').boundingBox(),
    await mark.boundingBox(),
    await sheet(page),
    await page.evaluate(() => devicePixelRatio),
  ]
  if (!room || !box) throw new Error('no mark')
  const points = pageWidth / width
  return [
    ((box.x - room.x) * ratio - x) * points,
    ((box.y - room.y) * ratio - y) * points,
    ((box.x + box.width - room.x) * ratio - x) * points,
    ((box.y + box.height - room.y) * ratio - y) * points,
  ]
}

/** Draws a region between two places that are given in points of the upright page. */
async function drawRegion(page: Page, pageWidth: number, from: number[], to: number[]) {
  await page.getByRole('button', { name: 'Region', exact: true }).click()
  const room = await page.locator('.paper-room').boundingBox()
  const { x, y, width } = await sheet(page)
  const ratio = await page.evaluate(() => devicePixelRatio)
  const at = ([across = 0, down = 0]: number[]) =>
    [
      (room?.x ?? 0) + (x + (across * width) / pageWidth) / ratio,
      (room?.y ?? 0) + (y + (down * width) / pageWidth) / ratio,
    ] as const
  await page.mouse.move(...at(from))
  await page.mouse.down()
  await page.mouse.move(...at([((from[0] ?? 0) + (to[0] ?? 0)) / 2, to[1] ?? 0]))
  await page.mouse.move(...at(to))
  await page.mouse.up()
}

async function saved(page: Page, name: string): Promise<{ name: string; bytes: Buffer }> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name }).click(),
  ])
  return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) }
}

/** Compares the canvas with a drawing that the library makes for exactly this view. */
const differenceFromLibrary = (page: Page, number: number) =>
  page.evaluate(async (pageNumber) => {
    const room = document.querySelector('.paper-room')
    const shown = document.querySelector<HTMLCanvasElement>('.paper-room > canvas')
    const [file] =
      document.querySelector<HTMLInputElement>('input[aria-label="Choose local scientific files"]')
        ?.files ?? []
    if (!room || !shown || !file) throw new Error('no page')
    const context = new OffscreenCanvas(shown.width, shown.height).getContext('2d', {
      willReadFrequently: true,
    })
    if (!context) throw new Error('no canvas')
    context.drawImage(shown, 0, 0)
    const [x = 0, y = 0, width = 0, height = 0] = (room.getAttribute('data-sheet') ?? '')
      .split(' ')
      .map(Number)
    const left = Math.max(0, -x)
    const top = Math.max(0, -y)
    const region = {
      x: left,
      y: top,
      width: Math.min(width, shown.width - x) - left,
      height: Math.min(height, shown.height - y) - top,
    }
    const { paperId } = await window.evidence.openPaper({ name: file.name, blob: file })
    const drawn = await window.evidence.drawPage({
      paperId,
      page: pageNumber,
      width,
      region,
      priority: 'visible',
    })
    await window.evidence.closePaper(paperId)
    const pixels = context.getImageData(x + left, y + top, region.width, region.height).data
    let largest = 0
    let dark = 0
    for (let at = 0; at < pixels.length; at += 1) {
      const value = drawn.rgba[at] ?? 0
      largest = Math.max(largest, Math.abs(value - (pixels[at] ?? 0)))
      if (at % 4 === 0 && value < 128) dark += 1
    }
    return { height: drawn.pageHeight - height, largest, dark }
  }, number)

test('opens a paper: pages, sizes, figures and the three names', async ({ page }) => {
  await open(page, 'plos-0232992.pdf', await readFile(PLOS))
  await expect(page.getByText('of 8', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Page 4, 1 picture' })).toBeVisible()
  await expect(
    page.getByText('Draw a region on the page, or choose a stored picture.'),
  ).toBeVisible()

  await page.getByRole('button', { name: 'Page 4, 1 picture' }).click()
  await settled(page)
  const figure = page.locator('.paper-figure')
  await expect(figure).toHaveCount(1)
  const box = await inPoints(page, figure, 612)
  for (const [at, edge] of [43.2, 282.33, 576, 647.32].entries())
    expect(Math.abs((box[at] ?? 0) - edge)).toBeLessThan(0.6)

  // A click on the figure chooses it and shows it large.
  const before = await sheet(page)
  await figure.click({ force: true })
  await settled(page)
  expect((await sheet(page)).width).toBeGreaterThan(before.width)
  const panel = page.getByRole('region', { name: 'Inspector' })
  await expect(panel.locator('.paper-chip')).toHaveText('Stored picture')
  await expect(panel).toContainText('2220 × 1521 px, JPEG')
  await expect(panel).toContainText('188.0 × 128.8 mm')
  await expect(panel).toContainText('A picture in a paper is not the instrument file.')
  await expect(panel).toContainText('Fig 2. SEM images showing morphological variations')

  await page.getByRole('button', { name: 'Fit page' }).click()
  await drawRegion(page, 612, [440, 290], [560, 400])
  await expect(panel.locator('.paper-chip')).toHaveText('Page region')
  await expect(page.locator('.paper-tag')).toContainText('Page region')
  await expect(panel).toContainText('The region lies in a stored picture')

  await page.getByRole('tab', { name: 'Info' }).click()
  await expect(panel).toContainText('2\u2009427\u2009455 bytes')
  await expect(panel).toContainText('215.9 × 279.4 mm')
  await expect(panel).toContainText('Papers are not part of a project.')
})

for (const ratio of [1, 2])
  test(`the page and its sharp part lie exactly on each other, ratio ${ratio}`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      deviceScaleFactor: ratio,
      viewport: { width: 1100, height: 700 },
    })
    const page = await context.newPage()
    await page.goto(server.url)
    await open(page, 'plos-0232992.pdf', await readFile(PLOS))
    await goTo(page, 4)
    const exact = async () => {
      await settled(page)
      const { height, largest, dark } = await differenceFromLibrary(page, 4)
      expect({ height, largest }).toEqual({ height: 0, largest: 0 })
      expect(dark).toBeGreaterThan(1_000)
    }
    await exact()
    await page.getByRole('button', { name: 'Fit width' }).click()
    await exact()
    for (let step = 0; step < 5; step += 1) await page.keyboard.press('+')
    await exact()
    // A move by parts of a pixel keeps whole pixels.
    const room = await page.locator('.paper-room').boundingBox()
    const [x, y] = [(room?.x ?? 0) + 200.3, (room?.y ?? 0) + 300.7]
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 33.4, y - 120.6, { steps: 3 })
    await page.mouse.up()
    await exact()
    await context.close()
  })

for (const start of ['Fit page', 'Fit width'])
  test(`what shows before the sharp part has no offset, from "${start}"`, async ({ page }) => {
    await open(page, 'plos-0232992.pdf', await readFile(PLOS))
    await goTo(page, 4)
    // From the width there is an older sharp part. From the whole page there is only the page.
    await page.getByRole('button', { name: start }).click()
    await settled(page)
    const offset = await page.evaluate(async () => {
      const shown = document.querySelector<HTMLCanvasElement>('.paper-room > canvas')
      const room = document.querySelector('.paper-room')
      const [width, height] = [360, 360]
      if (!shown || !room) throw new Error('no page')
      const context = new OffscreenCanvas(shown.width, shown.height).getContext('2d', {
        willReadFrequently: true,
      })
      if (!context) throw new Error('no canvas')
      const read = () => {
        context.drawImage(shown, 0, 0)
        const { data } = context.getImageData(160, 160, width, height)
        return Float32Array.from({ length: width * height }, (_, at) => data[at * 4] ?? 0)
      }
      shown.focus()
      shown.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }))
      shown.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }))
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)))
      if (room.getAttribute('data-settled') !== 'false') throw new Error('sharp too early')
      const coarse = read()
      while (room.getAttribute('data-settled') !== 'true')
        await new Promise((resolve) => setTimeout(resolve, 20))
      const sharp = read()
      let best = { x: 9, y: 9, sum: Number.POSITIVE_INFINITY }
      for (let dy = -3; dy <= 3; dy += 1)
        for (let dx = -3; dx <= 3; dx += 1) {
          let sum = 0
          for (let y = 3; y < height - 3; y += 1)
            for (let x = 3; x < width - 3; x += 1)
              sum += Math.abs(
                (coarse[(y + dy) * width + x + dx] ?? 0) - (sharp[y * width + x] ?? 0),
              )
          if (sum < best.sum) best = { x: dx, y: dy, sum }
        }
      return { x: best.x, y: best.y, changed: best.sum > 0 }
    })
    expect(offset).toEqual({ x: 0, y: 0, changed: true })
  })

test('shows the last page of a quick walk over 20 pages', async ({ page }) => {
  await open(page, 'many.pdf', pagesPdf(Array.from({ length: 480 }, (_, at) => markedPage(at + 1))))
  await canvas(page).focus()
  for (let step = 0; step < 20; step += 1) await page.keyboard.press('PageDown')
  await expect(page.getByRole('textbox', { name: 'Page' })).toHaveValue('21')
  await settled(page)
  expect(await differenceFromLibrary(page, 21)).toMatchObject({ largest: 0 })
  // Only the pages on the screen exist, also in a long paper.
  await page.keyboard.press('End')
  await settled(page)
  await expect(page.getByRole('button', { name: 'Page 480' })).toBeVisible()
  expect(await page.locator('.paper-strip li').count()).toBeLessThan(12)
  expect(await differenceFromLibrary(page, 480)).toMatchObject({ largest: 0 })
  await expect(page.locator('.paper-strip [aria-current="page"] [data-drawn]')).toBeVisible()
})

test('a wheel scrolls the page, zooms with Control, and goes on at the end', async ({
  browserName,
  page,
}) => {
  await open(page, 'many.pdf', pagesPdf([1, 2, 3].map(markedPage)))
  await page.getByRole('button', { name: 'Fit width' }).click()
  await settled(page)
  const start = await sheet(page)
  await canvas(page).hover()
  await page.mouse.wheel(0, 120)
  await expect.poll(async () => (await sheet(page)).y).toBeLessThan(start.y)
  for (let turn = 0; turn < 12; turn += 1) await page.mouse.wheel(0, 300)
  await expect(page.getByRole('textbox', { name: 'Page' })).toHaveValue('1')
  await page.waitForTimeout(400)
  await page.mouse.wheel(0, 120)
  await expect(page.getByRole('textbox', { name: 'Page' })).toHaveValue('2')
  await settled(page)
  // WebKit does not send the Control key with a wheel of the test tool.
  if (browserName === 'webkit') return
  const { width } = await sheet(page)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -200)
  await page.keyboard.up('Control')
  await expect.poll(async () => (await sheet(page)).width).toBeGreaterThan(width)
})

test('stops opening and drawing, and keeps what was there', async ({ page }) => {
  const slow = pagesPdf([slowPage(), markedPage(2)], 21_000_000)
  // Its first page alone takes long enough to press a key.
  const small = pagesPdf([slowPage(), markedPage(2)])
  await expect(page.getByText('The image before')).toBeVisible()
  await choose(page, 'slow.pdf', slow)
  const bar = page.locator('.paper-opening')
  await expect(bar).toBeVisible()
  await expect(bar).toContainText('Opening slow.pdf')
  await expect(bar).toContainText(/\d+ of \d+ MB/u)
  await bar.getByRole('button', { name: 'Cancel' }).click()
  await expect(bar).toHaveCount(0)
  await expect(page.getByText('The image before')).toBeVisible()
  await choose(page, 'slow.pdf', small)
  await expect(bar).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(bar).toHaveCount(0)

  // Escape stops the new file first. The stored picture stays open.
  await open(page, 'paper.pdf', paperPdf())
  await page.getByRole('tab', { name: 'Pictures' }).click()
  await page.getByRole('button', { name: /On pages 1 and 2/u }).click()
  await settled(page)
  await canvas(page).focus()
  await choose(page, 'slow.pdf', small)
  await expect(bar).toBeVisible()
  await canvas(page).press('Escape')
  await expect(bar).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Actual pixels' })).toBeVisible()

  await open(page, 'pages.pdf', pagesPdf([markedPage(1), slowPage()]))
  await page.getByRole('button', { name: 'Page 2' }).click()
  const status = page.locator('.status-bar')
  await expect(status).toContainText('Drawing page 2…')
  await status.getByRole('button', { name: 'Cancel' }).click()
  await expect(status).toContainText('Drawing was stopped.')
  await expect(page.getByRole('textbox', { name: 'Page' })).toHaveValue('1')
  await settled(page)
  expect(await differenceFromLibrary(page, 1)).toMatchObject({ largest: 0 })
})

test('draws again after the Worker stopped', async ({ page }) => {
  await open(page, 'pages.pdf', pagesPdf([markedPage(1), slowPage(3_000)]))
  await page.getByRole('button', { name: 'Page 2' }).click()
  await expect(page.locator('.status-bar')).toContainText('Drawing page 2…')
  await page.evaluate(() => window.evidence.restart())
  const problem = page.locator('.paper-problem')
  await expect(problem).toBeVisible()
  await problem.getByRole('button', { name: 'Try again' }).click()
  await settled(page)
  await expect(problem).toHaveCount(0)
  expect(await differenceFromLibrary(page, 2)).toMatchObject({ largest: 0 })
})

test('says why a file does not open and keeps the paper before', async ({ page }) => {
  await open(page, 'paper.pdf', paperPdf())
  await goTo(page, 2)
  for (const [name, bytes, words] of [
    [
      'locked.pdf',
      lockedPdf(),
      'This PDF needs a password. Save a copy without a password and open that.',
    ],
    ['broken.pdf', Buffer.from('%PDF-1.4\nnothing'), 'This PDF is damaged and cannot be opened.'],
  ] as const) {
    await choose(page, name, bytes)
    await expect(page.locator('.status-bar')).toContainText(`Could not open ${name}. ${words}`)
    await expect(page.locator('.app-bar')).toHaveText('paper.pdf')
    await expect(page.getByRole('textbox', { name: 'Page' })).toHaveValue('2')
  }
  // The paper before still works.
  await goTo(page, 1)
})

test('cites a region, saves it, and opens it with the same and with another file', async ({
  page,
}) => {
  await open(page, 'paper.pdf', paperPdf())
  await drawRegion(page, 612, [60, 70], [330, 120])
  const panel = page.getByRole('region', { name: 'Inspector' })
  await expect(panel).toContainText('Words in this region')
  await expect(panel).toContainText('Raised and lowered characters are written on the line.')
  await expect(panel).toContainText('Depth 25 nm')
  await page.getByRole('button', { name: 'Cite', exact: true }).click()
  await expect(panel).toContainText('Citation checked against the file', CHECKED)
  // A citation has whole pixels of the page. The region takes its size, and there is one number.
  const size = /Size on the page\s*([\d.]+ × [\d.]+ mm)/u.exec(await panel.innerText())?.[1]
  expect(size).toBeDefined()
  const citation = await saved(page, 'Save citation')
  expect(citation.name).toBe('paper-page-1-region.citation.json')
  const json = JSON.parse(citation.bytes.toString())
  const sha256 = createHash('sha256').update(paperPdf()).digest('hex')
  expect(json).toMatchObject({
    file: { name: 'paper.pdf', sha256 },
    picture: { page: 1 },
    lab: { kind: 'Page region', name: 'Region of page 1' },
  })

  const picture = await saved(page, 'Save as PNG')
  expect(picture.name).toBe('paper-page-1-region.png')
  // 270 x 50 points at 300 dpi.
  expect(Math.abs(picture.bytes.readUInt32BE(16) - 1125)).toBeLessThan(6)
  expect(Math.abs(picture.bytes.readUInt32BE(20) - 208)).toBeLessThan(6)

  await page.getByRole('button', { name: 'Remove region' }).click()
  await goTo(page, 4)
  await choose(page, 'mine.citation.json', citation.bytes)
  await expect(panel).toContainText('This file matches the citation', CHECKED)
  await expect(panel).toContainText(`${size}, `)
  await expect(page.getByRole('textbox', { name: 'Page' })).toHaveValue('1')
  await settled(page)
  const cited = await inPoints(page, page.locator('.paper-cited'), 612)
  for (const [at, edge] of [60, 70, 330, 120].entries())
    expect(Math.abs((cited[at] ?? 0) - edge)).toBeLessThan(2)

  // The same place in a file where the value changed.
  await open(page, 'value.pdf', paperPdf({ depth: '85' }))
  await choose(page, 'mine.citation.json', citation.bytes)
  await expect(panel).toContainText('This file does not match the citation')
  await expect(panel.getByRole('row', { name: /^SHA-256/u })).toContainText('different')
  await expect(page.locator('.paper-cited')).toHaveAttribute('data-verdict', 'no')
  await page.getByRole('button', { name: 'Close citation' }).click()
  await expect(page.locator('.paper-cited')).toHaveCount(0)
})

test('shows and cites a stored picture with its own pixels', async ({ page }) => {
  await open(page, 'paper.pdf', paperPdf())
  await page.getByRole('tab', { name: 'Pictures' }).click()
  await page.getByRole('button', { name: /On pages 1 and 2/u }).click()
  const panel = page.getByRole('region', { name: 'Inspector' })
  await settled(page)
  await page.getByRole('button', { name: 'Actual pixels' }).click()
  await settled(page)
  const { x, y } = await sheet(page)
  const values = await canvas(page).evaluate(
    (element, at) => {
      const context = element instanceof HTMLCanvasElement ? element.getContext('2d') : undefined
      return [
        ...(context
          ?.getImageData(at.x, at.y, at.width, at.height)
          .data.filter((_, index) => index % 4 === 0) ?? []),
      ]
    },
    { x, y, ...PICTURE },
  )
  expect(values).toEqual(
    Array.from({ length: PICTURE.width * PICTURE.height }, (_, at) =>
      grayAt(at % PICTURE.width, Math.floor(at / PICTURE.width)),
    ),
  )
  await page.getByRole('tab', { name: 'Place' }).click()
  await expect(panel.locator('.paper-chip')).toHaveText('Stored picture')
  await page.getByRole('button', { name: 'Cite', exact: true }).click()
  await expect(panel).toContainText('Citation checked against the file', CHECKED)
  const citation = await saved(page, 'Save citation')
  expect(JSON.parse(citation.bytes.toString())).toMatchObject({
    lab: { kind: 'Stored picture' },
  })
  const picture = await saved(page, 'Save as PNG')
  expect([picture.bytes.readUInt32BE(16), picture.bytes.readUInt32BE(20)]).toEqual([
    PICTURE.width,
    PICTURE.height,
  ])
  await page.getByRole('button', { name: 'Back to page 1' }).first().click()
  await goTo(page, 4)
  await choose(page, 'picture.citation.json', citation.bytes)
  await expect(panel).toContainText('This file matches the citation', CHECKED)
  await expect(page.locator('.paper-cited')).toBeVisible()
})

test('never calls a changed figure the same, and says what is different', async ({ page }) => {
  await open(page, 'lines.pdf', paperPdf())
  await goTo(page, 4)
  const panel = page.getByRole('region', { name: 'Inspector' })
  await drawRegion(page, 612, [80, 60], [520, 720])
  await page.getByRole('button', { name: 'Cite', exact: true }).click()
  await expect(panel).toContainText('Citation checked against the file', CHECKED)
  const citation = await saved(page, 'Save citation')

  // The same page in another paper, where one line of the drawing is at another place.
  await open(page, 'moved.pdf', paperPdf({ line: 304 }))
  await choose(page, 'lines.citation.json', citation.bytes)
  await expect(panel).toContainText('Another file with different pixels', CHECKED)
  await expect(panel).toContainText(
    'The SHA-256 is different. The pixels at the cited place are different. This is not the cited file.',
  )
  await expect(panel.getByRole('row', { name: /^Pixels/u })).toContainText('different')
  await expect(panel).not.toContainText('the same page region')

  // The right paper, and a place that somebody moved in the citation.
  const json = JSON.parse(citation.bytes.toString())
  const withX = (x: number) =>
    Buffer.from(JSON.stringify({ ...json, regions: [{ ...json.regions[0], x }] }))
  await open(page, 'lines.pdf', paperPdf())
  await choose(page, 'lines.citation.json', withX(json.regions[0].x - 60))
  await expect(panel).toContainText('The pixels at the cited place are different', CHECKED)
  await expect(panel).toContainText('It is the cited file, but')
})

test('a turned view does not change the cited place', async ({ page }) => {
  await open(page, 'paper.pdf', paperPdf())
  await goTo(page, 3)
  // The file turns this page.
  const { width, height } = await sheet(page)
  expect(width).toBeGreaterThan(height)
  const panel = page.getByRole('region', { name: 'Inspector' })
  await drawRegion(page, 792, [200, 100], [500, 400])
  const place = await panel.locator('.paper-rows').first().innerText()
  for (const degrees of [90, 180, 270]) {
    await page.getByRole('button', { name: 'Turn the view' }).click()
    // The status line can be ahead of the page and its mark.
    await expect(page.locator('.paper-room')).toHaveAttribute(
      'data-sheet',
      new RegExp(` ${degrees}$`, 'u'),
    )
    await settled(page)
    await expect(page.locator('.status-bar')).toContainText(
      `View turned by ${degrees}°. The citation keeps the place on the page.`,
    )
    expect(await panel.locator('.paper-rows').first().innerText()).toBe(place)
  }
  const box = await page.locator('.paper-region').boundingBox()
  expect(Math.abs((box?.width ?? 0) - (box?.height ?? 1))).toBeLessThan(1)
})

test('says what a page without text and a scan are', async ({ page }) => {
  await open(page, 'paper.pdf', paperPdf())
  const panel = page.getByRole('region', { name: 'Inspector' })
  await goTo(page, 4)
  await expect(panel).toContainText('This page has no text. You can still cite a region of it.')
  await goTo(page, 5)
  await expect(page.locator('.paper-figure')).toHaveCount(0)
  // Page 2 shows the small picture once, but draws it twice.
  await page.getByRole('tab', { name: 'Pictures' }).click()
  await expect(panel.locator('.paper-pictures li')).toHaveCount(3)
  await expect(panel).toContainText('3 stored pictures. Each one is listed once.')
})

test('works with the keys alone', async ({ page }) => {
  await open(page, 'paper.pdf', paperPdf())
  await canvas(page).focus()
  await page.keyboard.press('r')
  await page.keyboard.press('Enter')
  const region = page.locator('.paper-region')
  await expect(region).toBeVisible()
  const before = await region.boundingBox()
  await page.keyboard.press('Shift+ArrowRight')
  await expect
    .poll(async () => Math.round(((await region.boundingBox())?.x ?? 0) - (before?.x ?? 0)))
    .toBe(1)
  await page.keyboard.press('Delete')
  await expect(region).toHaveCount(0)
  await page.keyboard.press('End')
  await expect(page.getByRole('textbox', { name: 'Page' })).toHaveValue('5')
  // One stop for the whole strip.
  const current = page.locator('.paper-strip [aria-current="page"]')
  await current.focus()
  await page.keyboard.press('Home')
  await expect(page.getByRole('button', { name: /^Page 1/u })).toBeFocused()
  expect(await page.locator('.paper-strip button[tabindex="0"]').count()).toBe(1)
})

for (const theme of ['dark', 'light'])
  test(`has no accessibility findings in the ${theme} theme`, async ({ page }) => {
    await page.goto(`${server.url}?theme=${theme}`)
    await open(page, 'plos-0232992.pdf', await readFile(PLOS))
    const scan = async () => {
      const { violations } = await new AxeBuilder({ page }).include('.workbench-primary').analyze()
      expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`)).toEqual([])
    }
    await scan()
    await page.getByRole('tab', { name: 'Pictures' }).click()
    await scan()
    await page.getByRole('tab', { name: 'Info' }).click()
    await scan()
    await goTo(page, 4)
    await drawRegion(page, 612, [300, 300], [560, 700])
    await page.getByRole('button', { name: 'Edit position' }).click()
    await page.getByRole('button', { name: 'Cite', exact: true }).click()
    const panel = page.getByRole('region', { name: 'Inspector' })
    await expect(panel).toContainText('Citation checked against the file', CHECKED)
    await scan()
    const { bytes } = await saved(page, 'Save citation')
    await choose(page, 'mine.citation.json', bytes)
    await expect(panel).toContainText('This file matches the citation', CHECKED)
    await scan()
  })

test.describe('papers of the corpus', () => {
  test.skip(!corpus || !existsSync(corpus), 'needs PJI_CORPUS')

  interface Expectation {
    readonly pages: readonly {
      readonly page: number
      readonly width: number
      readonly height: number
      readonly rotation: number
    }[]
    readonly pictures: readonly {
      readonly width: number
      readonly height: number
      readonly placements: readonly {
        readonly page: number
        readonly box: readonly number[]
        /** Null when something covers the whole copy. */
        readonly visible?: readonly number[] | null
      }[]
    }[]
  }

  for (const [name, hash] of [
    ['plos-0232992', '7ab411a4e3b628b5cffde58cdce40f8d4e73e89966f7ec5a42e3f18ba2542562'],
    ['joss-08457', 'dbdf85883eb3a456f3f40e82efa84c6cdb3008773f2ca9ab92f3a1d504f16e49'],
    ['joss-09267', 'f2080641bc99919ee1d5fe516d1f9e6e5fb374b740ccf64691c5be2e77c2fe10'],
    ['joss-11170', '5102217b86e1b6db82ddddf6de72c82d0db1116a67d712ee6c92e27b2a2ae8f7'],
    ['usgs-ofr69137-rotated', '34bd7046e314b2d808a0842ab2451f774310690ed4e1d41c13d08807431c92ac'],
    ['usgs-ofr79580-scan', '47ce0a13a22749b353751dd21018881fdb125c0bd3239afcd2d056748963f251'],
    ['usgs-fs06699-crop', 'fb4b84cd50da6de96d8797a618c27efb7161f3613d73a5022881158da4eaf408'],
    [
      'copernicus-jsss-10-171-2021',
      '3a308031fdf36359555cd5414a91c89c6f34d44207db6b378900ce083619eb8f',
    ],
  ] as const)
    test(`${name}: pages and pictures are where the corpus says`, async ({ page }) => {
      test.setTimeout(90_000)
      const root = corpus ?? ''
      const expected: Expectation = JSON.parse(
        await readFile(join(root, `expectations/documents/document-pdf-${name}.json`), 'utf8'),
      )
      await open(
        page,
        `${name}.pdf`,
        await readFile(join(root, 'assets/vendored/sha256', hash.slice(0, 2), hash)),
      )
      await expect(page.getByText(`of ${expected.pages.length}`, { exact: true })).toBeVisible()
      const panel = page.getByRole('region', { name: 'Inspector' })
      await page.getByRole('tab', { name: 'Pictures' }).click()
      await expect(panel).toContainText(`${expected.pictures.length} stored picture`)
      await page.getByRole('tab', { name: 'Info' }).click()
      for (const { page: number, width, height, rotation } of expected.pages) {
        await goTo(page, number)
        const shown = await sheet(page)
        expect(Math.abs(shown.height - (shown.width * height) / width)).toBeLessThan(1.1)
        if (rotation === 0) await expect(panel).not.toContainText('The file turns this page')
        else await expect(panel).toContainText(`The file turns this page by ${rotation}°`)
        // A picture that fills its page has no outline.
        const places = new Map<string, readonly number[]>()
        for (const { placements } of expected.pictures)
          for (const { page: on, box, visible = box } of placements) {
            if (!visible) continue
            const [left = 0, top = 0, right = 0, bottom = 0] = visible
            const fills = (right - left) * (bottom - top) > 0.8 * width * height
            if (on === number && !fills) places.set(visible.join(), visible)
          }
        const marks = page.locator('.paper-figure')
        const found: number[][] = []
        for (const mark of await marks.all()) found.push(await inPoints(page, mark, width))
        // One pixel of the screen, and the rounding of the expectations.
        const close = width / shown.width + 0.02
        const same = (one: readonly number[], two: readonly number[]) =>
          one.every((edge, at) => Math.abs(edge - (two[at] ?? 0)) < close)
        for (const place of places.values())
          expect(
            found.some((box) => same(box, place)),
            `page ${number}: ${place.join()} in ${JSON.stringify(found)}`,
          ).toBe(true)
        for (const box of found)
          expect(
            [...places.values()].some((place) => same(box, place)),
            `page ${number}: no picture at ${box.join()}`,
          ).toBe(true)
      }
    })
})
