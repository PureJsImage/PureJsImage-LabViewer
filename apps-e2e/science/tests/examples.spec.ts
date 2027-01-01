import { scenarioArtifact, scenarioTestArtifacts } from '@pji-workbench/test-corpus'
import { expect, test } from '@playwright/test'
import { attachScenarioEvidence } from './support/scenario-evidence.js'
import {
  openLegacyAnalysisControls,
  openWorkbench,
  panelButton,
  renameProject,
  saveProject,
  waitForWorkbenchSettled,
} from './support/workbench.js'

const prScenarios = scenarioTestArtifacts(['pr'])

/** What the status bar says about the size of a pixel. Older records write "0.42 nm/px". */
function scaleText(calibration: string): string {
  if (/no machine-readable calibration/iu.test(calibration)) return 'No pixel size in this file'
  const first = calibration.split(' · ')[0] ?? calibration
  const size = /^([\d.]+) nm\/px$/u.exec(first)?.[1]
  if (size === undefined) return `${first}, from the file`
  const [value, unit] = Number(size) < 1 ? [Number(size) * 1000, 'pm'] : [Number(size), 'nm']
  return `${Number(value.toPrecision(4))} ${unit} per pixel, from the file`
}

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

test('the validated PR scenario artifact set exactly drives the enabled gallery', async ({
  page,
}) => {
  await panelButton(page, 'Examples').click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  // The linked EDS files are no scenario. They have a card of their own.
  await expect(gallery).toContainText(`${prScenarios.length + 1} examples`)
  await expect(gallery.locator('.example-card')).toHaveCount(prScenarios.length + 1)
  await expect(gallery.getByRole('article', { name: 'Linked EDS counts' })).toHaveCount(1)

  for (const artifact of prScenarios) {
    const card = gallery.locator('.example-card').filter({ hasText: artifact.scenarioTitle })
    await expect(card).toHaveCount(1)
    await expect(card).toContainText(artifact.metadata.modality)
    await expect(card).toContainText(artifact.fixture.format)
    await expect(card).toContainText(artifact.metadata.calibration)
    await expect(card).toContainText(artifact.metadata.licenseId)
  }
})

// paper-app.spec.ts opens the paper. It has no dataset and no first tile.
const imageScenarios = prScenarios.filter(({ fixture }) => fixture.format !== 'PDF')
for (const artifact of imageScenarios) {
  test(`@scenario opens ${artifact.scenarioId} from its normalized artifact`, async ({
    browserName,
    page,
  }, testInfo) => {
    test.skip(
      browserName === 'webkit' && artifact.scenarioId === 'cdc.staph-aureus-sem',
      'WebKit hangs applying the committed JPEG connected-components preset; Chromium and Firefox still cover this scenario.',
    )
    test.setTimeout(90_000)
    try {
      await panelButton(page, 'Examples').click()
      const gallery = page.getByRole('dialog', { name: 'Example library' })
      await gallery.getByRole('searchbox', { name: 'Search' }).fill(artifact.scenarioTitle)
      const card = gallery.locator('.example-card').filter({ hasText: artifact.scenarioTitle })
      await card
        .getByRole('button', {
          name: artifact.initialAnalysis === undefined ? 'Open example' : 'Open analyzed example',
          exact: true,
        })
        .click()
      await expect(gallery).toBeHidden({ timeout: 30_000 })
      const sourceName = artifact.fixture.files[0]?.split('/').at(-1)
      // The dialog closes before the file is here. Wait for the source, then for its tiles.
      if (sourceName !== undefined)
        await expect(page.locator('.dataset-breadcrumb')).toContainText(sourceName, {
          timeout: 30_000,
        })
      // The 3260 x 2646 JPEG needs more than 5 s in Firefox under load to draw all its tiles.
      // It was quicker only while the start page had loaded the same file before the click.
      await expect(page.locator('[data-workbench-ready]')).toHaveAttribute(
        'data-render-settled',
        'true',
        { timeout: 30_000 },
      )
      await waitForWorkbenchSettled(page)
      await expect(page.getByRole('img', { name: /Scientific image viewport/u })).toBeVisible()
      await expect(page.getByRole('status', { name: 'Workbench status' })).toContainText(
        scaleText(artifact.metadata.calibration),
      )
      if (artifact.initialAnalysis !== undefined) {
        await expect(page.locator('.result-count')).toHaveText(
          /^(?:\d+ connected regions|\d+ particles counted|Histogram)$/u,
        )
        await expect(page.getByRole('tab', { name: 'Results', exact: true })).toHaveAttribute(
          'aria-selected',
          'true',
        )
      }

      await expect
        .poll(
          async () => {
            const metrics = await page.evaluate(() =>
              Reflect.get(window, '__PJI_WORKBENCH_METRICS__'),
            )
            return metrics.firstTileMilliseconds
          },
          { timeout: Math.max(5_000, artifact.budgets.maxFirstUsefulTileMilliseconds + 1_000) },
        )
        .not.toBeNull()
      const metrics = await page.evaluate(() => Reflect.get(window, '__PJI_WORKBENCH_METRICS__'))
      expect(metrics.sourceBytes).toBeLessThanOrEqual(artifact.budgets.maxSourceBytes)
      expect(metrics.firstTileMilliseconds).toBeLessThanOrEqual(
        artifact.budgets.maxFirstUsefulTileMilliseconds,
      )
    } finally {
      await attachScenarioEvidence(page, testInfo, artifact, {
        capabilities: [
          'source.reader-dataset',
          'source.axes-components-calibration-metadata',
          'source.first-useful-tile',
        ],
      })
    }
  })
}

test('loads only thumbnails of the examples before a click', async ({ page }) => {
  const requested: string[] = []
  page.on('request', (request) => requested.push(new URL(request.url()).pathname))
  await page.reload()
  await panelButton(page, 'Examples').click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  await expect(gallery.locator('.example-card').first()).toContainText('Gold nanoparticles')
  await expect(
    gallery.getByRole('img', { name: 'Microtubules in a HeLa cell preview' }),
  ).toBeVisible()
  expect(requested.filter((path) => path.startsWith('/examples/corpus/'))).toEqual([])
  expect(requested.filter((path) => /\.(gsf|mi|fits|tif|pdf|nrrd)$/u.test(path))).toEqual([])
})

for (const id of [
  'sytwu.gold-hrtem',
  'rankl.keysight-grid',
  'cordiner.titan-ch3cn',
  'morone.tubulin',
]) {
  test(`@scenario runs the file check of ${id} against the opened file`, async ({ page }) => {
    const artifact = scenarioArtifact(id)
    await panelButton(page, 'Examples').click()
    const gallery = page.getByRole('dialog', { name: 'Example library' })
    await gallery.getByRole('searchbox', { name: 'Search' }).fill(artifact.scenarioTitle)
    await gallery
      .locator('.example-card')
      .filter({ hasText: artifact.scenarioTitle })
      .getByRole('button', { name: 'Show the script' })
      .click()
    const studio = page.getByRole('dialog', { name: 'Script Studio' })
    await studio.getByRole('tab', { name: 'Tests' }).click()
    await expect(studio.getByText(id, { exact: true })).toBeVisible()
    await studio.getByRole('button', { name: 'Test', exact: true }).click()
    await expect(studio).toContainText('1 test passed.', { timeout: 15_000 })
  })
}

test('@scenario checks the HeLa height grid in Script Studio', async ({ page }, testInfo) => {
  const artifact = scenarioArtifact('zenodo.hela-z')
  try {
    await panelButton(page, 'Examples').click()
    const gallery = page.getByRole('dialog', { name: 'Example library' })
    await gallery.getByRole('searchbox', { name: 'Search' }).fill('topography')
    const card = gallery.locator('.example-card').filter({ hasText: artifact.scenarioTitle })
    await card.getByRole('button', { name: 'Show the script' }).click()
    const studio = page.getByRole('dialog', { name: 'Script Studio' })
    await studio.getByRole('tab', { name: 'Tests' }).click()
    await expect(studio.getByText('zenodo.hela-z', { exact: true })).toBeVisible()
    await studio.getByRole('button', { name: 'Test', exact: true }).click()
    await expect(studio).toContainText('1 test passed.', { timeout: 15_000 })
  } finally {
    await attachScenarioEvidence(page, testInfo, artifact, {
      capabilities: ['scripts.sandbox-recipe-replay'],
    })
  }
})

test('replays a bundled real source and its committed analysis after reload', async ({ page }) => {
  const artifact = prScenarios.find(({ scenarioId }) => scenarioId === 'cdc.ecoli-sem')
  expect(artifact).toBeDefined()
  if (artifact === undefined) return

  await panelButton(page, 'Examples').click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  await gallery.getByRole('searchbox', { name: 'Search' }).fill(artifact.scenarioTitle)
  await gallery
    .locator('.example-card')
    .filter({ hasText: artifact.scenarioTitle })
    .getByRole('button', { name: 'Open analyzed example', exact: true })
    .click()
  await expect(gallery).toBeHidden({ timeout: 30_000 })
  await waitForWorkbenchSettled(page)
  await expect(page.locator('.result-count')).toHaveText('152 connected regions')
  await renameProject(page, 'Reviewed real SEM')
  await saveProject(page)

  await page.reload()

  await expect(page.getByLabel('Project name')).toHaveValue('Reviewed real SEM')
  await expect(page.locator('.dataset-breadcrumb')).toContainText('e-coli-sem.gsf')
  await expect(page.getByRole('img', { name: /Scientific image viewport/u })).toBeVisible()
  await expect(page.getByRole('status', { name: 'Workbench status' })).toContainText(
    'No pixel size in this file',
  )
  await openLegacyAnalysisControls(page)
  await expect(page.getByTestId('analysis-inspector')).toContainText(
    'Replayed saved numerical analysis',
    { timeout: 15_000 },
  )
  // The numbers are back too, and not only the picture.
  await panelButton(page, 'Results').click()
  await expect(page.locator('.result-count')).toHaveText('152 connected regions')
  await expect(page.getByRole('region', { name: 'Object measurements' })).toBeVisible()
})

test('sets the view of an example that is opened twice', async ({ page }) => {
  for (let time = 0; time < 2; time += 1) {
    await panelButton(page, 'Examples').click()
    await page
      .getByRole('dialog', { name: 'Example library' })
      .locator('.example-card')
      .filter({ hasText: 'Titan, seen by ALMA' })
      .getByRole('button', { name: 'Open example', exact: true })
      .click()
  }
  await expect(page.getByRole('region', { name: 'Spectrum', exact: true })).toContainText(
    'Spectrum of pixel 24, 38',
  )
  await waitForWorkbenchSettled(page)
  await expect(page.getByRole('region', { name: 'Spectrum', exact: true })).toBeVisible()
})
