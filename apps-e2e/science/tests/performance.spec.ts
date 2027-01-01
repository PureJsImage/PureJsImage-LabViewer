import { scenarioArtifact } from '@pji-workbench/test-corpus'
import { expect, test } from '@playwright/test'
import { attachScenarioEvidence } from './support/scenario-evidence.js'
import { readScienceWorkbenchBaselines } from './support/science-baselines.js'
import { openSample, openWorkbench } from './support/workbench.js'

const budgets = readScienceWorkbenchBaselines().budgets

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

test.afterEach(async ({ page }, testInfo) => {
  await attachScenarioEvidence(page, testInfo, scenarioArtifact('generated.calibrated-particles'), {
    capabilities: ['source.first-useful-tile'],
  })
})

test('@performance keeps pan and zoom outside broad React rendering', async ({ page }) => {
  await openSample(page)
  const canvas = page.getByRole('img', { name: /Scientific image viewport/ })
  const box = await canvas.boundingBox()
  expect(box).not.toBeNull()
  if (box === null) return
  await page.waitForTimeout(250)
  const before = await page.evaluate(() => ({ ...window.__PJI_WORKBENCH_METRICS__ }))
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.45)
  await page.mouse.wheel(0, -280)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.53, { steps: 7 })
  await page.mouse.up({ button: 'middle' })
  await page.waitForFunction(
    (previousFrames) => window.__PJI_WORKBENCH_METRICS__.viewportFrames > previousFrames,
    before.viewportFrames,
  )
  const after = await page.evaluate(() => ({ ...window.__PJI_WORKBENCH_METRICS__ }))
  expect(after.reactRenders).toBe(before.reactRenders)
  expect(after.viewportFrames).toBeGreaterThan(before.viewportFrames)
  await expect(page.getByTestId('zoom')).not.toHaveText(/^100\s%$/u)
})

test('@performance transfers bounded tiles rather than a whole plane', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 720 })
  await openSample(page)
  await page.waitForTimeout(300)
  const metrics = await page.evaluate(() => ({ ...window.__PJI_WORKBENCH_METRICS__ }))
  expect(metrics.firstTileMilliseconds).not.toBeNull()
  expect(metrics.largestTilePixels).toBeLessThanOrEqual(budgets.largestTilePixels)
  expect(metrics.largestTilePixels).toBeLessThan(metrics.datasetPixels)
  expect(metrics.tilePixelsTransferred).toBeGreaterThan(0)
  expect(metrics.sourceBytes).toBeGreaterThan(0)
})

test('@performance reaches an interactive shell within the warm budget', async ({ browser }) => {
  // The page before this one has warmed up the server and the browser, also when this is the first
  // test of a CI job. The cache of the new page is empty, so it loads every file.
  const context = await browser.newContext()
  const page = await context.newPage()
  await openWorkbench(page)
  const interactiveMilliseconds = await page.evaluate(() => {
    const navigation = performance.getEntriesByType('navigation')[0]
    return navigation instanceof PerformanceNavigationTiming
      ? navigation.domInteractive
      : Number.POSITIVE_INFINITY
  })
  await context.close()
  expect(interactiveMilliseconds).toBeLessThan(budgets.warmShellInteractiveMilliseconds)
})

test('@performance writes down when the first screen is ready from a cold start', async ({
  browser,
}, testInfo) => {
  const times: number[] = []
  for (let visit = 0; visit < 5; visit += 1) {
    const context = await browser.newContext()
    const page = await context.newPage()
    await page.addInitScript(() => {
      const look = (): void => {
        const ready = document.querySelector('[data-workbench-ready="true"] .start button')
        if (ready === null) requestAnimationFrame(look)
        else performance.mark('first-screen')
      }
      requestAnimationFrame(look)
    })
    await page.goto('/')
    const ready = await page.waitForFunction(
      () => performance.getEntriesByName('first-screen')[0]?.startTime,
    )
    times.push((await ready.jsonValue()) ?? Number.NaN)
    await context.close()
  }
  const median = times.sort((a, b) => a - b)[2] ?? Number.NaN
  testInfo.annotations.push({ type: 'first screen', description: `${Math.round(median)} ms` })
  expect(median).toBeGreaterThan(0)
  // A shared machine says nothing about speed. The limit counts where somebody asks for it.
  if (process.env['PJI_TIMING'] === '1')
    expect(median).toBeLessThan(budgets.firstScreenMilliseconds)
})
