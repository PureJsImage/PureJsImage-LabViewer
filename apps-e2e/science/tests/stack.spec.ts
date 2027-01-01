import { readFile, writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { fitsCube } from '../../../packages/imaging/tests/evidence-files.js'
import { fitsWithTwoImages } from './support/fits.js'
import { held, holdNext, keepAnswersBack, release } from './support/late-answers.js'
import { openFiles } from './support/regions.js'
import {
  openWorkbench,
  pointerReadout,
  saveProject,
  waitForWorkbenchSettled,
} from './support/workbench.js'

// A 3 × 2 Raman map in X-fast acquisition order. Each point holds a full
// spectrum with deliberately uneven shifts and a distinct intensity offset.
function ramanMap(bands: number) {
  const block = (name: string, size: number) => {
    const bytes = Buffer.alloc(size)
    bytes.write(name)
    bytes.writeBigUInt64LE(BigInt(size), 8)
    return bytes
  }
  const header = block('WDF1', 512)
  header.writeUInt32LE(1, 4)
  header.writeUInt32LE(bands, 60)
  header.writeBigUInt64LE(6n, 64)
  header.writeBigUInt64LE(6n, 72)
  header.writeUInt32LE(1, 84)
  header.writeUInt32LE(bands, 88)
  header.writeUInt32LE(2, 92)
  header.writeUInt32LE(3, 132)
  header.writeUInt32LE(6, 152)
  const intensities = block('DATA', 16 + 24 * bands)
  const shifts = block('XLST', 24 + 4 * bands)
  shifts.writeUInt32LE(1, 16)
  shifts.writeUInt32LE(1, 20)
  for (let i = 0; i < bands; i++) shifts.writeFloatLE(500 + i * 2 + (i % 2), 24 + 4 * i)
  const origins = block('ORGN', 164)
  origins.writeUInt32LE(2, 16)
  origins.writeUInt32LE(3, 20)
  origins.writeUInt32LE(5, 24)
  origins.writeUInt32LE(4, 92)
  origins.writeUInt32LE(5, 96)
  for (let pixel = 0; pixel < 6; pixel++) {
    origins.writeDoubleLE(pixel % 3, 44 + pixel * 8)
    origins.writeDoubleLE(Math.floor(pixel / 3), 116 + pixel * 8)
    for (let i = 0; i < bands; i++)
      intensities.writeFloatLE(1 + pixel + 10 * i, 16 + 4 * (pixel * bands + i))
  }
  const map = block('WMAP', 64)
  map.writeFloatLE(1, 36)
  map.writeFloatLE(1, 40)
  map.writeUInt32LE(3, 48)
  map.writeUInt32LE(2, 52)
  map.writeUInt32LE(1, 56)
  return Buffer.concat([header, intensities, shifts, origins, map])
}

test('scrubs a Raman stack, inspects a calibrated pixel and rebinds the saved selection', async ({
  page,
}, info) => {
  await openWorkbench(page)
  const file = info.outputPath('map.wdf')
  await writeFile(file, ramanMap(4))
  await page.getByLabel('Choose local scientific files').setInputFiles(file)
  const stack = page.getByRole('region', { name: 'Dataset navigation' })
  const slice = stack.getByRole('slider')
  await expect(slice).toHaveValue('1')
  await waitForWorkbenchSettled(page)
  const canvas = page.getByRole('img', { name: /Scientific image viewport/ })
  await stack.getByRole('button', { name: 'Play' }).click()
  await expect(slice).not.toHaveValue('1')
  await stack.getByRole('button', { name: 'Stop' }).click()
  await slice.press('Home')
  await slice.press('ArrowRight')
  await expect(slice).toHaveValue('2')
  await waitForWorkbenchSettled(page)
  const box = await canvas.boundingBox()
  if (!box) throw Error('No image')
  const zoom = Number(await canvas.getAttribute('data-camera-zoom'))
  await canvas.click({ position: { x: box.width / 2 + zoom, y: box.height / 2 + zoom / 2 } })
  const panel = page.getByRole('region', { name: 'Spectrum', exact: true })
  await expect(panel).toContainText('Spectrum of pixel 2, 1')
  await expect(panel).toContainText('2 of 4, 503.0 cm⁻¹')
  await expect(panel).toContainText('16 counts')
  // The curve is the slider of the planes now.
  await expect(slice).toHaveCount(1)
  await panel.getByRole('slider').press('ArrowRight')
  await expect(panel).toContainText('3 of 4, 504.0 cm⁻¹')
  await expect(panel).toContainText('26 counts')
  await expect(slice).toHaveValue('3')
  await waitForWorkbenchSettled(page)
  await saveProject(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: /^This project needs / }).first()).toBeVisible()
  await page.getByLabel('Rebind local source files').setInputFiles(file)
  await expect(slice).toHaveValue('3')
  await expect(panel).toContainText('Spectrum of pixel 2, 1')
  await expect(panel).toContainText('3 of 4, 504.0 cm⁻¹')
  await expect(panel).toContainText('26 counts')
  await panel.getByRole('slider').press('ArrowRight')
  await expect(panel).toContainText('4 of 4, 507.0 cm⁻¹')
  await expect(panel).toContainText('36 counts')
  await panel.getByRole('button', { name: 'Close spectrum' }).click()
  await expect(panel).toHaveCount(0)
  await expect(slice).toHaveValue('4')
})

test('compares pinned Raman samples, exports aligned values and restores both positions', async ({
  page,
}, info) => {
  await openWorkbench(page)
  const file = info.outputPath('comparison.wdf')
  await writeFile(file, ramanMap(4))
  await page.getByLabel('Choose local scientific files').setInputFiles(file)
  await page
    .getByRole('region', { name: 'Dataset navigation' })
    .getByRole('button', { name: 'Read a spectrum' })
    .click()
  const panel = page.getByRole('region', { name: 'Spectrum', exact: true })
  const canvas = page.locator('.scientific-viewport canvas')
  await expect(panel).toContainText('5 counts')
  await panel.getByRole('button', { name: 'Peak' }).click()
  await expect(panel).toContainText('4 of 4, 507.0 cm⁻¹')
  await panel.getByRole('button', { name: 'Keep to compare' }).click()
  await expect(panel).toContainText('Click another pixel to compare its spectrum.')
  await canvas.press('Shift+ArrowUp')
  await expect(panel).toContainText('Spectrum of pixel 1, 0')
  await expect(panel).toContainText('Pixel 1, 032 counts')
  await expect(panel).toContainText('Kept 1, 135 counts')
  await expect(panel).toContainText('Difference−3 counts')
  await expect(panel.locator('.spectrum-chart path')).toHaveCount(2)
  const downloading = page.waitForEvent('download')
  await panel.getByRole('button', { name: 'CSV' }).click()
  expect((await downloading).suggestedFilename()).toMatch(/-spectrum\.csv$/u)
  const csv = await readFile(await (await downloading).path(), 'utf8')
  const [header, ...rows] = csv.trim().split(/\r?\n/)
  expect(header).toContain('x=1 y=0')
  expect(header).toContain('x=1 y=1')
  // The same word as on the screen.
  expect(header).toContain('Current minus kept [counts]')
  expect(header).toContain('cm⁻¹')
  expect(rows).toEqual(['0,500,2,5,-3', '1,503,12,15,-3', '2,504,22,25,-3', '3,507,32,35,-3'])
  await saveProject(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: /^This project needs / }).first()).toBeVisible()
  await page.getByLabel('Rebind local source files').setInputFiles(file)
  await expect(panel).toContainText('Difference−3 counts')
  await expect(panel).toContainText('Kept 1, 135 counts')
  await panel.getByRole('button', { name: 'Stop comparing' }).click()
  await expect(panel.locator('.spectrum-chart path')).toHaveCount(1)
  await expect(panel).not.toContainText('Kept')
})

test('switches FITS images and restores the chosen extension', async ({ page }, info) => {
  await openWorkbench(page)
  const file = info.outputPath('two.fits')
  await writeFile(file, fitsWithTwoImages())
  await page.getByLabel('Choose local scientific files').setInputFiles(file)
  const pick = page.getByRole('combobox', { name: 'Image dataset' })
  await expect(pick).toHaveValue('hdu-0')
  await pick.selectOption('hdu-1')
  await expect(pick).toHaveValue('hdu-1')
  await waitForWorkbenchSettled(page)
  const canvas = page.locator('.scientific-viewport canvas')
  await canvas.hover()
  await expect(pointerReadout(page)).toHaveText(/Value 83$/u)
  await saveProject(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: /^This project needs / }).first()).toBeVisible()
  await page.getByLabel('Rebind local source files').setInputFiles(file)
  await expect(pick).toHaveValue('hdu-1')
  await pick.selectOption('hdu-0')
  await expect(pick).toHaveValue('hdu-0')
  await waitForWorkbenchSettled(page)
  await canvas.hover()
  await expect(pointerReadout(page)).toHaveText(/Value 17$/u)
})

test('keeps time, channel and depth selections independent', async ({ page }) => {
  await openWorkbench(page)
  const header = Buffer.from(
    'NRRD0005\ntype: uint8\ndimension: 5\nsizes: 12 8 3 4 2\nkinds: space space space time list\nlabels: "X" "Y" "Depth" "Time" "Channel"\nencoding: raw\n\n',
  )
  const planes = Buffer.from(
    Array.from({ length: 12 * 8 * 3 * 4 * 2 }, (_, i) => Math.floor(i / 96)),
  )
  await page.getByLabel('Choose local scientific files').setInputFiles({
    name: 'stack.nrrd',
    mimeType: 'application/octet-stream',
    buffer: Buffer.concat([header, planes]),
  })
  const stack = page.getByRole('region', { name: 'Dataset navigation' })
  const axis = stack.getByRole('combobox', { name: 'Stack axis' })
  const slice = stack.getByRole('slider')
  await expect(slice).toHaveAttribute('max', '3')
  await slice.press('End')
  await expect(slice).toHaveValue('3')
  await axis.selectOption('axis3')
  await expect(slice).toHaveAttribute('max', '4')
  await slice.press('End')
  await expect(slice).toHaveValue('4')
  await axis.selectOption('axis4')
  await expect(slice).toHaveAttribute('max', '2')
  await stack.getByRole('button', { name: 'Next plane' }).click()
  await expect(slice).toHaveValue('2')
  await waitForWorkbenchSettled(page)
  await page.locator('.scientific-viewport canvas').hover()
  await expect(pointerReadout(page)).toHaveText(/Value 23$/u)
  await axis.selectOption('axis2')
  await expect(slice).toHaveValue('3')
  await axis.selectOption('axis3')
  await expect(slice).toHaveValue('4')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('keeps the zoom on the screen while the planes change', async ({ page }) => {
  await openWorkbench(page)
  await openFiles(page, new File([fitsCube()], 'cube.fits'))
  const zoom = page.getByTestId('zoom')
  await expect(zoom).toHaveText(/^\d{3,4}\u00a0%$/u)
  const fitted = await zoom.textContent()
  expect(fitted).not.toBe('100\u00a0%')
  await zoom.evaluate((element) => {
    const seen = new Set<string>()
    Reflect.set(window, 'zoomSeen', seen)
    new MutationObserver(() => seen.add(element.textContent ?? '')).observe(element, {
      childList: true,
    })
  })
  const slider = page.getByRole('region', { name: 'Dataset navigation' }).getByRole('slider')
  for (const plane of ['2', '3', '4']) {
    await slider.press('ArrowRight')
    await expect(slider).toHaveValue(plane)
    await waitForWorkbenchSettled(page)
  }
  expect(await page.evaluate(() => [...(Reflect.get(window, 'zoomSeen') as Set<string>)])).toEqual([
    fitted,
  ])
})

test('does not say that an image is drawn before it is', async ({ page }) => {
  await page.addInitScript(() => {
    const seen: (string | null | undefined)[] = []
    Reflect.set(window, 'saidAtFirst', seen)
    new MutationObserver((changes) => {
      for (const { addedNodes } of changes)
        for (const node of addedNodes) {
          const canvas = node instanceof Element ? node.querySelector('canvas[role="img"]') : null
          if (canvas)
            seen.push(canvas.closest('[data-render-settled]')?.getAttribute('data-render-settled'))
        }
    }).observe(document, { childList: true, subtree: true })
  })
  await openWorkbench(page)
  await openFiles(page, new File([fitsCube()], 'cube.fits'))
  expect(await page.evaluate(() => Reflect.get(window, 'saidAtFirst'))).toEqual(['false'])
})

test('the curve follows when one quick step comes before the answer to the last one', async ({
  page,
}) => {
  await keepAnswersBack(page)
  await openWorkbench(page)
  await page.getByLabel('Choose local scientific files').setInputFiles({
    name: 'long.wdf',
    mimeType: 'application/octet-stream',
    buffer: ramanMap(4100),
  })
  const navigation = page.getByRole('region', { name: 'Dataset navigation' })
  await navigation.getByRole('button', { name: 'Read a spectrum' }).click()
  const panel = page.getByRole('region', { name: 'Spectrum', exact: true })
  const plane = navigation.getByRole('slider')
  await panel.getByRole('button', { name: 'Next samples' }).click()
  await expect(panel).toContainText('4097 to 4100 of 4100')
  await expect(plane).toHaveValue('1')

  await holdNext(page, 'plane.set')
  await panel.getByRole('button', { name: 'Page peak' }).click()
  await expect(plane).toHaveValue('4100')
  await expect.poll(() => held(page)).toBe(1)
  await plane.press('Home')
  await expect(panel).toContainText('1 to 4096 of 4100')
  await expect(panel).toContainText('5 counts')
  await release(page)
  await expect(plane).toHaveValue('1')
  await expect(panel).toContainText('1 to 4096 of 4100')
})

test('pages through long spectra while keeping the current plane', async ({ page }) => {
  await openWorkbench(page)
  await page.getByLabel('Choose local scientific files').setInputFiles({
    name: 'long.wdf',
    mimeType: 'application/octet-stream',
    buffer: ramanMap(4100),
  })
  await page
    .getByRole('region', { name: 'Dataset navigation' })
    .getByRole('button', { name: 'Read a spectrum' })
    .click()
  const panel = page.getByRole('region', { name: 'Spectrum', exact: true })
  await panel.getByRole('button', { name: 'Next samples' }).click()
  const plane = page.getByRole('region', { name: 'Dataset navigation' }).getByRole('slider')
  await expect(panel).toContainText('4097 to 4100 of 4100')
  await expect(panel.locator('.spectrum-chart__across span').first()).toHaveText('8692.0')
  await expect(plane).toHaveValue('1')
  const downloading = page.waitForEvent('download')
  await panel.getByRole('button', { name: 'CSV' }).click()
  const csv = await readFile(await (await downloading).path(), 'utf8')
  const lines = csv.trim().split(/\r?\n/)
  expect(lines).toHaveLength(4101)
  expect(lines[1]).toBe('0,500,5')
  expect(lines.at(-1)).toBe('4099,8699,40995')
  await panel.getByRole('button', { name: 'Previous samples' }).click()
  await expect(panel).toContainText('1 of 4100, 500.0 cm⁻¹')
  await expect(panel).toContainText('5 counts')
  await expect(plane).toHaveValue('1')
  // A step to a plane of the other page shows that page.
  await panel.getByRole('button', { name: 'Next samples' }).click()
  await panel.getByRole('button', { name: 'Page peak' }).click()
  await expect(panel).toContainText('4100 of 4100, 8699.0 cm⁻¹')
  await expect(panel).toContainText('40 995 counts')
  await plane.press('Home')
  await expect(panel).toContainText('1 to 4096 of 4100')
  await expect(panel).toContainText('1 of 4100, 500.0 cm⁻¹')
})
