import { readFile } from 'node:fs/promises'
import { type Browser, expect, type Locator, type Page, test } from '@playwright/test'
import { type Place, readFitsCube, readGsf, readImageJStack } from './support/file-numbers.js'
import { byKeyboard, byMouse, chooseFrom, reach } from './support/person.js'
import { dropFiles } from './support/regions.js'
import { catchFileDialogs } from './support/workbench.js'

/**
 * Three whole ways through the Lab, each from a cold start in an empty profile. Everything here
 * is on the screen. The expected numbers come from the files, read by other code than the Lab's.
 */

const example = (path: string) =>
  readFile(new URL(`../../../apps/science/public/examples/${path}`, import.meta.url))

/** The library reads the cited place again. On a busy machine that takes some seconds. */
const SLOW = { timeout: 20_000 }

const WAYS = [
  { by: 'mouse', person: byMouse, size: { width: 1_366, height: 768 }, theme: 'dark' },
  { by: 'keyboard', person: byKeyboard, size: { width: 1_920, height: 1_080 }, theme: 'light' },
] as const

const image = (page: Page) => page.getByRole('img', { name: /^Scientific image viewport/u })
const sheet = (page: Page) => page.getByRole('img', { name: /^Page \d+ of \d+ of / })
const panel = (page: Page) => page.getByRole('region', { name: 'Inspector' })
/** The line at the bottom: the place under the pointer, the scale and the page. */
const status = (page: Page) => page.getByRole('contentinfo')
const button = (within: Page | Locator, name: string | RegExp) =>
  within.getByRole('button', { name, exact: true })
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })

/** The answer of the check of a citation, by its mark and not by its words. */
const expectVerdict = (page: Page, verdict: 'yes' | 'no') =>
  expect(panel(page).locator('[data-verdict]')).toHaveAttribute('data-verdict', verdict, SLOW)

/** Numbers as the Lab writes them: four digits that count. */
const short = (value: number) => String(Number(value.toPrecision(4)))

/** Moves the mouse until the status bar names this place. That is how a person finds a pixel. */
async function findPlace(
  page: Page,
  over: Locator,
  read: (text: string) => readonly [number, number] | undefined,
  [x, y]: readonly [number, number],
  near: number,
): Promise<void> {
  const box = await over.boundingBox()
  if (box === null) throw new Error('The picture has no place.')
  const look = async (at: { x: number; y: number }) => {
    await page.mouse.move(at.x, at.y)
    let [before, place] = ['', read('')]
    await expect(async () => {
      const now = await status(page).innerText()
      place = read(now)
      const same = now === before
      before = now
      expect(same && place !== undefined).toBe(true)
    }).toPass({ intervals: [60] })
    if (!place) throw new Error(`The status bar names no place at ${at.x}, ${at.y}.`)
    return place
  }
  const first = { x: box.x + box.width * 0.45, y: box.y + box.height * 0.45 }
  const second = { x: box.x + box.width * 0.55, y: box.y + box.height * 0.55 }
  const [a, b] = [await look(first), await look(second)]
  const scale = {
    x: (second.x - first.x) / (b[0] - a[0]),
    y: (second.y - first.y) / (b[1] - a[1]),
  }
  const at = { ...second }
  let now = b
  for (let turn = 0; turn < 12; turn += 1) {
    if (Math.abs(now[0] - x) <= near && Math.abs(now[1] - y) <= near) return
    at.x += (x - now[0]) * scale.x
    at.y += (y - now[1]) * scale.y
    now = await look(at)
  }
  throw new Error(`The mouse does not find ${x}, ${y}. The last place was ${now.join(', ')}.`)
}

const pixelIn = (text: string): readonly [number, number] | undefined => {
  const [, x, y] = /Pixel\s+(\d+), (\d+)/u.exec(text) ?? []
  return x === undefined || y === undefined ? undefined : [Number(x), Number(y)]
}
const millimetersIn = (text: string): readonly [number, number] | undefined => {
  const [, x, y] = /From the left\s+([\d.]+) mm\s+From the top\s+([\d.]+) mm/u.exec(text) ?? []
  return x === undefined || y === undefined ? undefined : [Number(x), Number(y)]
}

/**
 * WebKit writes this for each list to choose from, also on a page with nothing else, when the
 * policy of the site forbids styles inside of the page.
 */
const LIST_IN_WEBKIT =
  "Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive of the Content Security Policy."

for (const { by, person, size, theme } of WAYS)
  test.describe(`by ${by}, ${size.width} x ${size.height}, ${theme} theme`, () => {
    test.describe.configure({ timeout: 120_000 })
    test.use({ viewport: size, actionTimeout: 15_000 })

    const { press, write } = person
    let problems: string[] = []

    /** A new window of a browser that has never seen the Lab. */
    async function visit(browser: Browser): Promise<Page> {
      const page = await (await browser.newContext()).newPage()
      catchFileDialogs(page)
      page.on('pageerror', (error) => problems.push(error.message))
      page.on('console', (message) => {
        if (message.type() !== 'error') return
        const fromTheBrowser =
          browser.browserType().name() === 'webkit' && message.text() === LIST_IN_WEBKIT
        if (!fromTheBrowser) problems.push(message.text())
      })
      await page.goto('/')
      await expect(
        page.getByRole('heading', { name: 'Open a scientific image, stack, spectrum or paper' }),
      ).toBeVisible()
      if (theme === 'light') await press(button(page, 'Light theme'))
      return page
    }

    async function save(page: Page, name: string): Promise<{ name: string; buffer: Buffer }> {
      // A citation can be saved after the library has read the place a second time.
      await expect(button(panel(page), name)).toBeVisible(SLOW)
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        press(button(panel(page), name)),
      ])
      return { name: download.suggestedFilename(), buffer: await readFile(await download.path()) }
    }

    /** Opens files as people do: the mouse drops them, the keyboard uses Ctrl+O. */
    async function bring(page: Page, name: string, buffer: Buffer): Promise<void> {
      if (by === 'mouse') await dropFiles(page, new File([new Uint8Array(buffer)], name))
      else await chooseFrom(page, () => page.keyboard.press('Control+o'), { name, buffer })
    }

    /** Gives a region its exact place. */
    async function place(page: Page, values: Readonly<Record<string, string>>, done: string) {
      await press(button(panel(page), 'Edit position'))
      for (const [label, value] of Object.entries(values))
        await write(panel(page).getByLabel(label, { exact: true }), value)
      await press(button(panel(page), done))
    }

    test.beforeEach(() => {
      problems = []
    })
    test.afterEach(async ({ browser }) => {
      for (const context of browser.contexts()) await context.close()
      expect(problems).toEqual([])
    })

    test('measures a gold particle, cites the number and checks it again', async ({ browser }) => {
      const bytes = await example('corpus/gold-hrtem-crop.gsf')
      const gold = readGsf(bytes)
      let page = await visit(browser)
      await press(button(page, /^Gold nanoparticles/u))
      await expect(image(page)).toBeFocused(SLOW)
      await expect(panel(page)).toContainText('20.25 pm per pixel')

      if (by === 'mouse') {
        await findPlace(page, image(page), pixelIn, [340, 560], 1)
        await page.mouse.down()
        await findPlace(page, image(page), pixelIn, [435, 655], 1)
        await page.mouse.up()
      } else {
        await page.keyboard.press('r')
        await page.keyboard.press('Enter')
        await place(page, { x: '340', y: '560', width: '96', height: '96' }, 'Move region')
        await expect(panel(page)).toContainText('96 × 96 px')
      }
      await expect(panel(page)).toContainText(/Mean \d/u)
      await press(button(panel(page), 'Edit position'))
      const field = async (name: string) =>
        Number(await panel(page).getByLabel(name, { exact: true }).inputValue())
      const at: Place = {
        x: await field('x'),
        y: await field('y'),
        width: await field('width'),
        height: await field('height'),
      }
      await press(button(panel(page), 'Cancel'))
      // One pixel of this window is more than one pixel of the image.
      for (const [value, wanted] of [
        [at.x, 340],
        [at.y, 560],
        [at.width, 96],
        [at.height, 96],
      ] as const)
        expect(Math.abs(value - wanted)).toBeLessThanOrEqual(by === 'mouse' ? 3 : 0)
      const { mean } = gold.numbersOf(at)
      await expect(panel(page)).toContainText(`Mean ${short(mean)}`)
      await expect(panel(page)).toContainText('The file gives no unit for its values.')
      await expect(panel(page)).toContainText(`${at.width} × ${at.height} px`)

      // Another contrast is another picture and the same number.
      const before = await image(page).screenshot()
      await press(button(page, 'Contrast'))
      const range = panel(page).getByLabel('Display range')
      if (by === 'mouse') await range.selectOption('manual')
      else {
        await press(range)
        await range.press('m')
        await range.press('Enter')
      }
      await write(panel(page).getByLabel('Minimum', { exact: true }), '600')
      await write(panel(page).getByLabel('Maximum', { exact: true }), '640')
      await page.keyboard.press('Tab')
      await expect
        .poll(async () => (await image(page).screenshot()).equals(before), SLOW)
        .toBe(false)
      await press(tab(page, 'Measure'))
      await expect(panel(page)).toContainText(`Mean ${short(mean)}`)

      await press(button(panel(page), 'Cite'))
      const citation = await save(page, 'Save citation')
      expect(citation.name).toBe('gold-hrtem-crop-rectangle-1.citation.json')
      await page.context().close()

      // Another day. Only the two files are left.
      page = await visit(browser)
      await chooseFrom(page, () => press(button(page, 'Open a citation')), citation)
      await expect(panel(page)).toContainText('This citation needs gold-hrtem-crop.gsf')
      // The Lab has this file as an example. A copy with another name is as good.
      if (by === 'keyboard') await press(button(panel(page), 'Open the example'))
      else
        await chooseFrom(page, () => press(button(panel(page), 'Choose the file')), {
          name: 'from my disk.gsf',
          buffer: bytes,
        })
      await expectVerdict(page, 'yes')
      const row = panel(page).getByRole('row', { name: /^Mean/u })
      await expect(row.getByRole('cell')).toHaveText([short(mean), short(mean)])

      // One pixel inside of the place has another value.
      const changed = gold.changed(at.x + 10, at.y + 20, 900_000)
      const other = readGsf(changed).numbersOf(at).mean
      await press(button(panel(page), 'Close citation'))
      await bring(page, 'changed.gsf', changed)
      await expect(page.getByRole('banner')).toContainText('changed.gsf', SLOW)
      await press(tab(page, 'Measure'))
      await chooseFrom(page, () => press(button(panel(page), 'Open a citation…')), citation)
      await chooseFrom(page, () => press(button(panel(page), 'Choose the file')), {
        name: 'changed.gsf',
        buffer: changed,
      })
      await expectVerdict(page, 'no')
      await expect(row.getByRole('cell')).toHaveText([short(mean), short(other)])
    })

    test('reads the heights of a cell with their unit', async ({ browser }) => {
      const cell = readGsf(await example('real/hela-z.gsf'))
      const whole = { x: 0, y: 0, width: cell.width, height: cell.height }
      const { minimum, maximum } = cell.numbersOf(whole)
      const page = await visit(browser)
      await press(button(page, 'Show all examples'))
      const library = page.getByRole('dialog', { name: 'Example library' })
      await write(library.getByRole('searchbox', { name: 'Search' }), 'topography')
      await press(button(library, 'Open example'))
      await expect(library).toBeHidden(SLOW)
      await expect(image(page)).toBeVisible(SLOW)
      await press(button(page, 'Rectangle'))
      if (by === 'mouse') {
        const box = await image(page).boundingBox()
        if (box === null) throw new Error('The image has no place.')
        await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.45)
        await page.mouse.down()
        await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.55, { steps: 3 })
        await page.mouse.up()
      } else {
        await reach(image(page))
        await page.keyboard.press('Enter')
      }
      await place(page, { x: '0', y: '0', width: '300', height: '300' }, 'Move region')
      await expect(panel(page)).toContainText('Samples90\u2009000, none missing')
      const micrometers = (value: number) => (value * 1e6).toPrecision(4)
      await expect(panel(page)).toContainText(
        `${micrometers(minimum)} to ${micrometers(maximum)} µm`,
      )
      const csv = (await save(page, 'Save numbers as CSV')).buffer.toString('utf8')
      const [names = [], values = []] = csv.split(/\r?\n/u).map((line) => line.split(','))
      const number = (name: RegExp) => Number(values[names.findIndex((one) => name.test(one))])
      expect(((number(/^max/iu) - number(/^min/iu)) * 1e9).toFixed(1)).toBe('141.6')
    })

    test('cites a panel of a figure and finds it again in the paper', async ({ browser }) => {
      const buffer = await example('corpus/plos-0232992.pdf')
      // Where the corpus says that panel C lies, in points: 446.16, 285.45 to 571.68, 457.99.
      const [left, top, right, bottom] = [446.16, 285.45, 571.68, 457.99].map(
        (points) => (points * 25.4) / 72,
      ) as [number, number, number, number]
      let page = await visit(browser)
      await chooseFrom(page, () => press(button(page, 'Open files')), {
        name: 'a paper.pdf',
        buffer,
      })
      await expect(sheet(page)).toHaveAccessibleName('Page 1 of 8 of a paper.pdf', SLOW)
      await press(button(page, 'Page 4, 1 picture'))
      await expect(sheet(page)).toHaveAccessibleName('Page 4 of 8 of a paper.pdf', SLOW)

      if (by === 'mouse') {
        await press(button(page, 'Region'))
        await findPlace(page, sheet(page), millimetersIn, [left, top], 0.4)
        await page.mouse.down()
        await findPlace(page, sheet(page), millimetersIn, [right, bottom], 0.4)
        await page.mouse.up()
      } else {
        await reach(sheet(page))
        await page.keyboard.press('r')
        await page.keyboard.press('Enter')
        await press(button(panel(page), 'Edit position'))
        for (const [label, value] of [
          [/^Left/u, left],
          [/^Top/u, top],
          [/^Width/u, right - left],
          [/^Height/u, bottom - top],
        ] as const)
          await write(panel(page).getByLabel(label), value.toFixed(1))
        await press(button(panel(page), 'Edit position'))
      }

      // A cut of the page and a picture of the file are two things, and the Lab says which is which.
      await expect(panel(page)).toContainText('Region of page 4')
      await expect(panel(page)).toContainText('Page region')
      await expect(panel(page)).toContainText('Cut from the page as the Lab draws it.')
      await expect(panel(page)).toContainText('The region lies in a stored picture')
      await expect(panel(page)).toContainText('A picture in a paper is not the instrument file.')
      await press(button(panel(page), 'Show the stored picture'))
      await expect(panel(page)).toContainText('2220 × 1521 px')
      await expect(panel(page)).toContainText('These are the pixels inside the PDF.')
      await expect(panel(page)).not.toContainText('Page region')
      await press(button(panel(page), 'Back to page 4'))
      await expect(panel(page)).toContainText('Region of page 4')
      if (by === 'keyboard') await expect(sheet(page)).toBeFocused()

      const millimeters = async (what: string): Promise<number> => {
        const [, value] =
          new RegExp(`${what}\\s+([\\d.]+) mm`, 'u').exec(await panel(page).innerText()) ?? []
        return Number(value)
      }
      expect(Math.abs((await millimeters('From the left')) - left)).toBeLessThan(0.5)
      expect(Math.abs((await millimeters('From the top')) - top)).toBeLessThan(0.5)
      const place = [await millimeters('From the left'), await millimeters('From the top')]

      const cite = async () => {
        await press(button(panel(page), 'Cite'))
        return save(page, 'Save citation')
      }
      const citation = await cite()
      await page.context().close()

      page = await visit(browser)
      await chooseFrom(page, () => press(button(page, 'Open a citation')), citation)
      await expect(panel(page)).toContainText('This citation needs a paper.pdf')
      await chooseFrom(page, () => press(button(panel(page), 'Choose the file')), {
        name: 'the same paper.pdf',
        buffer,
      })
      await expectVerdict(page, 'yes')
      await expect(sheet(page)).toHaveAccessibleName('Page 4 of 8 of the same paper.pdf')
      // The library cites each pixel of its page that the region touches. One is below 0.4 mm.
      const [sentence = '', x, y] =
        /([\d.]+) mm from the left and ([\d.]+) mm from the top/u.exec(
          await panel(page).innerText(),
        ) ?? []
      expect(Math.abs(Number(x) - (place[0] ?? 0))).toBeLessThan(0.4)
      expect(Math.abs(Number(y) - (place[1] ?? 0))).toBeLessThan(0.4)

      // The view turns, and the place on the page is the same.
      await press(button(page, 'Turn the view'))
      await expect(status(page)).toContainText(
        'View turned by 90°. The citation keeps the place on the page.',
      )
      await expectVerdict(page, 'yes')
      await expect(panel(page)).toContainText(sentence)
    })

    test('reads an unfamiliar cube, then another file with nothing of the first', async ({
      browser,
    }) => {
      const cubeBytes = await example('corpus/titan-ch3cn.fits')
      const cube = readFitsCube(cubeBytes)
      const gigahertz = (plane: number) => (cube.frequencyOf(plane) / 1e9).toFixed(5)
      const page = await visit(browser)
      await bring(page, 'night 3.fits', cubeBytes)
      await expect(image(page)).toBeVisible(SLOW)
      await expect(panel(page)).toContainText(`One image at ${cube.planes} frequencies`)
      const axis = panel(page).getByRole('row', { name: /^Frequency/u })
      await expect(axis.getByRole('cell')).toHaveText([/^131$/u, /^−244\.1 kHz each$/u])
      await expect(panel(page)).toContainText(`${gigahertz(1)} to ${gigahertz(cube.planes)} GHz`)
      await expect(panel(page)).toContainText(cube.unit)
      await expect(panel(page)).toContainText('They are not sky coordinates.')

      const spectrum = page.getByRole('region', { name: 'Spectrum', exact: true })
      if (by === 'mouse') await press(button(panel(page), 'Read a spectrum'))
      else {
        // The button goes away when it is used. The focus must not get lost with it.
        const planes = page.getByRole('region', { name: 'Dataset navigation' })
        await press(button(planes, 'Read a spectrum'))
        await expect(image(page)).toBeFocused()
        await press(button(spectrum, 'Close spectrum'))
        await expect(image(page)).toBeFocused()
        await press(button(planes, 'Read a spectrum'))
      }
      await expect(spectrum.getByRole('heading')).toHaveText('Spectrum of pixel 25, 25')
      if (by === 'mouse') {
        await findPlace(page, image(page), pixelIn, [24, 38], 0)
        await page.mouse.down()
        await page.mouse.up()
      } else {
        await reach(image(page))
        await page.keyboard.press('Shift+ArrowLeft')
        for (let step = 25; step < 38; step += 1) await page.keyboard.press('Shift+ArrowDown')
      }
      await expect(spectrum.getByRole('heading')).toHaveText('Spectrum of pixel 24, 38')
      await press(button(spectrum, 'Peak'))
      const curve = cube.spectrumOf(24, 38)
      const peak = Math.max(...curve)
      const plane = curve.indexOf(peak) + 1
      await expect(spectrum).toContainText(`${plane} of ${cube.planes}, ${gigahertz(plane)} GHz`)
      await expect(spectrum).toContainText(`${short(peak)} ${cube.unit}`)
      await press(button(spectrum, 'Next frequency'))
      await expect(spectrum).toContainText(`${plane + 1} of 131, ${gigahertz(plane + 1)} GHz`)
      await expect(spectrum).toContainText(`${short(curve[plane] ?? 0)} ${cube.unit}`)

      const stackBytes = await example('corpus/tubulin.tif')
      const stack = readImageJStack(stackBytes)
      await bring(page, 'cell 7.tif', stackBytes)
      await expect(panel(page)).toContainText('26 planes along Z', SLOW)
      await expect(spectrum).toHaveCount(0)
      const nothingOfTheFirst = async () => {
        const words = await page.locator('body').innerText()
        for (const old of ['night 3', 'Frequency', 'Hz', cube.unit, '131', '24, 38'])
          expect(words).not.toContain(old)
      }
      await nothingOfTheFirst()
      await press(tab(page, 'Measure'))
      await nothingOfTheFirst()
      const planes = page.getByRole('region', { name: 'Dataset navigation' })
      await expect(planes).toContainText('1 of 26, 0.000 µm')
      await press(button(planes, 'Next plane'))
      await expect(planes).toContainText('2 of 26, 0.144 µm')
      if (by === 'mouse') {
        await press(button(page, 'Point'))
        await findPlace(page, image(page), pixelIn, [127, 200], 1)
        await page.mouse.down()
        await page.mouse.up()
      } else {
        await reach(image(page))
        await page.keyboard.press('p')
        await page.keyboard.press('Enter')
      }
      const [, x, y] = /Pixel\s+(\d+), (\d+)/u.exec(
        await panel(page)
          .getByText(/^Pixel$/u)
          .locator('..')
          .innerText(),
      ) ?? ['', '-1', '-1']
      await expect(panel(page)).toContainText(`Value ${stack.valueOf(Number(x), Number(y), 2)}`)

      // A header without its pixels, and a file that ends too early.
      const header = ['ENVI', 'samples = 4', 'lines = 3', 'bands = 1', 'header offset = 0']
      header.push('file type = ENVI Standard')
      header.push('data type = 4', 'interleave = bsq', 'byte order = 0', '')
      await bring(page, 'scan.hdr', Buffer.from(header.join('\n')))
      const card = page.getByRole('alert')
      await expect(card).toContainText('This file needs a second file')
      await expect(card).toContainText('The pixels are in a file such as scan.dat, scan.img')
      await chooseFrom(page, () => press(button(card, 'Choose the file')), {
        name: 'scan.img',
        buffer: Buffer.alloc(48),
      })
      await expect(card).toHaveCount(0)
      await expect(page.getByRole('banner')).toContainText('scan.hdr', SLOW)
      await bring(page, 'night 4.fits', cubeBytes.subarray(0, 500_000))
      await expect(card).toContainText('Could not open night 4.fits')
      await expect(card).toContainText('This file is incomplete. It ends before its data does.')
      await expect(card).toContainText('The image before is still open.')
      await expect(button(card, 'Choose another file')).toBeVisible()
      await expect(page.getByRole('banner')).toContainText('scan.hdr')
    })
  })
