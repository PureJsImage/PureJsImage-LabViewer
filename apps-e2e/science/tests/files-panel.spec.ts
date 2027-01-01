import { expect, type Locator, type Page, test } from '@playwright/test'
import { gsfFile, paperPdf } from '../../../packages/imaging/tests/evidence-files.js'
import { curveFile } from './support/curve.js'
import { dropFiles, openFiles, selectFiles } from './support/regions.js'
import { openWorkbench, panelButton } from './support/workbench.js'

const files = (page: Page): Locator => page.getByRole('region', { name: 'Files', exact: true })

test.beforeEach(({ page }) => openWorkbench(page))

for (const [kind, over, close] of [
  ['paper', new File([paperPdf()], 'figure.pdf'), 'Close paper'],
  ['spectrum', curveFile(), 'Close spectrum'],
] as const)
  test(`lists the open ${kind}, and says that the image lies under it`, async ({ page }) => {
    await openFiles(page, new File([gsfFile()], 'ramp.gsf'))
    await selectFiles(page, over)
    await expect(page.locator('.open-file')).toContainText(over.name)
    await panelButton(page, 'Files').click()

    const current = files(page).locator('[aria-current="true"]')
    await expect(current).toHaveCount(1)
    await expect(current).toContainText(over.name)
    await expect(files(page).getByRole('heading', { name: `Under the ${kind}` })).toBeVisible()
    await expect(files(page).getByText('ramp.gsf')).toBeVisible()
    await expect(files(page).getByRole('heading', { name: 'Regions' })).toHaveCount(0)

    await page.getByRole('button', { name: close }).click()
    await expect(current.first()).toContainText('ramp.gsf')
    await expect(files(page).getByRole('heading', { name: 'Regions' })).toBeVisible()
  })

test('closes the library when another file takes the place of its example', async ({ page }) => {
  let go = (): void => undefined
  const free = new Promise<void>((resolve) => {
    go = resolve
  })
  await page.route('**/examples/corpus/titan-ch3cn.fits', async (route) => {
    await free
    await route.continue().catch(() => undefined)
  })
  await panelButton(page, 'Examples').click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  const titan = gallery.getByRole('article', { name: /Titan/u })
  await titan.getByRole('button', { name: 'Open example' }).click()
  await expect(titan.getByRole('status')).toBeVisible()

  await dropFiles(page, new File([gsfFile()], 'ramp.gsf'))
  await expect(page.locator('.open-file')).toContainText('ramp.gsf')
  await expect(gallery).toHaveCount(0)
  go()
  await expect(page.locator('.open-file')).toContainText('ramp.gsf')
})

test('keeps the library open when a person cancels an example', async ({ page }) => {
  await page.route('**/examples/corpus/titan-ch3cn.fits', () => undefined)
  await panelButton(page, 'Examples').click()
  const gallery = page.getByRole('dialog', { name: 'Example library' })
  const titan = gallery.getByRole('article', { name: /Titan/u })
  await titan.getByRole('button', { name: 'Open example' }).click()
  await titan.getByRole('button', { name: 'Cancel' }).click()
  await expect(titan.getByRole('status')).toHaveCount(0)
  await expect(gallery).toBeVisible()
})

test('keeps every tool of a paper inside its line, in a narrow window too', async ({ page }) => {
  await selectFiles(page, new File([paperPdf()], 'figure.pdf'))
  await expect(page.locator('.open-file')).toContainText('figure.pdf')
  await panelButton(page, 'Files').click()
  for (const width of [1920, 1366, 1280, 1000, 760, 480, 390]) {
    await page.setViewportSize({ width, height: 800 })
    const line = page.locator('.paper-tools')
    const outside = (): Promise<readonly string[]> =>
      line.evaluate((element) => {
        const { left, right } = element.getBoundingClientRect()
        return [...element.querySelectorAll('button')]
          .filter((button) => button.closest('[popover]') === null)
          .filter((button) => {
            const box = button.getBoundingClientRect()
            return box.width > 0 && (box.left < left - 1 || box.right > right + 1)
          })
          .map((button) => button.textContent || button.getAttribute('aria-label') || '')
      })
    await expect.poll(outside, `${width} px`).toEqual([])
  }
  await panelButton(page, 'Files').click()
  const tools = page.getByRole('toolbar', { name: 'View' })
  await tools.getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Turn the view' }).click()
  await expect(page.getByText('View turned by 90°')).toBeVisible()
  await tools.getByRole('button', { name: 'Close paper' }).click()
  await expect(page.locator('.open-file')).toHaveCount(0)
})
