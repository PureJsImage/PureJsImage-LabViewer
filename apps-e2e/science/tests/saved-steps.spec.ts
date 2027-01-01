import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { draw } from './support/regions.js'
import {
  chooseFromMenu,
  openAnalysisTask,
  openWorkbench,
  panelButton,
  saveProject,
  waitForWorkbenchSettled,
} from './support/workbench.js'

const HEIGHTS = resolve('apps/science/public/registered-control/image.gsf')
const headline = (page: Page) => page.locator('.result-count')
const results = (page: Page) => page.getByTestId('analysis-results')
const note = (page: Page) => page.getByTestId('reader-update')

async function showResults(page: Page): Promise<void> {
  const button = panelButton(page, 'Results')
  if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
}

async function exported(page: Page): Promise<string> {
  const downloading = page.waitForEvent('download')
  await chooseFromMenu(page, 'Project', 'Export')
  return readFile(await (await downloading).path(), 'utf8')
}

/** The same project as another release of the Lab wrote it. */
function changed(project: string, change: (workspace: Workspace) => void): string {
  const root = JSON.parse(project)
  change(root.workspace ?? root)
  return JSON.stringify(root).replaceAll(/("id":"purejsimage\/gsf","version":")[^"]+/gu, '$10.1.0')
}
interface Workspace {
  analysis: { bindings: unknown[]; graph: { nodes: { parameters: { component: number } }[] } }
}

async function count(page: Page): Promise<void> {
  const task = await openAnalysisTask(page, 'Count particles')
  await expect(task).toContainText(/Needs about/u)
  await task.getByRole('button', { name: 'Count particles', exact: true }).last().click()
  await expect(headline(page)).toBeVisible({ timeout: 30_000 })
  await waitForWorkbenchSettled(page)
}

test('runs the steps of an older project after its file was chosen again', async ({
  page,
}, info) => {
  await openWorkbench(page)
  await page.getByLabel('Choose local scientific files').setInputFiles(HEIGHTS)
  await waitForWorkbenchSettled(page)
  const task = await openAnalysisTask(page, 'Find areas past a threshold')
  await task.getByLabel('Threshold value').fill('0.5')
  await task.getByLabel('Comparison').selectOption({ label: 'Less than' })
  await task.getByRole('button', { name: 'Find connected regions' }).click()
  await expect(headline(page)).toHaveText(/connected region/u, { timeout: 30_000 })
  await waitForWorkbenchSettled(page)
  const before = await headline(page).innerText()
  const overlay = await page
    .getByRole('img', { name: /Scientific image viewport/u })
    .getAttribute('data-analysis-overlay')
  const file = info.outputPath('old.pji-lab.json')
  await writeFile(
    file,
    changed(await exported(page), () => undefined),
  )

  const openAgain = async (): Promise<void> => {
    await chooseFromMenu(page, 'Project', 'New')
    await expect(headline(page)).toHaveCount(0)
    await page.getByLabel('Import PureJsImage Lab project').setInputFiles(file)
    await expect(page.getByRole('heading', { name: /^This project needs /u })).toBeVisible()
    await page.getByLabel('Rebind local source files').setInputFiles(HEIGHTS)
  }
  await task.getByLabel('Threshold value').fill('7')
  await openAgain()
  await expect(note(page)).toContainText('Version 0.1.0', { ignoreCase: true })
  await expect(note(page)).toContainText('The saved steps ran again.')
  await showResults(page)
  await expect(headline(page)).toHaveText(before)
  await expect(results(page)).toContainText('Threshold: less than 0.5')
  await expect(page.getByRole('region', { name: 'Object measurements' })).toBeVisible()
  expect(overlay).not.toBeNull()
  await expect(page.getByRole('img', { name: /Scientific image viewport/u })).toHaveAttribute(
    'data-analysis-overlay',
    /./u,
  )
  // The controls have the limit of the project, and not the one of the work before.
  await openAnalysisTask(page, 'Find areas past a threshold')
  await expect(task.getByLabel('Threshold value')).toHaveValue('0.5')
  await expect(task.getByLabel('Comparison')).toHaveValue('less-than')
  const output = page.getByRole('region', { name: 'Analysis output' })
  const saved = async (click: () => Promise<void>): Promise<string> => {
    const downloading = page.waitForEvent('download')
    await click()
    return readFile(await (await downloading).path(), 'utf8')
  }
  expect(await saved(() => output.getByRole('button', { name: 'Export CSV' }).click())).toMatch(
    /^label,/u,
  )
  await output.getByRole('button', { name: 'More' }).click()
  expect(await saved(() => page.getByRole('menuitem', { name: 'Export JSON' }).click())).toMatch(
    /^\[\{"label"/u,
  )

  // A step that does not fit the file any more is named, with the reason.
  const wrong = changed(await exported(page), ({ analysis }) => {
    const [threshold] = analysis.graph.nodes
    if (threshold) threshold.parameters.component = 9
  })
  await writeFile(file, wrong)
  await openAgain()
  await expect(note(page)).toContainText(
    /The saved steps did not run \(.*Find connected regions\)\./u,
  )
  await expect(page.getByRole('img', { name: /Scientific image viewport/u })).toBeVisible()
})

test('counts again in the region that was saved with the steps', async ({ page }, info) => {
  // Five counts on an image with three million pixels.
  test.setTimeout(90_000)
  await openWorkbench(page)
  await panelButton(page, 'Examples').click()
  await page
    .getByRole('dialog', { name: 'Example library' })
    .getByRole('article')
    .filter({ hasText: 'Calibrated particle field' })
    .getByRole('button', { name: 'Open example', exact: true })
    .click()
  await waitForWorkbenchSettled(page)
  await count(page)
  await expect(headline(page)).toHaveText('10 objects found')
  // A new region is the place for the next count.
  await draw(page, 'Rectangle', [0, 0], [130, 100])
  await count(page)
  await expect(headline(page)).toHaveText(/^\d objects? found$/u, { timeout: 30_000 })
  const inside = await headline(page).innerText()
  await expect(results(page)).toContainText('Rectangle 1 ·')
  await saveProject(page)

  await page.reload()
  await waitForWorkbenchSettled(page)
  await showResults(page)
  await expect(headline(page)).toHaveText(inside, { timeout: 30_000 })
  await expect(results(page)).toContainText('Rectangle 1 ·')
  await expect(results(page)).toContainText('Look at the image to see if each one is a particle.')
  await expect(note(page)).toHaveCount(0)

  // Projects from before do not name the region. Then no number is better than a wrong one.
  const file = info.outputPath('without-region.pji-lab.json')
  await writeFile(
    file,
    changed(await exported(page), ({ analysis }) => {
      analysis.bindings = []
    }),
  )
  await page.getByLabel('Import PureJsImage Lab project').setInputFiles(file)
  await expect(note(page)).toContainText(
    'The project does not say if they read the whole image or a region. Run them again in the Analysis tab.',
    { timeout: 30_000 },
  )
  await expect(headline(page)).toHaveCount(0)
})
