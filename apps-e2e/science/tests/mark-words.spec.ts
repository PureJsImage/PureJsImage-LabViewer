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
  page,
}) => {
  const words = () => page.evaluate(() => window.drawnWords ?? [])
  await openFiles(page, new File([await readFile(GOLD)], 'gold-hrtem-crop.gsf'))
  await draw(page, 'Line', [480, 280], [751, 280])
  await expect.poll(words).toContain('5.487 nm')

  await chooseImageTool(page, 'Rectangle')
  const [from, to] = await onScreen(page, [340, 560], [436, 656])
  if (from === undefined || to === undefined) throw new Error('The image is not on the screen.')
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 5 })
  await expect.poll(words).toContain('1.944 × 1.944 nm')
  expect(await words()).toContain('96 × 96 px')
  expect(await words()).not.toContain('Mean 663.2')
  await page.mouse.up()
  await expect.poll(words).toContain('Mean 663.2')
})
