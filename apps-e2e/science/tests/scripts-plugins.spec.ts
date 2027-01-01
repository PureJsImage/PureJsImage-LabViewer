import { scenarioArtifact } from '@pji-workbench/test-corpus'
import { expect, test } from '@playwright/test'
import { attachScenarioEvidence } from './support/scenario-evidence.js'
import { openSample, panelButton } from './support/workbench.js'

test.afterEach(async ({ page }, testInfo) => {
  await attachScenarioEvidence(page, testInfo, scenarioArtifact('generated.touching-particles'), {
    capabilities: ['scripts.sandbox-recipe-replay', 'lifecycle.cancel-crash-cleanup-release'],
  })
})

test('authors, typechecks, tests, and runs a built-in script through lazy Workers', async ({
  page,
}) => {
  const runtimeRequests: string[] = []
  const languageRequests: string[] = []
  page.on('request', (request) => {
    if (/quickjs|wasmfile|\.wasm(?:\?|$)/iu.test(request.url())) runtimeRequests.push(request.url())
    if (/language\.worker/iu.test(request.url())) languageRequests.push(request.url())
  })
  await page.goto('/')
  await expect(page.locator('[data-workbench-ready]')).toHaveAttribute(
    'data-workbench-ready',
    'true',
  )
  expect(runtimeRequests).toEqual([])
  expect(languageRequests).toEqual([])

  await openSample(page)
  await panelButton(page, 'Scripts').click()
  const dialog = page.getByRole('dialog', { name: 'Script Studio' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('dedicated Worker and QuickJS runtime')
  await dialog.getByRole('button', { name: /Watershed particle script/u }).click()

  // The page allows no style elements, and without its styles the editor shows no code.
  const places = await dialog.locator('.script-studio__editor').evaluate((element) => {
    const root = element.shadowRoot ?? element
    const top = (selector: string) => root.querySelector(selector)?.getBoundingClientRect().top
    return {
      line: top('.cm-line'),
      number: top('.cm-lineNumbers .cm-gutterElement:not([style*="hidden"])'),
      size: getComputedStyle(root.querySelector('.cm-line') ?? element).fontSize,
    }
  })
  expect(places.line).toBeCloseTo(places.number ?? 0, 0)
  expect(places.size).toBe('12px')

  await dialog.getByRole('tab', { name: 'Functions' }).click()
  const apiSearch = dialog.getByRole('searchbox', { name: 'Search script API' })
  await apiSearch.fill('batch')
  await expect(dialog.getByText('lab.analysis.requestBatch')).toBeVisible()
  await apiSearch.fill('')

  const editor = dialog.locator('.cm-content')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('lab.')
  await page.keyboard.press('Control+Space')
  await expect(dialog.locator('.cm-tooltip-autocomplete')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+z')

  await dialog.getByRole('button', { name: 'Check', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(dialog).toContainText('The check found no errors.')
  expect(languageRequests.length).toBeGreaterThan(0)

  await dialog.getByRole('button', { name: 'Test', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(dialog).toContainText('1 test passed.', { timeout: 15_000 })
  await expect(
    dialog.getByRole('listitem').filter({ hasText: 'builtin.watershed-particles.generated' }),
  ).toContainText('Passed')

  await dialog.getByRole('button', { name: 'Run', exact: true }).click()
  const review = dialog.getByRole('alertdialog', { name: 'Capability review' })
  await expect(review).toHaveCount(0)
  await expect(dialog).toContainText('The script ran to its end.', { timeout: 15_000 })
  await expect(
    dialog.getByRole('listitem').filter({ hasText: /^analysis\.dry-run version 1$/u }),
  ).toBeVisible()
  expect(runtimeRequests.length).toBeGreaterThan(0)
  expect(await page.evaluate(() => window.localStorage.getItem('OPENROUTER_API_KEY'))).toBeNull()

  await dialog.getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Install this version' }).click()
  await expect(review).toHaveCount(0)
  await expect(dialog).toContainText('Installed this version.')
  await expect(dialog.getByRole('button', { name: /Watershed particle script/u })).toContainText(
    'Script, installed',
  )
})

test('cancels hostile code without changing the workspace revision', async ({ page }) => {
  await page.goto('/')
  const revision = page.locator('.project-name').getByText(/^Revision \d+$/u)
  const before = (await revision.textContent()) ?? ''
  await panelButton(page, 'Scripts').click()
  const dialog = page.getByRole('dialog', { name: 'Script Studio' })
  await expect(dialog).toContainText('Ready. Scripts stay in this browser.')
  await dialog.getByRole('button', { name: 'New', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(dialog).toContainText('New script. Write it, then press Run.')
  const editor = dialog.locator('.cm-content')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type(
    "import 'unapproved-module'\nexport async function main() { return import('unapproved-module') }\nglobalThis.__scriptMain = main",
  )
  await dialog.getByRole('button', { name: 'Check', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(dialog).toContainText(
    'Dynamic import is not available in the restricted script environment.',
  )
  await expect(dialog).toContainText('Module is not permitted: unapproved-module')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type(
    'export function main() { while (true) {} }\nglobalThis.__scriptMain = main',
  )
  await dialog.getByRole('button', { name: 'Save', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(dialog).toContainText('Saved in this browser.')
  await dialog.getByRole('button', { name: 'Run', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('alertdialog', { name: 'Capability review' })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(dialog).toContainText('Cancelled.')
  // The focus stays at the buttons, and Escape closes what no longer runs.
  await expect(dialog.getByRole('button', { name: 'Run', exact: true })).toBeFocused()
  await dialog.getByRole('button', { name: 'Close Script Studio' }).click()
  await expect(revision).toHaveText(before)
})

test('keeps the text when another script is chosen or the studio closes', async ({ page }) => {
  await page.goto('/')
  await panelButton(page, 'Scripts').focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Script Studio' })
  await expect(dialog).toContainText('Ready. Scripts stay in this browser.')
  const mine = dialog.getByRole('button', { name: /Untitled analysis script/u })
  const other = dialog.getByRole('button', { name: /Watershed particle script/u })
  const editor = dialog.locator('.cm-content')
  await dialog.getByRole('button', { name: 'New', exact: true }).click()
  await expect(mine).toHaveAttribute('aria-pressed', 'true')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type('// first note')
  await expect(dialog).toContainText('TypeScript, not saved')
  await other.click()
  await expect(other).toHaveAttribute('aria-pressed', 'true')
  await mine.click()
  await expect(editor).toContainText('// first note')

  await editor.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' and a second one')
  await dialog.getByRole('button', { name: 'Check', exact: true }).focus()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(panelButton(page, 'Scripts')).toBeFocused()
  await page.keyboard.press('Enter')
  await mine.click()
  await expect(editor).toContainText('// first note and a second one')
})
