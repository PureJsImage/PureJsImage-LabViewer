import { readFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { paperPdf } from '../../../packages/imaging/tests/evidence-files.js'
import { grayTiff } from '../../../packages/imaging/tests/open-files.js'
import { registeredReference } from '../../../packages/imaging/tests/registered-reference.js'
import { curveFile } from './support/curve.js'
import { openFiles, selectFiles } from './support/regions.js'
import { centerViewportReadout, panelButton } from './support/workbench.js'

const controls = {
  A: resolve('apps/science/public/registered-control'),
  B: resolve('apps-e2e/science/tests/fixtures/registered-b'),
}
const archive = async (maxWorkingBytes?: number) => ({
  name: 'expected.zip',
  mimeType: 'application/zip',
  buffer: Buffer.from(await registeredReference(controls.A, maxWorkingBytes)),
})
const inputs = (id: keyof typeof controls) =>
  ['map.spd', 'map.spc', 'field.ipr', 'request.json'].map((name) => resolve(controls[id], name))

const upload = async (path: string, name = basename(path)) => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: await readFile(resolve(controls.A, path)),
})

// Keep the canvas center on a whole CSS pixel in browsers that round pointer positions.
test.use({ viewport: { width: 1440, height: 901 } })

async function inspectExample(page: Page): Promise<void> {
  await panelButton(page, 'Examples').click()
  await page
    .getByRole('article', { name: 'Linked EDS counts' })
    .getByRole('button', { name: 'Open example', exact: true })
    .click()
  await page.getByRole('button', { name: 'Check the files' }).click()
  await expect(page.getByRole('region', { name: 'Linked EDS counts', exact: true })).toContainText(
    '4 map pixels',
  )
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await inspectExample(page)
})

for (const [what, file] of [
  ['another image', () => grayTiff(1, 2, 64, 48)],
  ['a paper', () => new File([paperPdf()], 'paper.pdf')],
  ['only spectra', curveFile],
] as const) {
  test(`opens the example while ${what} is open`, async ({ page }) => {
    const opened = file()
    await selectFiles(page, opened)
    await expect(page.locator('.open-file')).toContainText(opened.name)
    await inspectExample(page)
    await expect(page.locator('.open-file')).toContainText('image.gsf')
    await page.getByRole('button', { name: 'Count X-rays' }).click()
    const results = page.getByRole('region', { name: 'Linked EDS results' })
    await expect(results.locator('dd')).toHaveText(['704', '44'])
  })
}

test('shows the EDS card only for an image that can have EDAX files', async ({ page }) => {
  await expect(page.getByRole('region', { name: 'Linked EDS counts', exact: true })).toBeVisible()
  await openFiles(page, grayTiff(1, 2, 64, 48))
  await page.getByRole('tab', { name: 'Analysis' }).click()
  await expect(page.getByRole('region', { name: 'Count particles', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Linked EDS counts', exact: true })).toHaveCount(0)
})

test('links native centers to the viewport and verifies the Node export', async ({
  page,
}, info) => {
  const panel = page.getByRole('region', { name: 'Linked EDS counts', exact: true })
  expect(await centerViewportReadout(page)).toContain('x 5.5 µmy 4.5 µm')
  await expect(page.getByRole('status', { name: 'Workbench status' })).toContainText(
    '1 µm per pixel, from the file',
  )
  await expect(panel).toContainText(
    'Fit error (RMS): 0 px. At points that the fit did not use: 0 px.',
  )
  await panel.getByText('How the image and the map fit').click()
  await expect(panel).toContainText('Y first center 0.000001, step 0.000001 m')
  await expect(panel).toContainText('Energy first center 1, step 0.5 keV')
  await expect(panel).toContainText('-0.5 0 5')
  await panel.getByText('How the image and the map fit').click()
  await panel.getByRole('button', { name: 'Count X-rays' }).click()
  const results = page.getByRole('region', { name: 'Linked EDS results' })
  await expect(results).toContainText('748 counts · 4 pixels')
  await expect(results.locator('dd')).toHaveText(['704', '44'])
  await expect(results.getByRole('img', { name: 'Signal by Energy' })).toBeVisible()
  await results.getByRole('slider', { name: 'Energy' }).press('ArrowRight')
  await expect(results).toContainText('Energy 1.500 keV · Signal 44 counts')
  await expect(results.locator('option')).toHaveText([
    '#7 · (2, 1)',
    '#8 · (3, 1)',
    '#12 · (2, 2)',
    '#13 · (3, 2)',
  ])
  await expect(
    results.getByRole('img', { name: 'Threshold mask on the image' }).locator('rect'),
  ).toHaveCount(16)
  const marker = page.locator('.probe-marker')
  await expect(marker).toHaveCSS('transform', /^matrix/)
  const initial = await marker.boundingBox()
  if (!initial) throw new Error('Missing linked image position')
  await expect(results).toContainText('On the image: 5, 3 px')
  await results.getByLabel('Map pixel').selectOption('13')
  await expect(results).toContainText('On the image: 3, 5 px')
  await expect
    .poll(async () => {
      const next = await marker.boundingBox()
      return !!next && next.x < initial.x && next.y > initial.y
    })
    .toBe(true)

  // This image is grayscale. The saved boundary adds color at its (2, 2) vertex.
  const boundaryVisible = () =>
    page.locator('canvas[aria-label^="Scientific image viewport"]').evaluate((canvas) => {
      if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Missing image canvas')
      const zoom = Number(canvas.dataset['cameraZoom'])
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Missing image context')
      const [r, g, b] = ctx.getImageData(
        Math.round(canvas.width / 2 - 3 * zoom),
        Math.round(canvas.height / 2 - 2 * zoom),
        1,
        1,
      ).data
      return r !== g || g !== b
    })
  await expect.poll(boundaryVisible).toBe(true)
  await results.getByRole('button', { name: 'Hide counts' }).click()
  await expect.poll(boundaryVisible).toBe(false)
  await expect(marker).toHaveCount(0)
  await panel.getByRole('button', { name: 'Show counts' }).click()
  await expect.poll(boundaryVisible).toBe(true)

  const pending = page.waitForEvent('download')
  await results.getByRole('button', { name: 'Save as ZIP' }).click()
  const file = info.outputPath('registered-result.zip')
  await (await pending).saveAs(file)
  const expected = await registeredReference(controls.A)
  expect((await readFile(file)).equals(expected)).toBe(true)
  for (const job of [file, await archive(8 * 1024 * 1024)]) {
    await page.getByLabel('Open saved ZIP').setInputFiles(job)
    await expect(results).toHaveCount(0)
    await panel.getByRole('button', { name: 'Check the files' }).click()
    await panel.getByRole('button', { name: 'Compare with the files' }).click()
    await expect(results).toContainText('The saved counts are the same as in the files.')
    await expect(results.locator('dd')).toHaveText(['704', '44'])
  }
})

test('leads from one step of the counts to the next in a low window', async ({ page }) => {
  // The height that is left in a browser on a small laptop.
  await page.setViewportSize({ width: 1366, height: 640 })
  const panel = page.getByRole('region', { name: 'Linked EDS counts', exact: true })
  await panel.getByLabel('Region to count').scrollIntoViewIfNeeded()
  await page.getByLabel('Choose EDAX files').setInputFiles(inputs('A'))
  await panel.getByRole('button', { name: 'Check the files' }).click()
  // What the files say stands above the next button, and pushes it down.
  const count = panel.getByRole('button', { name: 'Count X-rays' })
  await expect(count).toBeInViewport({ ratio: 1 })
  await count.click()
  await expect(panel).toContainText('748 counts. The Results panel shows them.')

  // The tool is chosen with the same click. Without it a drag would only move the image.
  await panel.getByRole('button', { name: 'Draw a region' }).click()
  await expect(page.getByRole('button', { name: 'Rectangle', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('names the saved counts after the image, and says where such a file opens', async ({
  page,
}, info) => {
  await page.getByRole('button', { name: 'Count X-rays' }).click()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save as ZIP' }).click()
  const download = await pending
  expect(download.suggestedFilename()).toBe('image-eds-counts.zip')
  const file = info.outputPath('image-eds-counts.zip')
  await download.saveAs(file)
  await page.getByLabel('Choose local scientific files').setInputFiles(file)
  await expect(page.getByRole('alert')).toContainText(
    'If it has saved X-ray counts, open the image first. Then choose the ZIP file in Analysis, under Linked EDS counts.',
  )
})

test('accepts a renamed IPR only with its exact archived identity', async ({ page }) => {
  const panel = page.getByRole('region', { name: 'Linked EDS counts', exact: true })
  const renamed = await upload('field.ipr', 'renamed.ipr')
  const files = [await upload('map.spd'), await upload('map.spc'), renamed]
  const inspect = async (job: Awaited<ReturnType<typeof upload>>) => {
    await page.getByLabel('Choose EDAX files').setInputFiles([...files, job])
    await panel.getByRole('button', { name: 'Check the files' }).click()
  }
  await inspect(await upload('request.json'))
  await expect(panel).toContainText('IPR does not match the SPD image reference')
  await inspect(await archive())
  await panel.getByRole('button', { name: 'Compare with the files' }).click()
  const results = page.getByRole('region', { name: 'Linked EDS results' })
  await expect(results).toContainText('The saved counts are the same as in the files.')
  // Change one byte outside the calibration fields.
  renamed.buffer.writeUInt8(renamed.buffer.readUInt8(10) ^ 1, 10)
  await inspect(await archive())
  await expect(panel).toContainText('EDAX image-parameters identity mismatch')
  await expect(results).toHaveCount(0)
})

test('cancels in flight, refuses a swapped map and clears results when the image changes', async ({
  page,
}) => {
  const panel = page.getByRole('region', { name: 'Linked EDS counts', exact: true })
  // Click on the first commit of the busy state, even for the tiny two-bin control.
  await panel.evaluate((inspector) => {
    const observer = new MutationObserver(() => {
      const cancel = [...inspector.querySelectorAll('button')].find(
        (b) => b.textContent === 'Cancel',
      )
      if (cancel) {
        observer.disconnect()
        cancel.click()
      }
    })
    observer.observe(inspector, { childList: true, subtree: true, characterData: true })
  })
  await panel.getByRole('button', { name: 'Count X-rays' }).click()
  await expect(panel).toContainText('Cancelled. Nothing was counted.')
  const files = inputs('A')
  files[0] = resolve(controls.B, 'map.spd')
  await page.getByLabel('Choose EDAX files').setInputFiles(files)
  await panel.getByRole('button', { name: 'Check the files' }).click()
  await expect(panel).toContainText('PAIR_MISMATCH')
  await expect(page.getByRole('button', { name: 'Save as ZIP' })).toHaveCount(0)
  await page.getByLabel('Choose EDAX files').setInputFiles(inputs('A'))
  await panel.getByRole('button', { name: 'Check the files' }).click()
  await panel.getByRole('button', { name: 'Count X-rays' }).click()
  await expect(page.getByRole('button', { name: 'Save as ZIP' })).toBeVisible()
  await page
    .getByLabel('Choose local scientific files')
    .setInputFiles(resolve(controls.B, 'image.gsf'))
  await expect(page.getByRole('button', { name: 'Save as ZIP' })).toHaveCount(0)
  // The opened image shows its Info tab. Before that, the old image is still there.
  await expect(page.getByRole('tab', { name: 'Info' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: 'Analysis' }).click()
  await expect(panel.getByRole('button', { name: 'Check the files' })).toBeDisabled()
  expect(await centerViewportReadout(page)).toContain('x 6.5 µmy 4.5 µm')
  await page.getByLabel('Choose EDAX files').setInputFiles(inputs('B'))
  await panel.getByRole('button', { name: 'Check the files' }).click()
  await panel.getByRole('button', { name: 'Count X-rays' }).click()
  await expect(page.getByRole('region', { name: 'Linked EDS results' }).locator('dd')).toHaveText([
    '708',
    '44',
  ])
})

test('remaps a drawn ROI, discards stale numbers on undo and reuses the ROI on redo', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Draw a region' }).click()
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click()
  const canvas = page.getByRole('img', { name: /Scientific image viewport/ })
  // Fitting the newly opened 10 × 8 surface replaces the initial 1:1 camera.
  await expect
    .poll(async () => Number(await canvas.getAttribute('data-camera-zoom')))
    .toBeGreaterThan(1)
  const box = await canvas.boundingBox()
  if (!box) throw new Error('Missing microscope viewport')
  const zoom = Number(await canvas.getAttribute('data-camera-zoom'))
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x - 2.8 * zoom, y - 1.8 * zoom)
  await page.mouse.down()
  await page.mouse.move(x + 0.8 * zoom, y - 0.1 * zoom)
  await page.mouse.up()
  await page.getByRole('tab', { name: 'Analysis' }).click()
  const roi = page.getByLabel('Region to count')
  await expect(roi).not.toHaveValue('')
  const id = await roi.inputValue()
  const results = page.getByRole('region', { name: 'Linked EDS results' })
  await page.getByRole('button', { name: 'Check the files' }).click()
  await page.getByRole('button', { name: 'Count X-rays' }).click()
  await expect(results.locator('dd')).toHaveText(['252', '17'])
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(roi).toHaveValue('')
  await expect(results).toHaveCount(0)
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(roi).toHaveValue(id)
  await expect(results).toHaveCount(0)

  // Reuse the calibration from a ZIP on the selected ROI without replaying its old result.
  await page
    .getByLabel('Choose EDAX files')
    .setInputFiles([
      await upload('map.spd'),
      await upload('map.spc'),
      await upload('field.ipr', 'renamed.ipr'),
      await archive(),
    ])
  await page.getByRole('button', { name: 'Check the files' }).click()
  await expect(page.getByText('2 map pixels')).toBeVisible()
  await page.getByRole('button', { name: 'Count X-rays' }).click()
  await expect(results.locator('dd')).toHaveText(['252', '17'])
  await expect(results).not.toContainText('The saved counts are the same as in the files.')
  await roi.selectOption('')
  await page.getByRole('button', { name: 'Check the files' }).click()
  await expect(page.getByText('4 map pixels')).toBeVisible()
})
