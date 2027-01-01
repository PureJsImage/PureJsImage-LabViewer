import { scenarioArtifact } from '@pji-workbench/test-corpus'
import { expect, test } from '@playwright/test'
import { bandFile } from '../../../packages/imaging/tests/evidence-files.js'
import { openFiles } from './support/regions.js'
import { attachScenarioEvidence } from './support/scenario-evidence.js'
import {
  chooseFromMenu,
  openSample,
  openWorkbench,
  panelButton,
  pointerReadout,
  waitForWorkbenchSettled,
} from './support/workbench.js'

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

test.afterEach(async ({ page }, testInfo) => {
  await attachScenarioEvidence(page, testInfo, scenarioArtifact('generated.calibrated-particles'), {
    capabilities: [
      'source.reader-dataset',
      'source.axes-components-calibration-metadata',
      'viewport.navigation-value-readout',
    ],
  })
})

test('opens a real worker-hosted sample with calibrated numeric cursor values', async ({
  page,
}) => {
  await openSample(page)
  const info = page.getByTestId('file-info')
  await expect(info).toContainText('Gwyddion Simple Field file')
  await expect(info).toContainText('X2048 px420 pm eachY1536 px420 pm each')
  await expect(page.getByRole('status', { name: 'Workbench status' })).toContainText(
    '420 pm per pixel, from the file',
  )
  const canvas = page.getByRole('img', { name: /Scientific image viewport/ })
  const box = await canvas.boundingBox()
  expect(box).not.toBeNull()
  if (box === null) return
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await expect(pointerReadout(page)).toHaveText(/x .+ nm.*y .+ nm.*Pixel \d+, \d+.*Value/u)
  await page.getByRole('tab', { name: 'Display' }).click()
  await expect(page.getByLabel('Display range')).toHaveValue('auto')
  // There is only one channel, so there is nothing to choose.
  await expect(page.getByLabel('Channel')).toHaveCount(0)
  await expect(page.getByLabel('Plane axes')).toHaveCount(0)
})

test('rejects insecure remote URLs with range guidance and retains the workspace', async ({
  page,
}) => {
  await openSample(page)
  await chooseFromMenu(page, 'Open', 'Web address')
  await page.getByRole('textbox', { name: 'Address' }).fill('http://example.com/image.mrc')
  await page.getByRole('dialog').getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Remote sources must use HTTPS')
  await expect(page.getByRole('alert')).toContainText('The image before is still open.')
  await expect(page.getByRole('img', { name: /Scientific image viewport/ })).toBeVisible()
})

test('draws no lines between the tiles of an image, at any zoom', async ({ page }) => {
  await openFiles(page, new File([bandFile()], 'bands.gsf'))
  const image = page.getByRole('img', { name: /Scientific image viewport/u })
  for (const key of ['', '+', '+', '-', '-', '-', '-']) {
    if (key !== '') await image.press(key)
    await waitForWorkbenchSettled(page)
    // The middle of the picture has one value, so it has one color.
    const colors = await image.evaluate((element) => {
      const canvas = element as HTMLCanvasElement
      const { cameraCenterX, cameraCenterY, cameraZoom } = canvas.dataset
      const scale = (canvas.width / canvas.getBoundingClientRect().width) * Number(cameraZoom)
      const x = (at: number) => canvas.width / 2 + (at - Number(cameraCenterX)) * scale
      const y = (at: number) => canvas.height / 2 + (at - Number(cameraCenterY)) * scale
      const [left, right] = [Math.max(0, x(20)), Math.min(canvas.width, x(880))]
      // The scale bar lies at the bottom of the same canvas.
      const [top, bottom] = [Math.max(0, y(60)), Math.min(canvas.height - 80, y(640))]
      const part = canvas.getContext('2d')?.getImageData(left, top, right - left, bottom - top)
      return [...new Set(new Uint32Array(part?.data.buffer ?? new ArrayBuffer(0)))].length
    })
    expect(colors, `zoom ${await image.getAttribute('data-camera-zoom')}`).toBe(1)
  }
})

test('keeps the image on the screen in the frame in which a panel opens', async ({ page }) => {
  await openSample(page)
  const image = page.getByRole('img', { name: /Scientific image viewport/u })
  // This observer comes after the one of the Lab, in the same frame and before the page is drawn.
  const light = image.evaluate(
    (canvas) =>
      new Promise<number>((resolve) => {
        if (!(canvas instanceof HTMLCanvasElement)) throw new Error('The image is no canvas.')
        let first = true
        new ResizeObserver(() => {
          if (first) {
            first = false
            return
          }
          const pixels = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height)
          resolve(
            pixels?.data.reduce(
              (most, value, at) => (at % 4 === 3 ? most : Math.max(most, value)),
              0,
            ) ?? 0,
          )
        }).observe(canvas)
      }),
  )
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  await panelButton(page, 'Files').click()
  expect(await light).toBeGreaterThan(100)
})
