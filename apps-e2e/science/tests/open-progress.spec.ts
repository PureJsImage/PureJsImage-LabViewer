import { expect, type Page, test } from '@playwright/test'
import { openSample, openWorkbench, panelButton } from './support/workbench.js'

const GOLD = /(?:\d+ kB|[012]\.\d) of 2\.4 MB/u

/** 10 Mbit per second. The gold example takes about two seconds. */
async function slowNetwork(page: Page): Promise<void> {
  const network = await page.context().newCDPSession(page)
  await network.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 40,
    downloadThroughput: 1_250_000,
    uploadThroughput: 1_250_000,
  })
}

test.beforeEach(async ({ page }) => {
  await openWorkbench(page)
})

test('the card of an example counts what has arrived on a slow network', async ({
  browserName,
  page,
}) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can slow the network down.')
  await slowNetwork(page)
  const start = page.getByRole('region', {
    name: 'Open a scientific image, stack, spectrum or paper',
  })
  await start.getByRole('button', { name: 'Gold nanoparticles' }).click()
  const card = start.getByRole('listitem').filter({ hasText: 'Gold nanoparticles' })
  await expect(card).toContainText(GOLD)
  await expect(page.getByRole('img', { name: /Scientific image viewport/u })).toBeVisible()
})

test('the notice over the image and the library count too', async ({ browserName, page }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can slow the network down.')
  await openSample(page)
  await slowNetwork(page)
  await panelButton(page, 'Examples').click()
  const library = page.getByRole('dialog', { name: 'Example library' })
  const card = library.getByRole('article').filter({ hasText: 'Gold nanoparticles' })
  await card.getByRole('button', { name: 'Open example', exact: true }).click()
  await expect(card).toContainText(GOLD)
  const notice = page.locator('.opening-notice')
  await expect(notice).toContainText('Opening gold-hrtem-crop.gsf')
  await expect(notice).toContainText(GOLD)
  await expect(library).toBeHidden({ timeout: 15_000 })
})

test('a file that opens fast shows no numbers', async ({ page }) => {
  await page.evaluate(() => {
    const seen: string[] = []
    Object.assign(window, { noticeTexts: seen })
    new MutationObserver(() => {
      const text = document.querySelector('.opening-notice, .example-tile__state')?.textContent
      if (text) seen.push(text)
    }).observe(document.body, { characterData: true, childList: true, subtree: true })
  })
  await openSample(page)
  const texts = await page.evaluate(() => Reflect.get(window, 'noticeTexts'))
  expect(texts).toEqual(expect.not.arrayContaining([expect.stringMatching(/ of \d/u)]))
})
