import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { scenarioArtifact } from '@pji-workbench/test-corpus'
import { expect, type Page, test } from '@playwright/test'
import { gsfFile } from '../../../packages/imaging/tests/evidence-files.js'
import { draw, dropFiles, openFiles, openMeasureTab } from './support/regions.js'
import { attachScenarioEvidence } from './support/scenario-evidence.js'
import {
  chooseFromMenu,
  openAnalysisTask,
  openSample,
  openWorkbench,
  panelButton,
} from './support/workbench.js'

const THEMES = ['Light theme', 'Dark theme'] as const

/**
 * All rules in the light theme. The dark one has the same page with other colors, so only the
 * rules that look at colors ask again.
 */
function scan(page: Page, theme: (typeof THEMES)[number]): AxeBuilder {
  const builder = new AxeBuilder({ page })
  return theme === 'Light theme'
    ? builder
    : builder.withRules(['color-contrast', 'link-in-text-block'])
}

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

test.afterEach(async ({ page }, testInfo) => {
  await attachScenarioEvidence(page, testInfo, scenarioArtifact('generated.calibrated-particles'), {
    capabilities: ['accessibility.keyboard'],
  })
})

test('@a11y the first screen and the library have no problem in both themes', async ({ page }) => {
  // One example does not load, and another one is still on its way.
  await page.route('**/examples/corpus/titan-ch3cn.fits', (route) => route.abort())
  await page.route('**/examples/corpus/image_7.mi', () => new Promise(() => undefined))
  const start = page.locator('.start')
  const titan = start.getByRole('listitem').filter({ hasText: 'Titan, seen by ALMA' })
  const library = page.getByRole('dialog', { name: 'Example library' })
  const trigger = panelButton(page, 'Examples')
  for (const theme of THEMES) {
    await page.getByRole('button', { name: theme, exact: true }).click()
    await titan.getByRole('button', { name: 'Titan, seen by ALMA' }).click()
    await expect(titan.getByRole('alert')).toBeVisible()
    await page.mouse.move(0, 0)
    expect.soft(await allProblems(page, theme, 'body', '.start'), `failed, ${theme}`).toEqual([])
    await start.getByRole('button', { name: 'Step height grid' }).click()
    await expect(titan.getByRole('alert')).toBeHidden()
    expect.soft(await allProblems(page, theme, '.start', '.start'), `opening, ${theme}`).toEqual([])
    await trigger.click()
    await expect(page.getByRole('searchbox', { name: 'Search' })).toBeFocused()
    await library.getByRole('button', { name: 'About' }).first().click()
    await expect(library.getByText('What you learn').first()).toBeVisible()
    expect
      .soft(await allProblems(page, theme, 'body', '.example-gallery'), `library, ${theme}`)
      .toEqual([])
    // The first Escape stops the example that is on its way, and the second one closes the library.
    await page.keyboard.press('Escape')
    await expect(start.getByText(/^Opening/u)).toHaveCount(0)
    await expect(library).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(library).toBeHidden()
    await expect(trigger).toBeFocused()
  }
})

test('@a11y the Display tab and the menus have no serious violations in both themes', async ({
  page,
}) => {
  await openSample(page)
  await page.getByRole('button', { name: 'Contrast', exact: true }).click()
  await expect(page.getByRole('img', { name: /^Values of this plane/u })).toBeVisible()
  for (const theme of THEMES) {
    await page.getByRole('button', { name: theme, exact: true }).click()
    for (const menu of ['Open', 'Project', 'More']) {
      await page.getByRole('button', { name: menu, exact: true }).click()
      await expect(page.getByRole('menu', { name: menu })).toBeVisible()
      expect(await seriousProblems(scan(page, theme)), `${menu}, ${theme}`).toEqual([])
      await page.keyboard.press('Escape')
    }
  }
})

test('@a11y project and remote-source dialogs have no serious violations', async ({ page }) => {
  await chooseFromMenu(page, 'Project', 'Open project')
  const projectsResults = await new AxeBuilder({ page }).include('.url-dialog').analyze()
  expect(
    projectsResults.violations.filter(
      ({ impact }) => impact === 'critical' || impact === 'serious',
    ),
  ).toEqual([])
  await page
    .getByRole('dialog', { name: 'Saved projects' })
    .getByRole('button', {
      name: 'Close',
    })
    .click()

  await chooseFromMenu(page, 'Open', 'Web address')
  const remoteResults = await new AxeBuilder({ page }).include('.url-dialog').analyze()
  expect(
    remoteResults.violations.filter(({ impact }) => impact === 'critical' || impact === 'serious'),
  ).toEqual([])
})

test('@a11y agent setup and chat have no serious violations', async ({ page }) => {
  await panelButton(page, 'Agent').click()
  const settings = page.getByRole('dialog', { name: 'Agent settings' })
  await expect(settings.getByLabel('OpenRouter key')).toBeFocused()
  const settingsResults = await new AxeBuilder({ page })
    .include('.science-agent-settings')
    .analyze()
  expect(
    settingsResults.violations.filter(
      ({ impact }) => impact === 'critical' || impact === 'serious',
    ),
  ).toEqual([])

  await page.keyboard.press('Escape')
  await expect(settings).toBeHidden()
  await expect(page.getByLabel('Request or follow-up')).toBeFocused()
  const chatResults = await new AxeBuilder({ page }).include('.science-agent').analyze()
  expect(
    chatResults.violations.filter(({ impact }) => impact === 'critical' || impact === 'serious'),
  ).toEqual([])

  await page.getByRole('button', { name: 'Agent history' }).click()
  const history = page.getByRole('dialog', { name: 'Lab Assistant history' })
  await expect(history).toBeVisible()
  const historyResults = await new AxeBuilder({ page }).include('.science-agent-history').analyze()
  expect(
    historyResults.violations.filter(({ impact }) => impact === 'critical' || impact === 'serious'),
  ).toEqual([])
  await history.getByRole('button', { name: 'Done' }).click()

  const settingsTrigger = page.getByRole('button', { name: 'Agent settings' })
  await settingsTrigger.click()
  await page.keyboard.press('Escape')
  await expect(settingsTrigger).toBeFocused()
})

/** The serious problems of one panel, in words that say where they are. */
async function seriousProblems(builder: AxeBuilder): Promise<readonly string[]> {
  const { violations } = await builder.analyze()
  return violations
    .filter(({ impact }) => impact === 'critical' || impact === 'serious')
    .map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target).join(', ')}`)
}

/** The serious problems of one part of the page, and the small ones too inside of another part. */
async function allProblems(
  page: Page,
  theme: (typeof THEMES)[number],
  part: string,
  strict: string,
): Promise<readonly string[]> {
  const { violations } = await scan(page, theme).include(part).analyze()
  const inside = await page.locator(strict).evaluate(
    (element, targets) => targets.map((target) => element.querySelector(target) !== null),
    violations.flatMap(({ nodes }) => nodes.map(({ target }) => target.join(' '))),
  )
  return violations
    .flatMap(({ id, impact, nodes }) => nodes.map(({ target }) => ({ id, impact, target })))
    .filter(({ impact }, at) => impact === 'critical' || impact === 'serious' || inside[at])
    .map(({ id, target }) => `${id}: ${target.join(' ')}`)
}

test('@a11y results, steps and files have no serious violations in both themes', async ({
  page,
}) => {
  const check = async (panel: string, theme: (typeof THEMES)[number]): Promise<void> =>
    expect(await seriousProblems(scan(page, theme).include(panel)), panel).toEqual([])
  await openSample(page)
  await openAnalysisTask(page, 'Count particles')
  await page.getByRole('button', { name: 'Count particles', exact: true }).last().click()
  await expect(page.locator('.result-count')).toHaveText('10 particles counted', {
    timeout: 30_000,
  })
  await panelButton(page, 'Files').click()
  for (const theme of THEMES) {
    await page.getByRole('button', { name: theme, exact: true }).click()
    await check('.inspector-panel', theme)
    await check('.navigator-panel', theme)
    for (const tab of ['Steps', 'Results']) {
      await page.getByRole('tab', { name: tab }).click()
      await check('.bottom-panel', theme)
    }
  }
})

test('@a11y the script studio has no serious violations in both themes', async ({ page }) => {
  for (const theme of THEMES) {
    await page.getByRole('button', { name: theme, exact: true }).click()
    await panelButton(page, 'Scripts').click()
    const studio = page.getByRole('dialog', { name: 'Script Studio' })
    await expect(studio.locator('.cm-line').first()).toBeVisible()
    for (const tab of ['Problems', 'Tests', 'Changes', 'Functions', 'Result']) {
      await studio.getByRole('tab', { name: tab }).click()
      // A filter of the page changes the colors of the code, and this check does not see filters.
      const builder = scan(page, theme)
        .include('.script-studio')
        .exclude({ fromShadowDom: ['.script-studio__editor', '.cm-line > span'] })
      expect(await seriousProblems(builder), `${tab}, ${theme}`).toEqual([])
    }
    await page.keyboard.press('Escape')
  }
})

/** The library reads the cited place again. */
const SLOW = { timeout: 20_000 }

/** The whole page, or one part of it, in both themes. */
async function checkBothThemes(page: Page, state: string, part = 'body'): Promise<void> {
  for (const theme of THEMES) {
    await page.getByRole('button', { name: theme, exact: true }).click()
    await page.mouse.move(0, 0)
    const problems = await seriousProblems(scan(page, theme).include(part))
    expect.soft(problems, `${state}, ${theme}`).toEqual([])
  }
}

test('@a11y an image, a checked citation and a failed opening have no serious violations', async ({
  page,
}) => {
  test.setTimeout(60_000)
  const inspector = page.getByRole('region', { name: 'Inspector' })
  await openFiles(page, new File([gsfFile()], 'ramp.gsf'))
  await checkBothThemes(page, 'an open image')
  for (const name of ['Info', 'Analysis', 'Measure']) {
    await page.getByRole('tab', { name, exact: true }).click()
    await checkBothThemes(page, name, '.inspector-panel')
  }
  await draw(page, 'Rectangle', [4, 8], [14, 16])
  await inspector.getByRole('button', { name: 'Cite', exact: true }).click()
  const save = inspector.getByRole('button', { name: 'Save citation' })
  await expect(save).toBeVisible(SLOW)
  await checkBothThemes(page, 'a region with its number and citation')
  const [saved] = await Promise.all([page.waitForEvent('download'), save.click()])
  await openMeasureTab(page)
  await page
    .getByLabel('Citation file')
    .last()
    .setInputFiles({
      name: 'ramp.citation.json',
      mimeType: 'application/json',
      buffer: await readFile(await saved.path()),
    })
  await expect(inspector.locator('[data-verdict="yes"]')).toBeVisible(SLOW)
  await checkBothThemes(page, 'the check of a citation', '.inspector-panel')
  await dropFiles(page, new File(['not a picture'], 'broken.tif'))
  await expect(page.getByRole('alert')).toContainText('Could not open broken.tif')
  await checkBothThemes(page, 'a failed opening', '.viewport-stage')
})
