import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { gsfFile } from '../../../packages/imaging/tests/evidence-files.js'
import { nanonisScan } from '../../../packages/imaging/tests/open-files.js'
import { draw, onScreen, openFiles } from './support/regions.js'
import { chooseImageTool, openWorkbench, pointerReadout } from './support/workbench.js'

const examples = join(import.meta.dirname, '../../../apps/science/public/examples/corpus')
const example = (name: string) => async () =>
  new File([new Uint8Array(await readFile(join(examples, name)))], name)

// The same pixel has one place: below the image, and in the Measure tab.
for (const { at, file, from, place, title } of [
  {
    title: 'a cube that counts from its reference pixel',
    file: example('titan-ch3cn.fits'),
    at: [24.5, 38.5],
    place: /^−?0\.0\d\d″, 0\.27\d″$/u,
    from: 'from the reference pixel, positive to the right and down',
  },
  {
    title: 'an image that starts at zero',
    file: example('gold-hrtem-crop.gsf'),
    at: [400.5, 300.5],
    place: /^8\.\d{3}, 6\.\d{3} nm$/u,
    from: 'from the image corner',
  },
  {
    title: 'a scan with an offset of the stage',
    file: () => Promise.resolve(nanonisScan()),
    at: [20.5, 10.5],
    place: /^138\.\d, −132\.\d nm$/u,
    from: 'from the zero point of the file',
  },
] as const)
  test(`gives one place for a pixel of ${title}`, async ({ page }) => {
    await openWorkbench(page)
    await openFiles(page, await file())
    const [center] = await onScreen(page, at)
    if (center === undefined) throw new Error('The image has no place')
    // Firefox and WebKit cut a pointer to whole pixels of the window. That can be the next pixel.
    const spot = { x: Math.round(center.x), y: Math.round(center.y) }
    await chooseImageTool(page, 'Point')
    await page.mouse.click(spot.x, spot.y)
    const position = page.getByRole('region', { name: 'Point 1', exact: true }).locator('dd', {
      hasText: from,
    })
    const text = ((await position.textContent()) ?? '').replace(from, '')
    expect(text).toMatch(place)

    await page.mouse.move(spot.x + 30, spot.y)
    await page.mouse.move(spot.x, spot.y)
    const readout = pointerReadout(page)
    await expect(readout).toContainText(`Pixel ${Math.floor(at[0])}, ${Math.floor(at[1])}`)
    const [x = '', y = ''] = text.split(', ')
    const unit = y.replace(/^[^ ″]+/u, '')
    await expect(readout).toContainText(`x ${x.endsWith(unit) ? x : x + unit}y ${y}`)
  })

test('gives pixels for a file without a scale', async ({ page }) => {
  await openWorkbench(page)
  await openFiles(page, new File([gsfFile()], 'ramp.gsf'))
  await draw(page, 'Point', [20.5, 8.5])
  const point = page.getByRole('region', { name: 'Point 1', exact: true })
  await expect(point).toContainText('Pixel20, 8')
  await expect(point).not.toContainText('Position')
  await expect(pointerReadout(page)).toHaveText(/^Pixel 20, 8/u)
})
