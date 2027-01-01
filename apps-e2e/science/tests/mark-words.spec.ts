import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { draw, onScreen, openFiles } from './support/regions.js'
import { chooseImageTool, openWorkbench } from './support/workbench.js'

const GOLD = new URL(
  '../../../apps/science/public/examples/corpus/gold-hrtem-crop.gsf',
  import.meta.url,
)

declare global {
  interface Window {
    /** The words that the page drew on a canvas. */
    drawnWords?: string[]
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const words: string[] = []
    window.drawnWords = words
    const original = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, width) {
      words.push(text)
      if (width === undefined) original.call(this, text, x, y)
      else original.call(this, text, x, y, width)
    }
  })
  await openWorkbench(page)
})

test('writes the size at a region while it is drawn, and its number after that', async ({
  browserName,
  page,
}) => {
  // Firefox and WebKit give the mouse in whole pixels of the window. An end of a region then lies
  // a little beside the place that was meant, so the exact numbers are for Chromium.
  const exact = browserName === 'chromium'
  const words = () => page.evaluate(() => window.drawnWords ?? [])
  const inPanel = async (name: string, number: RegExp): Promise<string> =>
    (await page
      .getByRole('region', { name, exact: true })
      .getByText(number)
      .first()
      .textContent()) ?? ''
  await openFiles(page, new File([await readFile(GOLD)], 'gold-hrtem-crop.gsf'))
  await draw(page, 'Line', [480, 280], [751, 280])
  const length = (await inPanel('Line 1', /^Length \d/u)).replace('Length ', '')
  expect(length).toMatch(exact ? /^5\.487 nm$/u : /^5\.4\d\d nm$/u)
  await expect.poll(words).toContain(length)

  await chooseImageTool(page, 'Rectangle')
  const [from, to] = await onScreen(page, [340, 560], [436, 656])
  if (from === undefined || to === undefined) throw new Error('The image is not on the screen.')
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 5 })
  const size = exact ? /^1\.944 × 1\.944 nm$/u : /^1\.9\d+ × 1\.9\d+ nm$/u
  await expect.poll(async () => (await words()).filter((word) => size.test(word))).not.toEqual([])
  const pixels = exact ? /^96 × 96 px$/u : /^9\d(?:\.\d)? × 9\d(?:\.\d)? px$/u
  expect((await words()).filter((word) => pixels.test(word))).not.toEqual([])
  expect((await words()).filter((word) => word.startsWith('Mean'))).toEqual([])
  await page.mouse.up()
  const mean = await inPanel('Rectangle 1', /^Mean \d/u)
  if (exact) expect(mean).toBe('Mean 663.2')
  await expect.poll(words).toContain(mean)
})
