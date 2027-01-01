import { expect, test } from '@playwright/test'
import { openSample, openWorkbench } from './support/workbench.js'

test('a part that does not load says so and comes with the next try', async ({ page }) => {
  await page.route('**/assets/AnalysisTab-*.js', (route) => route.abort())
  await openWorkbench(page)
  await openSample(page)
  await page.getByRole('tab', { name: 'Analysis' }).click()
  const inspector = page.getByRole('region', { name: 'Inspector' })
  await expect(inspector.getByRole('alert')).toContainText('This part of the Lab did not load.')
  await expect(page.getByRole('img', { name: /Scientific image viewport/u })).toBeVisible()

  await page.unroute('**/assets/AnalysisTab-*.js')
  await inspector.getByRole('button', { name: 'Try again' }).click()
  await expect(inspector.getByRole('alert')).toHaveCount(0)
  await expect(inspector.getByRole('heading').first()).toBeVisible()
})

test('the first screen does not wait for the parts of an open image', async ({ page }) => {
  const names = ['AnalysisTab', 'BottomPanel', 'ExampleGallery', 'InspectorPanel'] as const
  const asked = new Set<string>()
  let free = (): void => undefined
  const held = new Promise<void>((resolve) => {
    free = resolve
  })
  await page.route(/\/assets\/[A-Z][A-Za-z]+-[^/]+\.js$/u, async (route) => {
    asked.add(new URL(route.request().url()).pathname.replace(/^\/assets\/|-.{8}\.js$/gu, ''))
    await held
    await route.continue().catch(() => undefined)
  })
  await openWorkbench(page)
  // Nobody clicked. The parts are asked for while the page is idle, also a part inside a part.
  await expect.poll(() => asked.has('InspectorPanel')).toBe(true)
  free()
  await expect.poll(() => names.filter((name) => !asked.has(name))).toEqual([])
})
