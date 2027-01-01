import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { expect, type Page, test } from '@playwright/test'
import {
  centerViewportReadout,
  openSample,
  openWorkbench,
  panelButton,
  pointerReadout,
  waitForWorkbenchSettled,
} from './support/workbench.js'

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

async function openStack(page: Page, planes: readonly Buffer[]) {
  const header = Buffer.from(`NRRD0005
type: uint8
dimension: 3
sizes: 128 96 ${planes.length}
kinds: space space space
labels: "X" "Y" "Depth"
encoding: raw

`)
  await page.getByLabel('Choose local scientific files').setInputFiles({
    name: 'planes.nrrd',
    mimeType: 'application/octet-stream',
    buffer: Buffer.concat([header, ...planes]),
  })
  await expect(page.getByRole('region', { name: 'Dataset navigation' })).toBeVisible()
  await waitForWorkbenchSettled(page)
}
async function measure(page: Page) {
  await openStack(
    page,
    [11, 117, 221].map((n) => Buffer.alloc(128 * 96, n)),
  )
  await page.getByRole('tab', { name: 'Measure' }).click()
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click()
  const box = await page.locator('.scientific-viewport canvas').boundingBox()
  if (!box) throw Error('Missing viewport')
  await page.mouse.move(box.x + box.width * 0.44, box.y + box.height * 0.44)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6)
  await page.mouse.up()
  await expect(number(page)).toHaveText('Mean 11')
}
const number = (page: Page) => page.getByTestId('region-number')

async function download(page: Page, name: string, role: 'button' | 'menuitem' = 'button') {
  const promise = page.waitForEvent('download', { timeout: 6000 })
  await page.getByRole(role, { name, exact: true }).click()
  return readFile(await (await promise).path(), 'utf8')
}

test('exports all numbers of a region as CSV', async ({ page }) => {
  await measure(page)
  const csv = await download(page, 'Save numbers as CSV')
  const [header, data] = csv.trim().split('\n')
  const values = data?.split(',') ?? []
  const names = header?.split(',') ?? []
  expect(names.length).toBe(values.length)
  const row = Object.fromEntries(names.map((name, i) => [name, values[i]]))
  expect(row).toMatchObject({
    Region: 'Rectangle 1',
    'Mean or value': '11',
    Minimum: '11',
    Maximum: '11',
    'Standard deviation': '0',
    Missing: '0',
  })
  expect(Number(row['Samples'])).toBe(Number(row['Width (px)']) * Number(row['Height (px)']))
  expect(Number(row['Samples'])).toBeGreaterThan(0)
})

test('exports a histogram of a region as CSV and JSON', async ({ page }) => {
  await measure(page)
  await page.getByRole('tab', { name: 'Analysis', exact: true }).click()
  await page.getByRole('button', { name: 'Histogram', exact: true }).click()
  await expect(page.getByTestId('analysis-results')).toBeVisible()
  const csv = await download(page, 'Export CSV')
  expect(csv.trim().split('\n').length).toBeGreaterThan(2)
  await page
    .getByRole('region', { name: 'Analysis output' })
    .getByRole('button', { name: 'More', exact: true })
    .click()
  expect(JSON.parse(await download(page, 'Export JSON', 'menuitem'))).not.toEqual([])
})

test('keeps a region on its own slice and measures a copy on another one', async ({ page }) => {
  await measure(page)
  const regions = page.getByRole('list', { name: 'Regions of interest' }).getByRole('listitem')
  await page.getByRole('button', { name: 'Next plane' }).click()
  await waitForWorkbenchSettled(page)
  await expect(regions).toHaveCount(0)
  await expect(number(page)).toBeEmpty()
  await page.getByRole('button', { name: 'Copy region to this plane' }).click()
  await expect(regions).toHaveCount(1)
  await expect(number(page)).toHaveText('Mean 117')
  await page.getByRole('button', { name: 'Plane before' }).click()
  await waitForWorkbenchSettled(page)
  await expect(regions).toHaveCount(1)
  await expect(number(page)).toBeEmpty()
  await regions.first().getByRole('button').first().click()
  await expect(number(page)).toHaveText('Mean 11')
})

test('shows both extremes of each plane in the histogram under a manual range', async ({
  page,
}) => {
  const n = 128 * 96
  await openStack(page, [
    Buffer.from(Array.from({ length: n }, (_, i) => (i % 2 ? 11 : 221))),
    Buffer.from(Array.from({ length: n }, (_, i) => i % 256)),
  ])
  await page.getByRole('tab', { name: 'Display', exact: true }).click()
  const plot = page.getByRole('img', { name: /^Values of this plane/u })
  const text = page.locator('.value-histogram__axis')
  const bar = async (at: number) => {
    const box = await plot.boundingBox()
    if (box === null) throw new Error('The histogram is not visible.')
    await page.mouse.move(box.x + box.width * at, box.y + box.height / 2)
  }
  await expect(plot).toHaveAccessibleName(/^Values of this plane, 11 to 221\./u)
  await expect(text).toHaveText('11221')
  await bar(0.001)
  await expect(text).toHaveText('11 to 146144 values')
  await bar(0.5)
  await expect(text).toHaveText('115 to 1180 values')
  await page.getByLabel('Display range').selectOption('manual')
  await page.getByLabel('Minimum', { exact: true }).fill('0')
  await page.getByLabel('Maximum', { exact: true }).fill('255')
  await page.getByRole('button', { name: 'Next plane' }).click()
  await expect(plot).toHaveAccessibleName(/^Values of this plane, 0 to 255\./u)
  await bar(0.999)
  await expect(text).toHaveText('252 to 255192 values')
  await expect(page.getByLabel('Display range')).toHaveValue('manual')
  await expect(page.getByLabel('Maximum', { exact: true })).toHaveValue('255')
})

test('allows manual display on a flat plane without changing native samples', async ({ page }) => {
  await openStack(page, [Buffer.alloc(128 * 96, 11), Buffer.alloc(128 * 96, 117)])
  await page.getByRole('tab', { name: 'Display', exact: true }).click()
  const range = page.getByLabel('Display range')
  await range.selectOption('manual')
  await expect(range).toHaveValue('manual')
  const minimum = page.getByLabel('Minimum', { exact: true })
  const maximum = page.getByLabel('Maximum', { exact: true })
  expect(Number(await maximum.inputValue())).toBeGreaterThan(Number(await minimum.inputValue()))
  await page.locator('.scientific-viewport canvas').hover()
  await expect(pointerReadout(page)).toHaveText(/Value 11$/u)
})

// Synthetic HDF5 files made with h5py. /Experiments/Energy test/data contains
// [4066,3996,3932,4217]. axis-0 has name Energy, units eV, size 4, scale 3.1,
// offset 520.13. Legacy files carry mapped_parameters and original_parameters
// groups in place of the root HyperSpy file_format and version 1.2 attributes.
const hyperSpy = [
  'H4sIAAAAAAACA+1ZP2/TQBS/s9PUCkakIqpCBJVhYgG1qEMXhCsayIBoRBFiayxwqKXGiWK3apg6ho2PgMTSCRg7MjB0gJmvwEdgC76791yf25CoqhBS3295es/33v3Ru9/53r1rrD26XKqVmIBlsQIrsyxGgA+3dB2/t0BykEOQBwbaZ+S3KtjLEN8xlb4F9ufP6nXRepQD9nM4r6TFCBcRjfpqU8iXoGM+HRl6u/pez+8HHT+MIy0v3TP2i/k6vKr0Htht1oD4NqskWdkOtv3Ndrff8WJpv8aZ9CynY7C08QhtaB7vnccP159wBg65dnL+g2ReG70BThdc2dLde5pexHUI/f6bAUv2swL6+S/0+b2/QrlFIBAIBAKBQCAQCATCv8Ic1hlAx/qZzZpQD6jk6wybu34/CrrhVPUGM1NvMKSda3U57N+pKN2FetukutzXml6nIFwsjKvLteb1dqoe5cR+FGt56Z6x342n62sigzHvfkN9DuPm85hwOsbxwG0wNGrT8UD1BvEA8cBJHtiq6e1ee7EnpLcXRHcWz58HsGOMm89jwjgeUO90uHAcFpJzZcB3hEL6P1GVTeecB7D2Llu+xJZH8I8xk1jFd8MwuOIFFc/krQVg6NwIhv/Veqi8MtLX0P0FPa8OQD9ydN6zrlMuncC3z2p7r4A8/KTk4IvL2eyp78PuTfiP4Nnzh409fwh0/mTPH9yPv5w8zyk0z/nelucDG040wavi3hZ6HX+ae1oxc08ztThFGWcnDOTL9qQ4RiZOQcZZTMdjJ22j4K0cT9liKX9n/ZHnbbai9R+98rb9v/A++v/4LmC5x/6z0r/bbkd+PNn/58fe/dLqvvsHu+LAc6AiAAA=',
  'H4sIAAAAAAACA+1aPWzTQBS+c+LGSRo1VikqTJmgC1KGDlkqXNFABkQrQKgbsei1WGpcyzZSytQxbB0ZkViYgJGRgYEBZlbGjoxswed7Z/sOQtuolYp43/Ly7t/x977cvcuL3trtRu1qjXBYFimTJiliDOhfV31Z3wdLwY7AvjFkOU3rFqHchvH1dg/vd7u89ViDnOe7KaxFEP8jet3VDW43wZd8+myo7brDgIXegPlxpPDSmXLeSfztlYT/1DwZf4+qyF/k7+/8HZkaf30W7uy3YhbFZ8LfB/fW1ziDJe9aJVWvdR4jTqcDGxXhB9WT6cCPBrwH/EpRB7gP9rCqthu4QcC2Hgdu6A5YzMIIyvdCb8fz3V29ZsuNXW7doRfdaOfx3ZygA0sVVQd0HiNOpwObdeEPG0UdIBN1AIE6UNQBGZcvGzrfID7PaF6hA+VsP7E0r80DfrAgbAfKf9p/H1euv11Xx9PjQv7udebUdn3wD+x/Wwf050AdQEyjA6/s89UBSkwxJpW+YDKloqAM7aQtJfW8xm7dhDU6ZLlOlsdwfjCTUl5vGAYVzyHGK1Fr/s873tHFexmf3glZ7ID98FbY/fcOhedbzPZVIt6PQCf7BOMdMX28Hy6cb7xLvvauQf4BJpiFnQDXg0vJavzkUMH9K1ScHZrZWixlXTN8rMv5Wu/cWr9LCweOYrs8r5HoA/jSskfqOj/OIUcQCAQCgUAgEAgEAoG4qMjuw7X7gzy/MJPmF575XvrPnOPyC0Yhv2Ck47Sh3kw+WyTynqd5iqZFsnxksb/MW87CDYacP3ri7vKOk/KYsv/XLxyWk/evpP33trcjFh/f/9vrYKW2euD8AjTWJEZgJwAA',
] as const

test('automatic HyperSpy HDF5 detection preserves physical coordinates in the chart and export', async ({
  page,
}) => {
  for (const encoded of hyperSpy) {
    await page.getByLabel('Choose local scientific files').setInputFiles({
      name: 'data.hdf5',
      mimeType: 'application/octet-stream',
      buffer: gunzipSync(Buffer.from(encoded, 'base64')),
    })
    const spectrum = page.getByRole('region', { name: 'Spectrum', exact: true })
    await expect(spectrum).toContainText('1 of 4, 520.1 eV')
    const csv = await download(page, 'CSV')
    expect(csv).toContain('Energy [eV]')
    expect(csv).toContain('0,520.13,4066')
    expect(csv.trim().split(/\r?\n/).at(-1)).toBe('3,529.43,4217')
    await spectrum.getByRole('button', { name: 'Close spectrum' }).click()
    await expect(spectrum).toHaveCount(0)
  }
})

test('keeps generic HDF5 for other experiments and explicit reader choices', async ({ page }) => {
  const original = gunzipSync(Buffer.from(hyperSpy[0], 'base64'))
  const other = Buffer.from(original)
  const format = other.indexOf('HyperSpy')
  expect(format).toBeGreaterThan(0)
  other.write('OtherApp', format)
  const input = { name: 'data.hdf5', mimeType: 'application/octet-stream' }
  await page.getByLabel('Choose local scientific files').setInputFiles({ ...input, buffer: other })
  const spectrum = page.getByRole('region', { name: 'Spectrum', exact: true })
  await expect(spectrum).toBeVisible()
  const generic = await download(page, 'CSV')
  expect(generic).toContain('Sample index')
  expect(generic).toContain('0,0,4066')
  await spectrum.getByRole('button', { name: 'Close spectrum' }).click()
  await expect(spectrum).toHaveCount(0)

  await panelButton(page, 'Files').click()
  await page.getByText('Supported formats (140)').click()
  await page.getByRole('searchbox', { name: 'Search readers' }).fill('hdf5')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open files as HDF5', exact: true }).press('Enter')
  await (await chooser).setFiles({ ...input, buffer: original })
  await expect(spectrum).toBeVisible()
  expect(await download(page, 'CSV')).toBe(generic)
})

test('pages and exports a standalone spectrum, then resumes the image', async ({ page }) => {
  await openSample(page)
  const before = await centerViewportReadout(page)
  const buffer = Buffer.from(`#FORMAT      : EMSA/MAS Spectral Data File
#VERSION     : 1.0
#TITLE       : Long spectrum
#NPOINTS     : 8192
#NCOLUMNS    : 1
#XUNITS      : eV
#YUNITS      : counts
#DATATYPE    : Y
#XPERCHAN    : 0.5
#OFFSET      : 12
#SPECTRUM    : Spectral Data Starts Here
${Array.from({ length: 8192 }, (_, i) => (i === 5999 ? 30000 : i)).join(', ')}
#ENDOFDATA   : End of Data
`)
  await page
    .getByLabel('Choose local scientific files')
    .setInputFiles({ name: 'long.msa', mimeType: 'application/octet-stream', buffer })
  const d = page.getByRole('region', { name: 'Spectrum', exact: true })
  await expect(d.getByRole('heading')).toHaveText('Long spectrum')
  await expect(page.locator('.scientific-viewport')).toHaveCount(0)
  await expect(page.getByTestId('file-info')).toContainText('A spectrum without an image')
  await d.getByRole('button', { name: 'Next samples' }).click()
  await expect(d).toContainText('4097 of 8192, 2.06000 keV')
  await d.getByRole('button', { name: 'Page peak' }).click()
  await expect(d).toContainText('6000 of 8192, 3.01150 keV')
  await expect(d.locator('.spectrum-head__value')).toHaveText(/^30.000 counts$/u)
  const rows = (await download(page, 'CSV')).trim().split(/\r?\n/)
  expect(rows).toHaveLength(8193)
  expect(rows[1]).toBe('0,12,0')
  expect(rows[6000]).toBe('5999,3011.5,30000')
  expect(rows.at(-1)).toBe('8191,4107.5,8191')
  await d.getByRole('button', { name: 'Previous samples' }).click()
  await expect(d).toContainText('1 of 8192, 0.01200 keV')
  await d.getByRole('button', { name: 'Close spectrum' }).click()
  await expect(d).toHaveCount(0)
  await expect(page.locator('.scientific-viewport canvas')).toBeFocused()
  // Exceed the eight-source worker limit if a spectrum leaks its handle when it is closed, or when
  // the next file takes its place.
  for (let attempt = 0; attempt < 8; attempt++) {
    await page
      .getByLabel('Choose local scientific files')
      .setInputFiles({ name: `long-${attempt}.msa`, mimeType: 'application/octet-stream', buffer })
    await expect(page.getByRole('banner')).toContainText(`long-${attempt}.msa`)
    if (attempt % 2 === 0) continue
    await d.getByRole('button', { name: 'Close spectrum' }).click()
    await expect(d).toHaveCount(0)
  }
  expect(await centerViewportReadout(page)).toBe(before)
})
