import { readFile } from 'node:fs/promises'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { openSample, openWorkbench, waitForWorkbenchSettled } from './support/workbench.js'

// Small broken files, made here. The reason comes from the reader in the Worker.

interface SmallFile {
  readonly name: string
  readonly mimeType: string
  readonly buffer: Buffer
}

const file = (name: string, buffer: Buffer): SmallFile => ({
  name,
  mimeType: 'application/octet-stream',
  buffer,
})

const random = Buffer.from(
  Uint8Array.from({ length: 4_096 }, (_, i) => (i * 7_919 + (i >> 3) * 31) % 251),
)

const size = 64
const gsfHeader = `Gwyddion Simple Field 1.0\nXRes = ${size}\nYRes = ${size}\n`
const gsf = Buffer.concat([
  Buffer.from(gsfHeader.padEnd(Math.ceil((gsfHeader.length + 1) / 4) * 4, '\0')),
  Buffer.from(Float32Array.from({ length: size * size }, (_, i) => i).buffer),
])

const enviHeader = Buffer.from(
  [
    'ENVI',
    'samples = 8',
    'lines = 8',
    'bands = 1',
    'header offset = 0',
    'file type = ENVI Standard',
    'data type = 4',
    'interleave = bsq',
    'byte order = 0',
    '',
  ].join('\n'),
)
const enviData = Buffer.from(Float32Array.from({ length: 64 }, (_, i) => i).buffer)

const image = (page: Page): Locator => page.getByRole('img', { name: /Scientific image viewport/u })

async function open(page: Page, ...files: readonly SmallFile[]): Promise<void> {
  await page.getByLabel('Choose local scientific files').setInputFiles([...files])
}

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

test('a broken file leaves the image before as it was, and says so', async ({ page }) => {
  await openSample(page)
  await page.getByRole('button', { name: 'Actual pixels', exact: true }).click()
  const zoom = page.getByTestId('zoom')
  await expect(zoom).toHaveText(/^100\s%$/u)

  await open(page, file('scan.gsf', gsf.subarray(0, 9_000)))
  const card = page.getByRole('alert')
  await expect(card).toContainText('Could not open scan.gsf')
  await expect(card).toContainText(
    'This file is incomplete. It ends before its data does. The image before is still open.',
  )
  await expect(image(page)).toBeVisible()
  await expect(zoom).toHaveText(/^100\s%$/u)

  // The card covers no tool and not the scale at the right.
  const box = await card.boundingBox()
  const frame = await image(page).boundingBox()
  if (box === null || frame === null) throw new Error('The card and the image are on the screen.')
  expect(box.x - frame.x).toBe(12)
  expect(frame.y + frame.height - box.y - box.height).toBe(12)
  expect(box.y).toBeGreaterThan(frame.y + frame.height / 2)

  await expect(card.getByRole('button', { name: 'Choose another file' })).toBeVisible()
  await card.getByRole('button', { name: 'Close message' }).click()
  await expect(card).toHaveCount(0)
})

test('a header without its data asks for the second file and then opens', async ({ page }) => {
  await open(page, file('scan.hdr', enviHeader))
  const card = page.getByRole('alert')
  await expect(card).toContainText('This file needs a second file')
  await expect(card).toContainText(
    'scan.hdr describes the image. The pixels are in a file such as scan.dat, scan.img or scan.raw.',
  )
  await expect(card).not.toContainText('still open')
  const chooser = page.waitForEvent('filechooser')
  await card.getByRole('button', { name: 'Choose the file' }).click()
  await (await chooser).setFiles([file('scan.img', enviData)])
  await expect(image(page)).toBeVisible()
  await waitForWorkbenchSettled(page)
  await expect(card).toHaveCount(0)
  await expect(page.getByRole('banner')).toContainText('scan.hdr')
})

test('an unknown file leads to the list of formats', async ({ page }) => {
  await open(page, file('notes.bin', random))
  const card = page.getByRole('alert')
  await expect(card).toContainText('Could not open notes.bin')
  await expect(card).toContainText('The Lab does not know this kind of file.')
  await card.getByRole('button', { name: 'Which files can I open?' }).click()
  const list = page.getByRole('region', { name: 'Files', exact: true })
  await expect(list.getByText(/^Supported formats/u)).toBeInViewport()
  await expect(list.getByRole('searchbox', { name: 'Search readers' })).toBeVisible()
  await expect(list.getByRole('button', { name: 'Open files as ENVI' })).toBeAttached()
})

test('a file without any bytes is called empty', async ({ page }) => {
  await open(page, file('scan.tif', Buffer.alloc(0)))
  const card = page.getByRole('alert')
  await expect(card).toContainText('Could not open scan.tif')
  await expect(card).toContainText('This file is empty.')
  await expect(card.getByRole('button', { name: 'Choose another file' })).toBeVisible()
})

test('a picture that breaks off says in plain words that it cannot be drawn', async ({ page }) => {
  const picture = await readFile('apps/science/public/examples/real/e-coli-sem.jpg')
  // The head of the file is whole, so the picture opens. Its pixels are not there.
  await open(page, file('photo.jpg', picture.subarray(0, 3_000)))
  await expect(page.getByTestId('viewport-problem')).toContainText(
    'The image cannot be drawn. This file is incomplete. It ends before its data does.',
  )
})

test('says that an image is being drawn when that takes long', async ({ page }) => {
  // Holds the requests for pixels back, as a very large file does.
  await page.addInitScript(() => {
    const held: (() => void)[] = []
    const send = Worker.prototype.postMessage
    let isHolding = true
    Worker.prototype.postMessage = function (this: Worker, ...values: unknown[]) {
      const go = () => Reflect.apply(send, this, values)
      if (isHolding && JSON.stringify(values[0])?.includes('"tileId"')) held.push(go)
      else go()
    }
    window.addEventListener('let-pixels-go', () => {
      isHolding = false
      for (const go of held) go()
    })
  })
  await openWorkbench(page)
  await open(page, file('scan.gsf', gsf))
  const note = page.getByText('Drawing the image…')
  await expect(note).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('let-pixels-go')))
  await waitForWorkbenchSettled(page)
  await expect(note).toHaveCount(0)
})

test('a paper that does not open has the same card as an image', async ({ page }) => {
  await openSample(page)
  await open(page, file('broken.pdf', Buffer.from('%PDF-1.7\nnothing else')))
  const card = page.getByRole('alert')
  await expect(card.getByText('Could not open broken.pdf', { exact: true })).toBeVisible()
  await expect(card).toContainText(
    'This PDF is damaged and cannot be opened. The image before is still open.',
  )
  await expect(card.getByRole('button', { name: 'Choose another file' })).toBeVisible()
  await card.getByRole('button', { name: 'Close message' }).click()
  await expect(card).toHaveCount(0)
})
