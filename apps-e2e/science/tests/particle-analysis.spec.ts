import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { scenarioArtifact } from '@pji-workbench/test-corpus'
import { expect, test } from '@playwright/test'
import { attachScenarioEvidence } from './support/scenario-evidence.js'
import {
  openSample,
  openWorkbench,
  panelButton,
  pointerReadout,
  saveProject,
  waitForWorkbenchSettled,
} from './support/workbench.js'

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

test.afterEach(async ({ page }, testInfo) => {
  await attachScenarioEvidence(page, testInfo, scenarioArtifact('generated.calibrated-particles'), {
    capabilities: ['analysis.components-filtering-measurements', 'results.linked-selection'],
  })
})

test('completes the keyboard-guided particle workflow with linked results and recipe replay', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await openSample(page)
  await page.getByRole('tab', { name: 'Analysis' }).focus()
  await page.keyboard.press('Enter')
  const workflow = page.getByRole('region', { name: 'Count particles', exact: true })
  await workflow.getByRole('heading', { level: 3 }).getByRole('button').focus()
  await page.keyboard.press('Enter')
  const run = workflow.getByRole('button', { name: 'Count particles', exact: true })
  // Nothing runs before the Worker checked the settings and said what they cost.
  await expect(run).toBeDisabled()
  await expect(workflow).toContainText('Checking these settings…')
  await expect(workflow).toContainText(/Needs about \S+ [kMG]?B of memory/u, { timeout: 30_000 })
  await expect(run).toBeEnabled()

  await workflow.getByText('More settings', { exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(workflow.getByRole('list', { name: 'Steps of this count' })).toContainText(
    'Find connected regions',
  )

  await workflow.getByRole('button', { name: 'Preview', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(workflow.getByText(/Preview ready in/)).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('analysis-results')).toContainText('Preview, not saved.')
  await expect(run).toBeEnabled()
  await run.focus()
  await page.keyboard.press('Enter')
  await expect(workflow.getByText(/Found \d+ objects in/u)).toBeVisible({
    timeout: 60_000,
  })

  const results = page.getByTestId('analysis-results')
  // What a threshold finds is not called a particle before a person looked at it.
  await expect(results.locator('.result-count')).toHaveText(/^\d+ objects found$/u)
  await expect(results).toContainText(
    /Connected bright pixels above the threshold(?:, split where two seem to touch)?\. Look at the image to see if each one is a particle\./u,
  )
  const particleTable = results
    .getByRole('region', { name: 'Object measurements' })
    .getByRole('table')
  await expect(particleTable).toBeVisible()
  await expect(results.getByRole('img', { name: /^Sizes of all objects\./u })).toBeVisible()
  await expect(results.getByRole('region', { name: 'Equivalent diameters' })).toContainText(
    /Median diameter\d+\.\d+ nm/u,
  )
  const firstLabel = results
    .getByRole('button', { name: /^Show object \d+ in the image$/u })
    .first()
  await firstLabel.focus()
  await page.keyboard.press('Enter')
  await expect(firstLabel).toHaveAttribute('aria-pressed', 'true')
  await workflow.getByLabel('Draw them as').selectOption('numbered')

  const headers = await particleTable.locator('thead th').allTextContents()
  const boundingXColumn = headers.findIndex((header) => header.startsWith('Box x'))
  const boundingYColumn = headers.findIndex((header) => header.startsWith('Box y'))
  const boundingWidthColumn = headers.findIndex((header) => header.startsWith('Box width'))
  const boundingHeightColumn = headers.findIndex((header) => header.startsWith('Box height'))
  expect(boundingXColumn).toBeGreaterThanOrEqual(0)
  expect(boundingYColumn).toBeGreaterThanOrEqual(0)
  expect(boundingWidthColumn).toBeGreaterThanOrEqual(0)
  expect(boundingHeightColumn).toBeGreaterThanOrEqual(0)
  const firstRow = particleTable.locator('tbody tr').first()
  const boundingX = Number(await firstRow.locator('td').nth(boundingXColumn).textContent())
  const boundingY = Number(await firstRow.locator('td').nth(boundingYColumn).textContent())
  const boundingWidth = Number(await firstRow.locator('td').nth(boundingWidthColumn).textContent())
  const boundingHeight = Number(
    await firstRow.locator('td').nth(boundingHeightColumn).textContent(),
  )
  const targetLabel = /\d+/u.exec((await firstLabel.getAttribute('aria-label')) ?? '')?.[0]
  expect(targetLabel).toMatch(/^\d+$/u)
  await page.getByRole('button', { name: 'Fit', exact: true }).click()
  await waitForWorkbenchSettled(page)
  const canvas = page.getByRole('img', { name: /Scientific image viewport/ })
  const canvasBox = await canvas.boundingBox()
  expect(canvasBox).not.toBeNull()
  if (canvasBox !== null) {
    const fittedCenterX = Number(await canvas.getAttribute('data-camera-center-x'))
    const fittedCenterY = Number(await canvas.getAttribute('data-camera-center-y'))
    const fittedZoom = Number(await canvas.getAttribute('data-camera-zoom'))
    await page.mouse.move(
      canvasBox.x +
        canvasBox.width / 2 +
        (boundingX + boundingWidth / 2 - fittedCenterX) * fittedZoom,
      canvasBox.y +
        canvasBox.height / 2 +
        (boundingY + boundingHeight / 2 - fittedCenterY) * fittedZoom,
    )
    await page.mouse.wheel(0, -1_500)
    await waitForWorkbenchSettled(page)
    await expect
      .poll(async () => Number(await canvas.getAttribute('data-overlay-tile-count')), {
        message: `overlay=${await canvas.getAttribute('data-analysis-overlay')} view=${await canvas.getAttribute('data-analysis-overlay-view')} status=${await pointerReadout(page).textContent()}`,
      })
      .toBeGreaterThan(0)
    const cameraCenterX = Number(await canvas.getAttribute('data-camera-center-x'))
    const cameraCenterY = Number(await canvas.getAttribute('data-camera-center-y'))
    const cameraZoom = Number(await canvas.getAttribute('data-camera-zoom'))
    expect(cameraZoom).toBeGreaterThan(1)
    await canvas.click({ position: { x: 4, y: 4 } })
    await expect(firstLabel).toHaveAttribute('aria-pressed', 'false')
    await waitForWorkbenchSettled(page)
    let linkedFromViewport = false
    for (let y = boundingY; y < boundingY + boundingHeight && !linkedFromViewport; y += 1) {
      for (let x = boundingX; x < boundingX + boundingWidth; x += 1) {
        await canvas.click({
          position: {
            x: canvasBox.width / 2 + (x + 0.5 - cameraCenterX) * cameraZoom,
            y: canvasBox.height / 2 + (y + 0.5 - cameraCenterY) * cameraZoom,
          },
        })
        linkedFromViewport = (await canvas.getAttribute('data-last-hit-label')) === targetLabel
        if (linkedFromViewport) break
      }
    }
    expect({
      linkedFromViewport,
      lastHitLabel: await canvas.getAttribute('data-last-hit-label'),
      targetLabel,
    }).toEqual({ linkedFromViewport: true, lastHitLabel: targetLabel, targetLabel })
    await expect(firstLabel).toHaveAttribute('aria-pressed', 'true')
  }

  const firstDownloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export CSV', exact: true }).click()
  const firstDownload = await firstDownloadPromise
  const firstPath = await firstDownload.path()
  expect(firstPath).not.toBeNull()
  const secondDownloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export CSV', exact: true }).click()
  const secondDownload = await secondDownloadPromise
  const secondPath = await secondDownload.path()
  expect(secondPath).not.toBeNull()
  if (firstPath !== null && secondPath !== null) {
    const firstCsv = await readFile(firstPath, 'utf8')
    const secondCsv = await readFile(secondPath, 'utf8')
    expect(firstCsv).toBe(secondCsv)
    expect(firstCsv).toContain('pixelArea')
    expect(firstCsv).toContain('physicalArea')
  }

  const recipeDownloadPromise = page.waitForEvent('download')
  await workflow.getByRole('button', { name: 'Save as a recipe' }).click()
  const recipeDownload = await recipeDownloadPromise
  expect(recipeDownload.suggestedFilename()).toBe('particle-analysis.recipe.json')
  const recipePath = await recipeDownload.path()
  expect(recipePath).not.toBeNull()
  if (recipePath !== null) {
    const recipe = JSON.parse(await readFile(recipePath, 'utf8')) as {
      readonly operations?: readonly { readonly actionId?: string }[]
    }
    expect(recipe.operations?.[0]?.actionId).toBe('analysis.graph.request-execute')
  }
  await workflow.getByRole('button', { name: 'Open in Scripts' }).click()
  const scriptDialog = page.getByRole('dialog', { name: 'Script Studio' })
  await expect(scriptDialog).toContainText('Recipe')
  await expect(scriptDialog).toContainText('analysis.graph.request-execute')
  await expect(scriptDialog).toContainText('"actionVersion": 1')

  const accessibility = await new AxeBuilder({ page })
    .include('.analysis-tab')
    .include('.results')
    .analyze()
  expect(
    accessibility.violations.filter(({ impact }) => impact === 'critical' || impact === 'serious'),
  ).toEqual([])
  await scriptDialog.getByRole('button', { name: 'Close Script Studio' }).click()
  await saveProject(page)
  await page.reload()
  await waitForWorkbenchSettled(page)
  await panelButton(page, 'Results').click()
  await page.getByRole('tab', { name: 'Steps' }).click()
  await expect(page.getByRole('region', { name: 'Analysis output' })).toContainText(
    'Filter and measure particles',
  )
})
