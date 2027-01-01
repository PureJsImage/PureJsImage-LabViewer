import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { expect, type Page, test } from '@playwright/test'
import { deepPng } from '../../../packages/imaging/tests/deep-pictures.js'
import {
  type FileBytes,
  fitsCube,
  gsfFile,
  scaledCube,
} from '../../../packages/imaging/tests/evidence-files.js'
import { grayTiff } from '../../../packages/imaging/tests/open-files.js'
import { draw, openFiles, openMeasureTab } from './support/regions.js'
import { openSample, openWorkbench, waitForWorkbenchSettled } from './support/workbench.js'

test.beforeEach(({ page }) => openWorkbench(page))

const GOLD = new URL(
  '../../../apps/science/public/examples/corpus/gold-hrtem-crop.gsf',
  import.meta.url,
)
const GOLD_MEAN = 663.1775114999878

const details = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const opened = (page: Page) => page.getByRole('region', { name: 'Opened citation' })
const regions = (page: Page) =>
  page.getByRole('list', { name: 'Regions of interest' }).getByRole('listitem')

interface Saved {
  readonly name: string
  readonly text: string
  readonly path: string
}

async function cite(page: Page, name: string): Promise<Saved> {
  const region = details(page, name)
  await region.getByRole('button', { name: 'Cite' }).click()
  await expect(region.getByText('Citation checked against the file')).toBeVisible({
    timeout: 20_000,
  })
  const saving = page.waitForEvent('download')
  await region.getByRole('button', { name: 'Save citation' }).click()
  const saved = await saving
  const path = await saved.path()
  return { name: saved.suggestedFilename(), text: await readFile(path, 'utf8'), path }
}

async function openCitation(page: Page, text: string, name = 'saved.citation.json') {
  await openMeasureTab(page)
  await page
    .getByLabel('Citation file')
    .last()
    .setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(text) })
}

/** The ramp of the tests with one changed sample. */
function changed(bytes: FileBytes, x: number, y: number, value: number): FileBytes {
  const copy = Uint8Array.from(bytes)
  new DataView(copy.buffer).setFloat32(copy.length - 4 * (40 * 30 - (40 * y + x)), value, true)
  return copy
}

const ramp = gsfFile()
const PLACE = [
  [4, 8],
  [14, 16],
] as const

async function citeRamp(page: Page): Promise<Saved> {
  await openFiles(page, new File([ramp], 'ramp.gsf'))
  await draw(page, 'Rectangle', ...PLACE)
  await expect(details(page, 'Rectangle 1')).toContainText('Mean 9.938')
  return cite(page, 'Rectangle 1')
}

test('cites the gold example with the same number under every contrast, and Node opens it', async ({
  context,
  page,
  browserName,
}) => {
  test.setTimeout(90_000)
  if (browserName === 'chromium')
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openFiles(page, new File([await readFile(GOLD)], 'gold-hrtem-crop.gsf'))
  await draw(page, 'Rectangle', [340, 560], [436, 656])
  const region = details(page, 'Rectangle 1')
  await expect(region).toContainText('Mean 663.2')
  // Some browsers give the mouse in whole pixels of the window, and one is more than one of the image.
  const moveToPlace = async () => {
    // The panel lies over the image in a narrow window, and a button opens it.
    const panel = page.getByRole('button', { name: 'Open the panel', exact: true })
    if (await panel.isVisible()) await panel.click()
    // The number takes its place above the button, and then the button moves.
    await expect(region).toContainText(/Mean \d/u)
    await region.getByRole('button', { name: 'Edit position' }).click()
    for (const [label, value] of Object.entries({ x: 340, y: 560, width: 96, height: 96 }))
      await region.getByLabel(label, { exact: true }).fill(String(value))
    await region.getByRole('button', { name: 'Move region' }).click()
    await expect(region).toContainText('Mean 663.2')
  }
  await moveToPlace()
  await expect(region).toContainText('Size1.944 × 1.944 nm96 × 96 px')
  await expect(region.getByRole('button', { name: 'Save citation' })).toHaveCount(0)
  const first = await cite(page, 'Rectangle 1')
  await expect(region).toContainText(`Number${GOLD_MEAN}`)
  expect(first.name).toBe('gold-hrtem-crop-rectangle-1.citation.json')
  expect(JSON.parse(first.text)).toMatchObject({
    lab: {
      kind: 'Data file',
      region: 'Rectangle 1',
      pixelSize: { unit: 'm', from: 'file' },
      credit: expect.stringMatching(/\w/u),
    },
  })

  if (browserName === 'chromium') {
    await region.getByRole('button', { name: 'Copy as text' }).click()
    await expect(region.getByText('Copied')).toBeVisible()
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    expect(copied).toMatch(
      /^Mean 663\.1775114999878 \(no unit in the file\), 9216 samples, none missing\. Rectangle: x 340, y 560, width 96, height 96 px, pixels count from 0\. 1\.944 × 1\.944 nm at 20\.25 pm per pixel, from the file\. Data file gold-hrtem-crop\.gsf, 2359492 bytes, SHA-256 010d70fb[0-9a-f]{56}\. Read with PureJsImage Lab, purejsimage 0\.34\.0\.$/u,
    )
  }

  // Contrast, zoom and window belong to the picture. Each time the number is read and cited anew.
  const range = async (minimum: string, maximum: string) => {
    await page.getByRole('tab', { name: 'Display', exact: true }).click()
    await page.getByLabel('Display range').selectOption('manual')
    await page.getByLabel('Minimum', { exact: true }).fill(minimum)
    await page.getByLabel('Maximum', { exact: true }).fill(maximum)
  }
  const settings: readonly (() => Promise<unknown>)[] = [
    () => range('600', '700'),
    () => range('0', '5000'),
    () => page.getByRole('button', { name: 'Actual pixels', exact: true }).click(),
    () => page.getByRole('img', { name: /Scientific image viewport/u }).press('+'),
    () => page.setViewportSize({ width: 1_024, height: 700 }),
  ]
  for (const change of settings) {
    await openFiles(page, new File([await readFile(GOLD)], 'gold-hrtem-crop.gsf'))
    await expect(regions(page)).toHaveCount(0)
    await change()
    await waitForWorkbenchSettled(page)
    await draw(page, 'Rectangle', [500, 500], [520, 520])
    await moveToPlace()
    expect((await cite(page, 'Rectangle 1')).text).toBe(first.text)
  }

  // The library alone opens the saved file, from its command in Node.
  const library = createRequire(new URL('../../../packages/imaging/package.json', import.meta.url))
  const command = fileURLToPath(
    new URL('../analysis/measurements/cli.js', `file://${library.resolve('purejsimage/cite')}`),
  )
  const { stdout } = await promisify(execFile)(process.execPath, [
    command,
    'cite',
    first.path,
    fileURLToPath(GOLD),
  ])
  expect(stdout).toContain(String(GOLD_MEAN))
  expect(stdout).toContain('"yes"')
})

test('opens a citation for the cited file, for a file with the same number, and for a changed one', async ({
  page,
}) => {
  const saved = await citeRamp(page)
  await openCitation(page, saved.text, saved.name)
  const citation = opened(page)
  await expect(citation).toContainText('This file matches the citation')
  await expect(citation).toContainText('Same file, same pixels, same number.')
  await expect(citation).toContainText('Saved asramp-rectangle-1.citation.json')
  await expect(citation).toContainText('Made withpurejsimage 0.34.0')
  await expect(citation).toContainText('Written by the Lab, not checked.')
  await expect(citation.getByRole('row', { name: /^Mean/u })).toHaveText('Mean9.9389.938')

  // One changed sample outside of the place.
  await openFiles(page, new File([changed(ramp, 30, 25, 1_000)], 'ramp.gsf'))
  await expect(citation).toContainText('Another file with the same number')
  await expect(citation).toContainText(
    'The SHA-256 is different. The cited place gives the same number, but this is not the cited file.',
  )
  await expect(citation).not.toContainText('matches')

  // One changed sample inside.
  await openFiles(page, new File([changed(ramp, 5, 9, 1_000)], 'ramp.gsf'))
  await expect(citation).toContainText('This file does not match the citation')
  await expect(citation).toContainText(
    'It is another file, and the number at the cited place is different. The cited number is not confirmed.',
  )
  await expect(citation.getByRole('row', { name: /^Mean/u })).toHaveText('Mean9.93822.36')
  await expect(citation.getByRole('row', { name: /^Place/u })).toHaveText(
    'Place4, 8 px10 × 8 pxsame place',
  )
  // The cited place is a question and no region. A new region belongs to this file.
  await expect(regions(page)).toHaveCount(0)
  await draw(page, 'Point', [5.5, 9.5])
  await expect(details(page, 'Point 1')).toContainText('Value 1000')
  await expect(citation).toContainText('This file does not match the citation')
  await citation.getByRole('button', { name: 'Close citation' }).click()
  await expect(citation).toHaveCount(0)
  await expect(regions(page)).toHaveCount(1)
})

test('calls a number the same when only the facts about it differ', async ({ page }) => {
  const saved = await citeRamp(page)
  const edited = JSON.parse(saved.text) as { value: { samples: { valid: number } } }
  edited.value.samples.valid = 70
  await openCitation(page, JSON.stringify(edited))
  const citation = opened(page)
  await expect(citation).toContainText('This file does not match the citation')
  await expect(citation).toContainText(
    'It is the cited file, but the number of samples is different. The number itself is the same.',
  )
  await expect(citation.getByRole('row', { name: /^Mean/u })).toHaveAttribute(
    'data-different',
    'false',
  )
  await expect(citation.getByRole('row', { name: /^Samples/u })).toHaveText('Samples7080')
})

test('never confirms a very small change', async ({ page }) => {
  const saved = await citeRamp(page)
  const value = 5 + 9 / 8
  await openFiles(page, new File([changed(ramp, 5, 9, value + 2 ** -20)], 'ramp.gsf'))
  await openCitation(page, saved.text)
  await expect(opened(page).getByRole('table')).toBeVisible()
  await expect(opened(page)).not.toContainText('This file matches the citation')
  await expect(opened(page)).toContainText('The library says:')
})

test('asks only for the cited file when there is no image', async ({ page }) => {
  const saved = await citeRamp(page)
  await openWorkbench(page)
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open a citation' }).click()
  await (await chooser).setFiles({
    name: saved.name,
    mimeType: 'application/json',
    buffer: Buffer.from(saved.text),
  })
  await expect(opened(page)).toContainText('This citation needs ramp.gsf')
  // One question at a time.
  await expect(page.getByText('Open an image to measure it')).toHaveCount(0)
  await opened(page).getByRole('button', { name: 'Close citation' }).click()
  await expect(opened(page)).toHaveCount(0)
})

test('asks for the cited file, and says what is wrong with other files', async ({ page }) => {
  const saved = await citeRamp(page)
  await openFiles(page, grayTiff(300, 2, 16, 16))
  await openMeasureTab(page)
  await openCitation(page, saved.text)
  const citation = opened(page)
  await expect(citation).toContainText(
    `This citation needs ramp.gsf, ${String(ramp.length)} bytes.`,
  )
  const choose = (name: string, bytes: Uint8Array) =>
    citation
      .getByLabel('Cited file')
      .setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) })
  await choose('broken.gsf', new Uint8Array(300))
  await expect(citation).toContainText('This file could not be read, so nothing was checked.')
  await choose('copy.gsf', ramp)
  await expect(citation).toContainText('This file matches the citation')

  await openCitation(page, '{"name": "no citation"}')
  await expect(citation).toContainText(
    'This is not a citation. Choose a file that was saved with Save citation.',
  )
  await openCitation(page, 'plain text')
  await expect(citation).toContainText('This is not a citation.')
  const damaged = JSON.parse(saved.text) as { regions: { x: number }[] }
  for (const place of damaged.regions) place.x = 5_000
  await openCitation(page, JSON.stringify(damaged))
  await expect(citation).toContainText(
    /^This citation is damaged: "x" must be a whole number from 0 to \d+\. Nothing was checked\./u,
  )
  const { lab: _lab, ...library } = JSON.parse(saved.text) as Record<string, unknown>
  await openCitation(page, JSON.stringify({ ...library, citation: 99 }))
  await expect(citation).toContainText(
    'This citation was made with a newer version and cannot be checked here.',
  )
  // A citation of the library alone, and one with a block that is not right, open as well.
  for (const lab of [undefined, { kind: '<b>', pixelSize: { across: -1 } }]) {
    await openCitation(page, JSON.stringify({ ...library, lab }))
    // The file that was chosen above is the open image now.
    await expect(citation).toContainText('This file matches the citation')
    await expect(citation).not.toContainText('Written by the Lab')
  }
})

test('shows the cited plane of a cube and its place', async ({ page }) => {
  await openFiles(page, new File([fitsCube()], 'cube.fits'))
  await page.getByRole('button', { name: 'Next frequency' }).first().click()
  await page.getByRole('button', { name: 'Next frequency' }).first().click()
  await draw(page, 'Point', [2.5, 1.5])
  const point = details(page, 'Point 1')
  await expect(point).toContainText('Value 212 Jy/beam')
  const saved = await cite(page, 'Point 1')
  await page.getByRole('button', { name: 'Frequency before' }).first().click()
  await waitForWorkbenchSettled(page)
  await openCitation(page, saved.text)
  await expect(opened(page)).toContainText('This file matches the citation')
  await expect(opened(page).getByRole('row', { name: /^Value/u })).toHaveText(
    'Value212 Jy/beam212 Jy/beam',
  )
  // The plane comes to the screen by itself, and the point of the project is on it.
  await expect(regions(page)).toHaveCount(1)
})

test('cites the value and not the count of a file with a scale', async ({ page }) => {
  await openFiles(page, new File([scaledCube()], 'counts.cub'))
  await draw(page, 'Point', [3.5, 0.5])
  await expect(details(page, 'Point 1')).toContainText('Value 11.5')
  const { text } = await cite(page, 'Point 1')
  expect(JSON.parse(text)).toMatchObject({ value: { kind: 'sample', value: 11.5, stored: 3 } })
  await expect(details(page, 'Point 1')).toContainText('Number11.5')
})

test('cites a picture with 16 bits for a sample', async ({ page }) => {
  const sample = (x: number, y: number) => 1_000 * y + 100 * x
  await openFiles(page, new File([deepPng(40, 30, sample)], 'deep.png'))
  await draw(page, 'Point', [30.5, 20.5])
  await expect(details(page, 'Point 1')).toContainText('Value 23\u2009000')
  await draw(page, 'Rectangle', [4, 8], [14, 16])
  // The mean of 8 rows from 8 and 10 columns from 4.
  await expect(details(page, 'Rectangle 1')).toContainText('Mean 12\u2009350')
  await cite(page, 'Rectangle 1')
  await expect(details(page, 'Rectangle 1')).toContainText('Number12350')
})

test('says what cannot be cited, and still gives the text', async ({ page }) => {
  await openSample(page)
  await draw(page, 'Rectangle', [400, 400], [500, 500])
  await expect(details(page, 'Rectangle 1')).toContainText('Only a single file can be cited.')
  await openFiles(page, new File([ramp], 'ramp.gsf'))
  await draw(page, 'Ellipse', [4, 4], [14, 14])
  const ellipse = details(page, 'Ellipse 1')
  await expect(ellipse).toContainText(
    'Only points and rectangles can be cited. Copy as text keeps this number with its file and place.',
  )
  await expect(ellipse.getByRole('button', { name: 'Cite' })).toHaveCount(0)
  await expect(ellipse.getByRole('button', { name: 'Copy as text' })).toBeVisible()
})
