import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { gsfFile, paperPdf } from '../../../packages/imaging/tests/evidence-files.js'
import { fitsWithTwoSteps } from './support/fits.js'
import { onScreen, openFiles, selectFiles } from './support/regions.js'
import { openWorkbench, waitForWorkbenchSettled } from './support/workbench.js'

const titan = join(
  import.meta.dirname,
  '../../../apps/science/public/examples/corpus/titan-ch3cn.fits',
)

const planes = (page: Page) => page.getByRole('region', { name: 'Dataset navigation' })
const spectrum = (page: Page) => page.getByRole('region', { name: 'Spectrum', exact: true })

async function clickPixel(page: Page, x: number, y: number): Promise<void> {
  const [spot] = await onScreen(page, [x + 0.5, y + 0.5])
  if (spot === undefined) throw new Error('The image has no place')
  await page.mouse.click(spot.x, spot.y)
}

test('shows the planes of a cube as the file counts them', async ({ page }) => {
  await openWorkbench(page)
  await openFiles(page, new File([new Uint8Array(await readFile(titan))], 'titan.fits'))
  await expect(planes(page)).toContainText('1 of 131, 349.45587 GHz')
  await expect(planes(page)).not.toContainText('000 Hz')
  const slider = planes(page).getByRole('slider', { name: 'Frequency' })
  await slider.fill('10')
  await expect(planes(page)).toContainText('10 of 131, 349.45368 GHz')
  await expect(slider).toHaveAttribute('aria-valuetext', '10 of 131, 349.45368 GHz')
  await planes(page).getByRole('button', { name: 'Next frequency' }).click()
  await expect(planes(page)).toContainText('11 of 131, 349.45343 GHz')

  // The speed is written in full.
  const speed = planes(page).getByRole('combobox', { name: 'Planes per second' })
  const room = await speed.evaluate((select: HTMLSelectElement) => {
    const probe = document.createElement('span')
    probe.style.font = getComputedStyle(select).font
    probe.textContent = select.selectedOptions[0]?.textContent ?? ''
    document.body.append(probe)
    const needed = probe.getBoundingClientRect().width
    probe.remove()
    return select.clientWidth - needed
  })
  expect(room).toBeGreaterThan(12)
})

test('moves through a cube with the spectrum of a pixel', async ({ page }) => {
  await openWorkbench(page)
  await openFiles(page, new File([new Uint8Array(await readFile(titan))], 'titan.fits'))
  await planes(page).getByRole('button', { name: 'Read a spectrum' }).click()
  const panel = spectrum(page)
  await expect(panel.getByRole('heading')).toHaveText('Spectrum of pixel 25, 25')
  await expect(panel.getByRole('img')).toBeVisible()
  // The planes are in the head of the spectrum now, and nowhere else.
  await expect(planes(page).getByRole('button', { name: 'Next frequency' })).toHaveCount(1)

  await clickPixel(page, 24, 38)
  await expect(panel.getByRole('heading')).toHaveText('Spectrum of pixel 24, 38')
  await panel.getByRole('button', { name: 'Peak' }).click()
  await expect(panel).toContainText('10 of 131, 349.45368 GHz')
  await expect(panel).toContainText('0.4571 Jy/beam')
  const across = panel.locator('.spectrum-chart__across span')
  await expect(across.first()).toHaveText('349.4559')
  await expect(across.last()).toHaveText('349.4241 GHz')
  await expect(panel.locator('.spectrum-chart__up')).toHaveText(['0', '0.2', '0.4'])

  // The curve is the slider of the planes.
  const curve = panel.getByRole('slider', { name: 'Frequency' })
  await expect(curve).toHaveValue('10')
  await curve.press('ArrowRight')
  await expect(panel).toContainText('11 of 131, 349.45343 GHz')
  await waitForWorkbenchSettled(page)
  const box = await panel.locator('.spectrum-chart__area').boundingBox()
  if (box === null) throw new Error('The chart has no place')
  await page.mouse.click(box.x + box.width - 1, box.y + box.height / 2)
  await expect(panel).toContainText('131 of 131, 349.42413 GHz')
  await expect(curve).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(panel).toContainText('130 of 131, 349.42438 GHz')
  await waitForWorkbenchSettled(page)
  const canvas = page.getByRole('img', { name: /Scientific image viewport/u })
  await expect(canvas).toBeVisible()

  await panel.getByRole('button', { name: 'Close spectrum' }).click()
  await expect(panel).toHaveCount(0)
  await expect(planes(page)).toContainText('130 of 131, 349.42438 GHz')
})

test('moves along the axis of the open spectrum with the keys', async ({ page }) => {
  await openWorkbench(page)
  await openFiles(page, new File([new Uint8Array(fitsWithTwoSteps())], 'steps.fits'))
  const image = page.getByRole('img', { name: /Scientific image viewport/u })
  await image.press(']')
  await expect(planes(page)).toContainText('2 of 3')
  await planes(page).getByRole('button', { name: 'Read a spectrum' }).click()
  await expect(spectrum(page)).toContainText('1 of 4')
  await image.press(']')
  await expect(spectrum(page)).toContainText('2 of 4')
  await expect(planes(page)).toContainText('2 of 3')
  await image.press('s')
  await expect(spectrum(page)).toHaveCount(0)
})

test('compares two pixels and hands one over to Measure', async ({ page }) => {
  await openWorkbench(page)
  await openFiles(page, new File([new Uint8Array(await readFile(titan))], 'titan.fits'))
  await planes(page).getByRole('slider', { name: 'Frequency' }).fill('10')
  await waitForWorkbenchSettled(page)
  await clickPixel(page, 24, 38)
  const panel = spectrum(page)
  await expect(panel).toContainText('0.4571 Jy/beam')
  await panel.getByRole('button', { name: 'Keep to compare' }).click()
  await expect(panel).toContainText('Click another pixel to compare its spectrum.')
  await clickPixel(page, 24, 24)
  await expect(panel).toContainText('Kept 24, 380.4571 Jy/beam')
  await expect(panel).toContainText(/Pixel 24, 240\.\d+ Jy\/beam/u)
  await expect(panel).toContainText(/Difference−0\.\d+ Jy\/beam/u)
  await expect(panel.locator('.spectrum-chart path')).toHaveCount(2)
  await panel.getByRole('button', { name: 'Stop comparing' }).click()
  await expect(panel.locator('.spectrum-chart path')).toHaveCount(1)

  await clickPixel(page, 24, 38)
  await expect(panel.getByRole('heading')).toHaveText('Spectrum of pixel 24, 38')
  await panel.getByRole('button', { name: 'Cite' }).click()
  await expect(page.getByRole('tab', { name: 'Measure' })).toHaveAttribute('aria-selected', 'true')
  const point = page.getByRole('region', { name: 'Point 1', exact: true })
  await expect(point).toContainText('0.4571 Jy/beam')
  // The same pixel again uses the same point.
  await panel.getByRole('button', { name: 'Cite' }).click()
  await expect(page.getByRole('region', { name: 'Point 2', exact: true })).toHaveCount(0)
})

/** 512 numbers in one row, as NumPy saves them: the square of their place. */
function curveFile(): File {
  const header = "{'descr': '<f4', 'fortran_order': False, 'shape': (512,), }".padEnd(117)
  return new File(
    [
      new Uint8Array([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 1, 0, 118, 0]),
      `${header}\n`,
      Float32Array.from({ length: 512 }, (_, at) => at * at),
    ],
    'profile.npy',
  )
}

test('shows a curve without an image in the image area, and one file at a time', async ({
  page,
}) => {
  await openWorkbench(page)
  await selectFiles(page, curveFile())
  const info = page.getByTestId('file-info')
  await expect(info).toContainText('One curve with 512 values')
  await expect(info).toContainText('The Lab shows it as a graph.')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const chart = spectrum(page).getByRole('img')
  const stage = await page.locator('.viewport-stage').boundingBox()
  const box = await chart.boundingBox()
  expect(box?.height).toBeGreaterThan((stage?.height ?? 0) * 0.7)
  await spectrum(page).getByRole('slider').fill('11')
  await expect(spectrum(page)).toContainText('11 of 512')
  await expect(spectrum(page).locator('.spectrum-head__value')).toHaveText('100')

  // An image takes the place of the curve, a curve the place of a paper, and a paper that of both.
  await openFiles(page, new File([gsfFile()], 'image.gsf'))
  await expect(page.locator('.scientific-viewport canvas')).toBeVisible()
  await expect(spectrum(page)).toHaveCount(0)
  await selectFiles(page, new File([paperPdf()], 'paper.pdf'))
  await expect(page.locator('.page-strip')).toBeVisible()
  await selectFiles(page, curveFile())
  await expect(spectrum(page)).toBeVisible()
  await expect(page.locator('.page-strip')).toHaveCount(0)
  await selectFiles(page, new File([paperPdf()], 'paper.pdf'))
  await expect(page.locator('.page-strip')).toBeVisible()
  await expect(spectrum(page)).toHaveCount(0)
  await expect(page.getByRole('banner')).toContainText('paper.pdf')
})
