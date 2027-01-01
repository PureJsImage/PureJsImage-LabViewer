import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import {
  centerViewportReadout,
  openSample,
  openWorkbench,
  panelButton,
  pointerReadout,
  waitForWorkbenchSettled,
} from './support/workbench.js'

test('reviews a local scan before opening the selected image', async ({ page }) => {
  await openWorkbench(page)
  await panelButton(page, 'Files').click()
  await page.getByText('Supported formats (140)').click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /Review a scan inventory/ }).press('Enter')
  await (await chooser).setFiles(resolve('packages/imaging/tests/fixtures/scan-control.json'))
  const dialog = page.getByRole('dialog', { name: 'Review scan inventory' })
  await expect(dialog.getByRole('button', { name: /image.gsf/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  const files = page.waitForEvent('filechooser')
  await dialog.getByRole('button', { name: 'Choose files and open' }).press('Enter')
  await (await files).setFiles(resolve('apps/science/public/registered-control/image.gsf'))
  await expect(dialog).toHaveCount(0)
  await waitForWorkbenchSettled(page)
  await expect(page.getByTestId('file-info')).toContainText('X10 px1 µm eachY8 px1 µm each')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('searches the reader catalog and opens a Zarr folder with nested chunks', async ({
  page,
}, info) => {
  const directory = info.outputPath('sample.zarr')
  await mkdir(join(directory, 'c', '0'), { recursive: true })
  await writeFile(
    join(directory, 'zarr.json'),
    JSON.stringify({
      zarr_format: 3,
      node_type: 'array',
      shape: [3, 3],
      data_type: 'uint16',
      chunk_grid: { name: 'regular', configuration: { chunk_shape: [3, 3] } },
      chunk_key_encoding: { name: 'default', configuration: { separator: '/' } },
      fill_value: 999,
      codecs: [{ name: 'bytes', configuration: { endian: 'little' } }],
      attributes: { long_name: 'Signal' },
    }),
  )
  await writeFile(
    join(directory, 'c', '0', '0'),
    Uint8Array.of(1, 0, 2, 0, 3, 0, 4, 0, 5, 0, 6, 0, 7, 0, 8, 0, 9, 0),
  )
  await openWorkbench(page)
  await panelButton(page, 'Files').click()
  await page.getByText('Supported formats (140)').click()
  const search = page.getByRole('searchbox', { name: 'Search readers' })
  await search.fill('.zarr')
  await expect(page.getByLabel('Array path')).toHaveValue('SKY')
  await expect(page.getByText('Gwyddion Simple Field')).toHaveCount(0)
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open folder as Zarr', exact: true }).click()
  await (await chooser).setFiles(directory)
  await expect(page.getByRole('img', { name: /Scientific image viewport/u })).toBeVisible()
  await waitForWorkbenchSettled(page)
  await expect(page.getByTestId('file-info')).toContainText('Zarr')
  // This array has no spatial calibration. Match its exact pixel and source value.
  await page.getByRole('img', { name: /Scientific image viewport/u }).hover()
  await expect(pointerReadout(page)).toHaveText('Pixel 1, 1Value 5')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('opens a named reader with an extensionless file and shows calibrated EMSA data', async ({
  page,
}) => {
  await openWorkbench(page)
  await openSample(page)
  const before = await centerViewportReadout(page)
  await panelButton(page, 'Files').click()
  await page.getByText('Supported formats (140)').click()
  await page.getByRole('searchbox', { name: 'Search readers' }).fill('emsa')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open files as EMSA/MAS spectrum' }).press('Enter')
  await (await chooser).setFiles({
    name: 'trace',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(`#FORMAT      : EMSA/MAS Spectral Data File
#VERSION     : 1.0
#TITLE       : Electron spectrum
#NPOINTS     : 4
#NCOLUMNS    : 1
#XUNITS      : eV
#YUNITS      : counts
#DATATYPE    : Y
#XPERCHAN    : 0.5
#OFFSET      : 12
#SPECTRUM    : Spectral Data Starts Here
1, 2, 3, 4
#ENDOFDATA   : End of Data
`),
  })
  const spectrum = page.getByRole('region', { name: 'Spectrum', exact: true })
  await expect(spectrum.getByRole('heading')).toHaveText('Electron spectrum')
  await expect(spectrum).toContainText('1 of 4, 12.00 eV')
  await spectrum.getByRole('slider').press('ArrowRight')
  await expect(spectrum).toContainText('2 of 4, 12.50 eV')
  await expect(spectrum.locator('.spectrum-head__value')).toHaveText('2 counts')
  await spectrum.getByRole('button', { name: 'Close spectrum' }).click()
  await expect(spectrum).toHaveCount(0)
  expect(await centerViewportReadout(page)).toBe(before)
  await expect(page.getByRole('alert')).toHaveCount(0)
})
