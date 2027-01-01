import { scenarioArtifact } from '@pji-workbench/test-corpus'
import { expect, test } from '@playwright/test'
import { attachScenarioEvidence } from './support/scenario-evidence.js'
import {
  chooseImageTool,
  openSample,
  openWorkbench,
  panelButton,
  saveProject,
  waitForWorkbenchSettled,
} from './support/workbench.js'

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

test.afterEach(async ({ page }, testInfo) => {
  await attachScenarioEvidence(page, testInfo, scenarioArtifact('generated.calibrated-particles'), {
    capabilities: ['roi.all-types-and-units'],
  })
})

test('draws a region and pins its histogram', async ({ page }) => {
  await openSample(page)
  await page.getByRole('tab', { name: 'Measure' }).click()
  await page.getByRole('button', { name: 'Rectangle', exact: true }).click()
  const canvas = page.getByRole('img', { name: /Scientific image viewport/ })
  const box = await canvas.boundingBox()
  expect(box).not.toBeNull()
  if (box === null) return
  await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.45)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.58, box.y + box.height * 0.58)
  await page.mouse.up()
  await expect(
    page.getByRole('list', { name: 'Regions of interest' }).getByRole('listitem'),
  ).toHaveCount(1)
  await expect(page.getByRole('region', { name: 'Rectangle 1', exact: true })).toContainText(
    /Mean \d/u,
  )
  await page.getByRole('tab', { name: 'Analysis', exact: true }).click()
  await page.getByRole('button', { name: 'Histogram', exact: true }).click()
  await expect(page.getByTestId('analysis-results')).toContainText('Histogram')
  await expect(page.getByTestId('analysis-results')).toContainText('Rectangle 1')
  const output = page.getByRole('region', { name: 'Analysis output' })
  await output.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Keep in project', exact: true }).click()
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible()
  await panelButton(page, 'Files').click()
  await expect(page.getByRole('region', { name: 'Files', exact: true })).toContainText(
    /Kept results.*Histogram/u,
  )
})

test('creates every ROI geometry with calibrated measurements', async ({ page }) => {
  test.setTimeout(60_000)
  await openSample(page)
  await page.getByRole('tab', { name: 'Measure' }).click()
  const canvas = page.getByRole('img', { name: /Scientific image viewport/u })
  const tools = ['Line', 'Polyline', 'Rectangle', 'Ellipse', 'Polygon', 'Point'] as const

  for (const [index, tool] of tools.entries()) {
    await chooseImageTool(page, tool)
    const box = await canvas.boundingBox()
    if (box === null) throw new Error('Scientific viewport disappeared while drawing ROIs.')
    const start = {
      x: box.x + box.width * (0.32 + index * 0.025),
      y: box.y + box.height * (0.34 + index * 0.025),
    }
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(start.x + 36, start.y + 28)
    await page.mouse.up()
    if (tool === 'Polyline' || tool === 'Polygon') {
      await page.mouse.click(start.x, start.y + 40)
      await page.mouse.click(start.x - 30, start.y + 10)
      await page.keyboard.press('Enter')
    }
    await expect(
      page.getByRole('list', { name: 'Regions of interest' }).getByRole('listitem'),
    ).toHaveCount(index + 1)
    await expect(page.getByRole('button', { name: 'Move', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  }

  const regions = page.getByRole('list', { name: 'Regions of interest' })
  await expect(regions.getByRole('listitem')).toHaveCount(tools.length)
  for (const tool of tools) await expect(regions).toContainText(`${tool} 1`)
  await expect(regions.getByRole('listitem').filter({ hasText: /^Line 1/u })).toContainText(
    /[nµ]m$/u,
  )
})

test('calibrates from a known line, measures in physical units, and reloads the override', async ({
  page,
}) => {
  await openSample(page)
  await page.getByRole('tab', { name: 'Measure' }).click()
  await page.getByRole('button', { name: 'Line', exact: true }).click()
  const canvas = page.getByRole('img', { name: /Scientific image viewport/ })
  const box = await canvas.boundingBox()
  expect(box).not.toBeNull()
  if (box === null) return
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5)
  await page.mouse.up()
  await page.getByRole('button', { name: 'Change', exact: true }).click()
  const form = page.getByRole('form', { name: 'Pixel size' })
  await expect(form).toContainText('The line gives the same size across and down.')
  await form.getByLabel('Across').fill('1')
  await form.getByLabel('Down').fill('3')
  await form.getByRole('button', { name: 'Set pixel size' }).click()
  await page.getByRole('button', { name: 'Change', exact: true }).click()
  await expect(form).toContainText(
    'Pixels are not square now. The line gives them one size, the same across and down.',
  )
  await page.getByLabel('Known line distance').fill('10')
  await page.getByRole('button', { name: 'Calibrate from selected line' }).click()
  await expect(page.getByRole('status', { name: 'Workbench status' })).toContainText('set by you')
  await expect(page.getByRole('list', { name: 'Regions of interest' })).toContainText('10 nm')
  await saveProject(page)
  await page.reload()
  await waitForWorkbenchSettled(page)
  await expect(page.getByRole('status', { name: 'Workbench status' })).toContainText('set by you')
})
