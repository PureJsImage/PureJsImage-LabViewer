import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { citedByLibrary } from '../../../packages/imaging/tests/cited-by-library.js'
import { gsfFile, paperPdf, scaledCube } from '../../../packages/imaging/tests/evidence-files.js'
import { curveFile } from './support/curve.js'
import { holdNext, keepAnswersBack, release } from './support/late-answers.js'
import { draw, selectFiles } from './support/regions.js'
import {
  chooseImageTool,
  openWorkbench,
  panelButton,
  waitForWorkbenchSettled,
} from './support/workbench.js'

const titan = join(
  import.meta.dirname,
  '../../../apps/science/public/examples/corpus/titan-ch3cn.fits',
)
const ramp = () => new File([gsfFile()], 'ramp.gsf')

async function openExample(page: Page, title: string): Promise<void> {
  await panelButton(page, 'Examples').click()
  await page
    .getByRole('dialog', { name: 'Example library' })
    .locator('.example-card')
    .filter({ hasText: title })
    .getByRole('button', { name: 'Open example', exact: true })
    .click()
}

/** Everything that opens. Each one starts to open and waits for nothing. */
const ITEMS: Readonly<Record<string, (page: Page) => Promise<void>>> = {
  image: (page) => selectFiles(page, new File([gsfFile(50)], 'heights.gsf')),
  counts: (page) => selectFiles(page, new File([scaledCube()], 'counts.cub')),
  cube: async (page) =>
    selectFiles(page, new File([new Uint8Array(await readFile(titan))], 'titan.fits')),
  curve: (page) => selectFiles(page, curveFile()),
  paper: (page) => selectFiles(page, new File([paperPdf()], 'paper.pdf')),
  cited: async (page) => {
    const region = { x: 4, y: 8, width: 10, height: 8 }
    const citation = await citedByLibrary(gsfFile(), { name: 'ramp.gsf', region, measure: 'mean' })
    await selectFiles(page, new File([citation], 'number.json'), ramp())
  },
  example: (page) => openExample(page, 'Titan, seen by ALMA'),
}
const broken = () => new File([gsfFile().slice(0, 2_000)], 'broken.gsf')

const image = (page: Page) => page.getByRole('img', { name: /Scientific image viewport/u })

async function settled(page: Page): Promise<void> {
  await expect(page.getByRole('status', { name: 'Workbench status' })).not.toContainText('Opening')
  // The library stays when its example did not open, because another file was faster.
  if (await page.getByRole('dialog', { name: 'Example library' }).isVisible())
    await page.keyboard.press('Escape')
  const paper = page.locator('.paper-room')
  if ((await paper.count()) > 0) await expect(paper).toHaveAttribute('data-settled', 'true')
  else if ((await image(page).count()) > 0) await waitForWorkbenchSettled(page)
  await expect(page.getByText(/^(Reading|Checking|Measuring)/u)).toHaveCount(0)
}

/** All that the Lab says about the open file: names, axes, values, limits, regions and credit. */
async function said(page: Page): Promise<string> {
  await settled(page)
  const parts: string[] = []
  // A file with several images opens the Files panel, and a paper puts its pages there. So the
  // panel is open for every image, which also gives each one the same room. Under a paper or a
  // spectrum it has the files of the project, which are still there.
  const files = page.locator('.navigator-panel')
  if ((await image(page).count()) > 0) {
    if ((await files.count()) === 0) await panelButton(page, 'Files').click()
    parts.push(await files.ariaSnapshot())
  }
  await page.mouse.move(2, 2)
  const inspector = page.getByRole('region', { name: 'Inspector' })
  const tabs = inspector.getByRole('tab')
  for (const name of ['Measure', 'Display', 'Info']) {
    const tab = tabs.and(page.getByRole('tab', { name, exact: true }))
    if ((await tab.count()) > 0) {
      await tab.click()
      await settled(page)
    }
    parts.push(await inspector.ariaSnapshot())
  }
  parts.push(await page.getByRole('region', { name: 'Image viewport' }).ariaSnapshot())
  parts.push(await page.getByRole('status', { name: 'Workbench status' }).ariaSnapshot())
  parts.push(...(await page.locator('.open-file').allInnerTexts()))
  if ((await image(page).count()) > 0)
    parts.push(
      await image(page).evaluate((canvas: HTMLCanvasElement) =>
        JSON.stringify([canvas.dataset['cameraZoom'], canvas.dataset['cameraCenterX']]),
      ),
    )
  return parts.join('\n')
}

/** The same, when nothing changes any more. */
async function saidLast(page: Page): Promise<string> {
  let last = ''
  await expect(async () => {
    const before = last
    last = await said(page)
    expect(last).toBe(before)
  }).toPass({ timeout: 30_000, intervals: [100] })
  return last
}

/** Leaves something behind: a region, and numbers that belong to it. */
async function work(page: Page): Promise<void> {
  if ((await image(page).count()) === 0) return
  await draw(page, 'Rectangle', [1, 1], [4, 4])
  await settled(page)
  // The chosen tool is meant to stay.
  await chooseImageTool(page, 'Move')
}

/** The same numbers in every run (mulberry32). */
function numbers(seed: number): (below: number) => number {
  let state = seed
  return (below) => {
    state = (state + 0x6d2b79f5) | 0
    let next = Math.imul(state ^ (state >>> 15), 1 | state)
    next = (next + Math.imul(next ^ (next >>> 7), 61 | next)) ^ next
    return ((next ^ (next >>> 14)) >>> 0) % below
  }
}

test.use({ actionTimeout: 15_000 })

test('says nothing about the files before, in any order', async ({ page }) => {
  test.setTimeout(240_000)
  await keepAnswersBack(page)
  const names = Object.keys(ITEMS)
  const fresh = new Map<string, string>()
  for (const name of names) {
    await openWorkbench(page)
    await ITEMS[name]?.(page)
    await expect(page.locator('.open-file')).toHaveCount(1)
    fresh.set(name, await saidLast(page))
  }
  await openWorkbench(page)
  const below = numbers(34)
  const order: string[] = []
  for (let step = 0; step < 30; step += 1) {
    const way = below(6)
    if (way === 0 && step > 0) {
      order.push('failed')
      const before = await saidLast(page)
      await selectFiles(page, broken())
      await expect(page.getByRole('alert')).toContainText('Could not open broken.gsf')
      await page.getByRole('button', { name: 'Close message' }).click()
      expect(await said(page), order.join(', ')).toBe(before)
      continue
    }
    const name = names[below(names.length)] ?? ''
    if (way === 1 && step > 0) {
      order.push(`${name} cancelled`)
      const before = await saidLast(page)
      await holdNext(page, 'source.open-local')
      await selectFiles(page, ramp())
      await page.getByRole('status').getByRole('button', { name: 'Cancel' }).click()
      await release(page)
      expect(await said(page), order.join(', ')).toBe(before)
      continue
    }
    // Sometimes the next file comes before the one before is there.
    for (let more = below(3); more > 0; more -= 1) {
      const early = names[below(names.length)] ?? ''
      order.push(`${early} early`)
      await ITEMS[early]?.(page)
    }
    order.push(name)
    await ITEMS[name]?.(page)
    await expect(async () => {
      expect(await said(page), order.join(', ')).toBe(fresh.get(name))
    }).toPass({ timeout: 20_000, intervals: [100] })
    if (below(2) === 0) await work(page)
  }
})
