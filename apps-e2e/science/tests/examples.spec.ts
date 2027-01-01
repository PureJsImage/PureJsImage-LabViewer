import { readFileSync } from 'node:fs'
import { scenarioArtifact, scenarioTestArtifacts } from '@pji-workbench/test-corpus'
import { expect, test } from '@playwright/test'
import { attachScenarioEvidence } from './support/scenario-evidence.js'
import {
  openLegacyAnalysisControls,
  openWorkbench,
  waitForWorkbenchSettled,
} from './support/workbench.js'

const prScenarios = scenarioTestArtifacts(['pr'])
const imagingPackage = JSON.parse(
  readFileSync(new URL('../../../packages/imaging/package.json', import.meta.url), 'utf8'),
) as { readonly dependencies: { readonly purejsimage: string } }
// Before 0.34.0 the library refuses the MI height map and gives the FITS sky axes no step.
const newLibrary = Number(imagingPackage.dependencies.purejsimage.split('.')[1]) >= 34

/** What the status bar says about pixel size for the files from the corpus. */
const corpusStatus: Readonly<Record<string, string>> = {
  'sytwu.gold-hrtem': '20.2455148101 pm/px',
  'rankl.keysight-grid': 'Uncalibrated',
  'cordiner.titan-ch3cn': newLibrary ? '0.000006944444444444 deg/px' : 'Uncalibrated',
  'morone.tubulin': '0.03422835811939953 µm/px',
}

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

test('the validated PR scenario artifact set exactly drives the enabled gallery', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Examples mode' }).click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  await expect(gallery).toContainText(`${prScenarios.length} ready`)
  await expect(gallery.locator('.example-card')).toHaveCount(prScenarios.length)

  for (const artifact of prScenarios) {
    const card = gallery.locator('.example-card').filter({ hasText: artifact.scenarioTitle })
    await expect(card).toHaveCount(1)
    await expect(card).toContainText(artifact.metadata.modality)
    await expect(card).toContainText(artifact.fixture.format)
    await expect(card).toContainText(artifact.metadata.calibration)
    await expect(card).toContainText(artifact.metadata.licenseId)
  }
})

for (const artifact of prScenarios) {
  test(`@scenario opens ${artifact.scenarioId} from its normalized artifact`, async ({
    browserName,
    page,
  }, testInfo) => {
    test.skip(
      artifact.scenarioId === 'rankl.keysight-grid' && !newLibrary,
      'purejsimage before 0.34.0 cannot open this MI file.',
    )
    test.skip(
      browserName === 'webkit' && artifact.scenarioId === 'cdc.staph-aureus-sem',
      'WebKit hangs applying the committed JPEG connected-components preset; Chromium and Firefox still cover this scenario.',
    )
    test.setTimeout(90_000)
    try {
      await page.getByRole('button', { name: 'Examples mode' }).click()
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
        await expect(
          page.getByRole('button', {
            name: `${sourceName} ${artifact.fixture.kind === 'bundled' ? 'example' : 'generated'}`,
          }),
        ).toBeVisible({ timeout: 30_000 })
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
        corpusStatus[artifact.scenarioId] ??
          (/no machine-readable calibration/iu.test(artifact.metadata.calibration)
            ? 'Uncalibrated'
            : (artifact.metadata.calibration.split(' · ')[0] ?? artifact.metadata.calibration)),
      )
      if (artifact.initialAnalysis !== undefined) {
        await expect(page.locator('.analysis-message, .result-count').first()).toContainText(
          /Analysis completed|Counted \d+|particles counted/u,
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
  await page.getByRole('button', { name: 'Examples mode' }).click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  await expect(gallery.locator('.example-card').first()).toContainText('Gold nanoparticles')
  await expect(
    gallery.getByRole('img', { name: 'Microtubules in a HeLa cell preview' }),
  ).toBeVisible()
  expect(requested.filter((path) => path.startsWith('/examples/corpus/'))).toEqual([])
  expect(requested.filter((path) => /\.(gsf|mi|fits|tif|pdf|nrrd)$/u.test(path))).toEqual([])
})

for (const id of Object.keys(corpusStatus)) {
  test(`@scenario runs the file check of ${id} against the opened file`, async ({ page }) => {
    test.skip(id === 'rankl.keysight-grid' && !newLibrary, 'Needs purejsimage 0.34.0.')
    const artifact = scenarioArtifact(id)
    await page.getByRole('button', { name: 'Examples mode' }).click()
    const gallery = page.getByRole('dialog', { name: 'Example library' })
    await gallery.getByRole('searchbox', { name: 'Search' }).fill(artifact.scenarioTitle)
    await gallery
      .locator('.example-card')
      .filter({ hasText: artifact.scenarioTitle })
      .getByRole('button', { name: 'Run workflow' })
      .click()
    const studio = page.getByRole('dialog', { name: 'Script Studio' })
    await expect(studio).toContainText(`Tests · ${id}`)
    await studio.getByRole('button', { name: 'Test', exact: true }).click()
    await expect(studio).toContainText('1 deterministic test(s) passed.', { timeout: 15_000 })
  })
}

test('@scenario checks the HeLa height grid in Script Studio', async ({ page }, testInfo) => {
  const artifact = scenarioArtifact('zenodo.hela-z')
  try {
    await page.getByRole('button', { name: 'Examples mode' }).click()
    const gallery = page.getByRole('dialog', { name: 'Example library' })
    await gallery.getByRole('searchbox', { name: 'Search' }).fill('topography')
    const card = gallery.locator('.example-card').filter({ hasText: artifact.scenarioTitle })
    await card.getByRole('button', { name: 'Run workflow' }).click()
    const studio = page.getByRole('dialog', { name: 'Script Studio' })
    await expect(studio).toContainText('Tests · zenodo.hela-z')
    await studio.getByRole('button', { name: 'Test', exact: true }).click()
    await expect(studio).toContainText('1 deterministic test(s) passed.', { timeout: 15_000 })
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

  await page.getByRole('button', { name: 'Examples mode' }).click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  await gallery.getByRole('searchbox', { name: 'Search' }).fill(artifact.scenarioTitle)
  await gallery
    .locator('.example-card')
    .filter({ hasText: artifact.scenarioTitle })
    .getByRole('button', { name: 'Open analyzed example', exact: true })
    .click()
  await expect(gallery).toBeHidden({ timeout: 30_000 })
  await waitForWorkbenchSettled(page)
  await expect(page.locator('.analysis-message, .result-count').first()).toContainText(
    /Analysis completed|Counted \d+|particles counted/u,
  )
  await page.getByLabel('Project title').fill('Reviewed real SEM')
  await page.getByLabel('Project title').blur()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible()

  await page.reload()

  await expect(page.getByLabel('Project title')).toHaveValue('Reviewed real SEM')
  await expect(page.getByRole('button', { name: 'e-coli-sem.gsf example' })).toBeVisible()
  await expect(page.getByRole('img', { name: /Scientific image viewport/u })).toBeVisible()
  await expect(page.getByRole('status', { name: 'Workbench status' })).toContainText('Uncalibrated')
  await page.getByRole('tab', { name: 'Analysis' }).click()
  await openLegacyAnalysisControls(page)
  await expect(page.getByText(/Replayed saved numerical analysis/u)).toBeVisible({
    timeout: 15_000,
  })
})
