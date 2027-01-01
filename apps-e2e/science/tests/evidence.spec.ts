import { expect, type Page, test } from '@playwright/test'
import { serveEvidencePage } from '../../../apps/science/tests/evidence-page.js'
import type {} from '../../../apps/science/tests/evidence-page-entry.js'
import {
  type FileBytes,
  fitsCube,
  gsfFile,
  heavyPdf,
  lockedPdf,
  paperPdf,
} from '../../../packages/imaging/tests/evidence-files.js'

let server: Awaited<ReturnType<typeof serveEvidencePage>>
const requests: string[] = []
const problems: string[] = []

test.beforeAll(async () => {
  server = await serveEvidencePage()
})
test.afterAll(() => server.close())

test.beforeEach(async ({ context, page }) => {
  requests.length = 0
  problems.length = 0
  // The context also sees what a Worker asks for.
  context.on('request', (request) => requests.push(new URL(request.url()).pathname))
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text())
  })
  await page.goto(server.url)
  await page.waitForFunction(() => window.evidence !== undefined)
})
test.afterEach(() => {
  // Also every conflict with the security policy.
  expect(problems).toEqual([])
})

const choose = (page: Page, files: Readonly<Record<string, FileBytes>>) =>
  page.locator('input').setInputFiles(
    Object.entries(files).map(([name, bytes]) => ({
      name,
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(bytes),
    })),
  )

test('loads the code for papers and citations with the first call that needs it', async ({
  page,
}) => {
  const scripts = () => requests.filter((path) => path.endsWith('.js'))
  await choose(page, { 'paper.pdf': paperPdf() })
  await page.waitForLoadState('networkidle')
  expect(scripts()).toEqual(['/page.js'])

  await page.evaluate(async () => {
    const [file] = document.querySelector('input')?.files ?? []
    if (!file) throw new Error('no file')
    const { paperId } = await window.evidence.openPaper({ name: file.name, blob: file })
    await window.evidence.drawPage({ paperId, page: 1, width: 300, priority: 'visible' })
  })
  const forPage = scripts().length
  expect(forPage).toBeGreaterThan(2)
  expect(scripts().some((path) => path.includes('evidence-worker-entry'))).toBe(true)

  const code = await page.evaluate(() =>
    window.evidence.readCitation('{}').catch((error: unknown) => String(error)),
  )
  expect(code).toContain('This is no citation')
  expect(scripts().length).toBeGreaterThan(forPage)
})

test('opens, draws, cites and tells yes, unclear and no', async ({ page }) => {
  await choose(page, {
    'paper.pdf': paperPdf(),
    'line.pdf': paperPdf({ line: 310 }),
    'value.pdf': paperPdf({ depth: '85' }),
    'locked.pdf': lockedPdf(),
    'surface.gsf': gsfFile(),
    'other.gsf': gsfFile(3),
    'cube.fits': fitsCube(),
  })
  const result = await page.evaluate(async () => {
    const { evidence } = window
    const files = new Map(
      [...(document.querySelector('input')?.files ?? [])].map((blob) => [
        blob.name,
        { name: blob.name, blob },
      ]),
    )
    const file = (name: string) => {
      const found = files.get(name)
      if (!found) throw new Error(`no ${name}`)
      return found
    }
    const progress: number[] = []
    const paper = await evidence.openPaper(file('paper.pdf'), {
      onProgress: (loaded, total) => progress.push(loaded / total),
    })
    const { paperId } = paper
    const locked = await evidence
      .openPaper(file('locked.pdf'))
      .catch((error: { code: string }) => error.code)
    const drawn = await evidence.drawPage({ paperId, page: 1, width: 612, priority: 'visible' })
    const dark = drawn.rgba.filter((value, at) => at % 4 === 0 && value < 64).length
    // The pixels go to a canvas without a change.
    const canvas = new OffscreenCanvas(drawn.region.width, drawn.region.height)
    const context = canvas.getContext('2d')
    context?.putImageData(new ImageData(drawn.rgba, drawn.region.width), 0, 0)
    const { pictures } = await evidence.listPictures(paperId)
    const picture = await evidence.readPicture({ paperId, picture: 0 })
    const { lines } = await evidence.readText(paperId, 1)
    const { citation, check } = await evidence.cite({
      kind: 'page-region',
      paperId,
      page: 1,
      area: { x: 70, y: 70, width: 150, height: 30 },
    })
    const verdicts = [check.verdict]
    for (const name of ['paper.pdf', 'line.pdf', 'value.pdf'])
      verdicts.push(
        (await evidence.check({ citation, source: { kind: 'file', file: file(name) } })).verdict,
      )
    const data = await evidence.cite({
      kind: 'data',
      file: file('surface.gsf'),
      place: {
        dataset: 0,
        axes: [
          { id: 'x', length: 40 },
          { id: 'y', length: 30 },
        ],
        components: 1,
        displayAxes: ['x', 'y'],
        fixedIndices: [],
        component: 0,
        region: { x: 4, y: 8, width: 2, height: 2 },
        measure: 'mean',
        shown: 5.5625,
      },
    })
    const changed = await evidence.check({
      citation: JSON.stringify(data.citation),
      source: { kind: 'file', file: file('other.gsf') },
    })
    const cube = await evidence.cite({
      kind: 'data',
      file: file('cube.fits'),
      place: {
        dataset: 0,
        axes: [6, 5, 4, 1].map((length, index) => ({ id: `axis-${index + 1}`, length })),
        components: 1,
        displayAxes: ['axis-1', 'axis-2'],
        fixedIndices: [
          { axisId: 'axis-3', index: 2 },
          { axisId: 'axis-4', index: 0 },
        ],
        component: 0,
        region: { x: 3, y: 4, width: 1, height: 1 },
        measure: 'sample',
        shown: 243,
      },
    })
    await evidence.closePaper(paperId)
    return {
      progress,
      pages: paper.pages.length,
      locked,
      dark,
      canvas: context !== null,
      pictures: pictures.length,
      pixel: [...picture.rgba.subarray(0, 4)],
      words: lines.map((line) => line.map(({ text }) => text).join(' ')),
      verdicts,
      data: data.check.verdict,
      changed: [changed.verdict, changed.cited?.value, changed.present?.value],
      cube: [cube.check.verdict, cube.check.present?.value, cube.check.present?.unit],
      restarts: window.evidenceRestarts,
    }
  })
  expect(result.dark).toBeGreaterThan(100)
  expect(result).toMatchObject({
    progress: [1],
    pages: 5,
    locked: 'PAPER_LOCKED',
    canvas: true,
    pictures: 3,
    pixel: [0, 0, 0, 255],
    words: ['Depth 25 nm'],
    verdicts: ['yes', 'yes', 'unclear', 'no'],
    data: 'yes',
    changed: ['no', 5.5625, 8.5625],
    cube: ['yes', 243, 'Jy/beam'],
    restarts: [],
  })
})

test('cancels a long drawing, and goes on after a restart', async ({ page }) => {
  await choose(page, { 'heavy.pdf': heavyPdf(8_000) })
  const result = await page.evaluate(async () => {
    const { evidence } = window
    const [blob] = document.querySelector('input')?.files ?? []
    if (!blob) throw new Error('no file')
    const { paperId } = await evidence.openPaper({ name: blob.name, blob })
    const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time))
    const heavy = { paperId, page: 1, width: 952, priority: 'visible' } as const
    const light = { ...heavy, page: 2, width: 100 }
    const control = new AbortController()
    const drawing = evidence.drawPage(heavy, control).catch((error: { code: string }) => error.code)
    await wait(200)
    const start = performance.now()
    control.abort()
    const cancelled = await drawing
    const told = performance.now() - start
    await evidence.drawPage(light)
    const next = performance.now() - start
    const afterCancel = [...window.evidenceRestarts]

    const stopped = evidence.drawPage(heavy).catch((error: { code: string }) => error.code)
    await wait(200)
    evidence.restart()
    const again = performance.now()
    const drawn = await evidence.drawPage(light)
    return {
      cancelled,
      told,
      next,
      afterCancel,
      stopped: await stopped,
      page: drawn.page,
      restart: performance.now() - again,
      restarts: window.evidenceRestarts,
    }
  })
  expect(result).toMatchObject({
    cancelled: 'ABORTED',
    afterCancel: [],
    stopped: 'WORKER_RESTARTED',
    page: 2,
    restarts: ['asked'],
  })
  // The page knows at once. The Worker needs a moment, far less than the drawing.
  expect(result.told).toBeLessThan(200)
  test.info().annotations.push({
    type: 'milliseconds',
    description: `next page after cancel ${result.next.toFixed()}, after restart ${result.restart.toFixed()}`,
  })
})

test('the first load of the app asks for no code of papers and citations', async ({ page }) => {
  requests.length = 0
  await page.goto('/')
  await expect(page.locator('#root > *').first()).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(requests.length).toBeGreaterThan(3)
  expect(requests.filter((path) => /(evidence|pdf|cite)[^/]*\.js$/u.test(path))).toEqual([])
})
