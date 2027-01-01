import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'
import { grayTiff } from '../../../packages/imaging/tests/open-files.js'
import { draw, onScreen, openFiles } from './support/regions.js'
import { openWorkbench, panelButton, waitForWorkbenchSettled } from './support/workbench.js'

const info = (page: Page) => page.getByTestId('file-info')
const next = (page: Page) => page.getByRole('region', { name: 'What you can do next' })
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })

async function openExample(page: Page, name: string): Promise<void> {
  await panelButton(page, 'Examples').click()
  const gallery = page.getByRole('dialog', { name: /example/iu })
  await gallery.getByRole('searchbox').fill(name)
  await gallery
    .locator('.example-card')
    .filter({ hasText: name })
    .getByRole('button', { name: 'Open example', exact: true })
    .click()
  await expect(gallery).toBeHidden({ timeout: 30_000 })
  await waitForWorkbenchSettled(page)
}

test('says what a cube is, what its axes mean and who made it', async ({ page }) => {
  await openWorkbench(page)
  await openExample(page, 'Titan, seen by ALMA')
  await expect(info(page).getByRole('heading', { level: 2 })).toHaveText(
    'One image at 131 frequencies',
  )
  await expect(info(page)).toContainText('FITS file, 1.4 MB. It needs no other file.')
  const axes = info(page).getByRole('region', { name: 'Axes' })
  await expect(axes.getByRole('row')).toHaveText([
    'AxisLengthStep',
    'X offset51 px0.025″ each',
    'Y offset51 px0.025″ each',
    'Frequency131−244.1 kHz each',
  ])
  await expect(axes).toContainText('349.45587 to 349.42413 GHz.')
  await expect(axes).toContainText('They are not sky coordinates.')
  await expect(axes).toContainText('First row at the top, as in the file.')
  await expect(info(page).getByRole('region', { name: 'Values' })).toContainText('UnitJy/beam')

  const source = info(page).getByRole('region', { name: 'Source' })
  await expect(source.getByRole('link', { name: /Attribution 4\.0/u })).toHaveAttribute(
    'href',
    /creativecommons\.org\/licenses\/by\/4\.0/u,
  )
  await expect(source.getByRole('link', { name: 'Open the page of the data' })).toHaveAttribute(
    'href',
    'https://zenodo.org/records/3965930',
  )
  await expect(source).not.toContainText('ADS/JAO.ALMA')
  await source.getByText('Full credit').click()
  await expect(source).toContainText('ADS/JAO.ALMA#2015.1.01023.S')

  // The names of the header come only when somebody asks.
  await expect(info(page)).not.toContainText('CRPIX1')
  await info(page).getByText('All fields of the file header').click()
  await expect(info(page).locator('.info-fields')).toContainText('CRPIX126')

  // The example opens with a spectrum, so that step is not there twice.
  await expect(next(page).getByRole('button')).toHaveText(['Measure a region'])
  await page.getByRole('button', { name: 'Close spectrum' }).click()
  await expect(next(page).getByRole('button')).toHaveText(['Read a spectrum', 'Measure a region'])
  await next(page).getByRole('button', { name: 'Read a spectrum' }).click()
  await expect(page.getByRole('region', { name: 'Spectrum', exact: true })).toContainText(
    'Spectrum of pixel 25, 25',
  )
  await expect(next(page).getByRole('button')).toHaveText(['Measure a region'])
  await next(page).getByRole('button', { name: 'Measure a region' }).click()
  await expect(tab(page, 'Measure')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('button', { name: 'Rectangle' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.locator('.scientific-viewport canvas')).toBeFocused()
})

test('shows a map with longitude across, and says what its coordinates are', async ({ page }) => {
  await openWorkbench(page)
  const name = 'lat-lon.nc'
  const map = await readFile(resolve('packages/imaging/tests/fixtures', name))
  await openFiles(page, new File([new Uint8Array(map)], name))
  // The file stores 4 rows of 6 samples, from 200 K in steps of 10 K.
  const [place] = await onScreen(page, [5.5, 1.5])
  await page.mouse.move(place?.x ?? 0, place?.y ?? 0)
  await expect(page.getByTestId('pointer-readout')).toContainText('310 K')
  const size = 'One pixel: 15′ across, 30′ down'
  await expect(page.getByRole('status', { name: 'Workbench status' })).toContainText(size)
  await expect(info(page)).toContainText(`${size}from the file. Lengths stay in pixels.`)
  await tab(page, 'Measure').click()
  await expect(page.getByRole('region', { name: 'Pixel size' })).toContainText(
    `${size}, from the file. Lengths are in pixels.`,
  )
})

test('takes the pixel size of a person, and keeps a print resolution apart', async ({ page }) => {
  await openWorkbench(page)
  await openFiles(page, grayTiff(271, 2))
  const values = info(page).getByRole('region', { name: 'Values' })
  await expect(values).toContainText(
    'Pixel sizenot foundPrint resolution 271 dpi. That is the size on paper.',
  )
  await expect(info(page).getByRole('region', { name: 'Source' })).toHaveCount(0)
  await next(page).getByRole('button', { name: 'Set pixel size…' }).click()
  await expect(tab(page, 'Measure')).toHaveAttribute('aria-selected', 'true')
  const form = page.getByRole('form', { name: 'Pixel size' })
  await expect(form.getByLabel('Across')).toBeFocused()
  await form.getByLabel('Across').fill('20')
  await form.getByLabel('Down').fill('20')
  await form.getByLabel('Unit').fill('nm')
  await form.getByRole('button', { name: 'Set pixel size', exact: true }).click()
  await tab(page, 'Info').click()
  await expect(values).toContainText('Pixel size20 nm per pixelset by you')
  await expect(next(page).getByRole('button')).toHaveText(['Measure a region'])
})

test('names the channels of a color picture, and none for a gray one', async ({ page }) => {
  await openWorkbench(page)
  const open = async (name: string): Promise<void> => {
    await page
      .getByLabel('Choose local scientific files')
      .setInputFiles(`apps/science/public/examples/real/${name}`)
    await expect(page.getByRole('banner')).toContainText(name)
    await waitForWorkbenchSettled(page)
  }
  await open('e-coli-sem.jpg')
  const row = page.getByRole('region', { name: 'Dataset navigation' })
  const channel = row.getByRole('combobox', { name: 'Channel' })
  await expect(row).toContainText('Channel')
  await expect(channel.locator('option')).toHaveText(['Red', 'Green', 'Blue'])
  // It is a small list and no bar across the whole image.
  expect((await channel.boundingBox())?.width).toBeLessThan(120)
  await tab(page, 'Display').click()
  await expect(page.getByRole('region', { name: 'Inspector' }).getByLabel('Channel')).toBeVisible()
  await draw(page, 'Rectangle', [100, 100], [200, 180])
  await expect(page.getByTestId('roi-inspector')).toContainText('Channel: Red.')

  // The library reads a gray JPEG as three equal channels. The file has only one.
  await open('hhv6-em.jpg')
  await expect(row).toHaveCount(0)
  await tab(page, 'Display').click()
  await expect(
    page.getByRole('region', { name: 'Inspector' }).getByLabel('Display range'),
  ).toBeVisible()
  await expect(page.getByRole('region', { name: 'Inspector' }).getByLabel('Channel')).toHaveCount(0)
  await draw(page, 'Rectangle', [100, 100], [200, 180])
  await expect(page.getByTestId('roi-inspector')).toContainText('Mean')
  await expect(page.getByTestId('roi-inspector')).not.toContainText('Channel')
})

test('has a title in every panel, and no step left out between titles', async ({ page }) => {
  await openWorkbench(page)
  await openExample(page, 'Titan, seen by ALMA')
  // Places and steps that a screen reader jumps to.
  const check = async (): Promise<void> => {
    const { violations } = await new AxeBuilder({ page })
      .withRules(['heading-order', 'region', 'empty-heading'])
      .analyze()
    expect(violations.map(({ id, nodes }) => [id, nodes.map(({ target }) => target)])).toEqual([])
  }
  await panelButton(page, 'Results').click()
  await check()
  for (const name of ['Display', 'Measure', 'Analysis']) {
    await tab(page, name).click()
    await expect(
      page.getByRole('region', { name: 'Inspector' }).getByRole('heading', { level: 2, name }),
    ).toHaveCount(1)
    await check()
  }
  await page.getByRole('tab', { name: 'Steps' }).click()
  await check()
})
