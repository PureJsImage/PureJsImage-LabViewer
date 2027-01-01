import { expect, test } from '@playwright/test'
import { openWorkbench } from './support/workbench.js'

test('the card of an example counts what has arrived on a slow network', async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can slow the network down.')
  await openWorkbench(page)
  const network = await context.newCDPSession(page)
  await network.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 40,
    downloadThroughput: 1_250_000,
    uploadThroughput: 1_250_000,
  })
  const start = page.getByRole('region', {
    name: 'Open a scientific image, stack, spectrum or paper',
  })
  await start.getByRole('button', { name: 'Gold nanoparticles' }).click()
  const card = start.getByRole('listitem').filter({ hasText: 'Gold nanoparticles' })
  await expect(card).toContainText(/Opening, (?:\d+\skB|[01]\.\d) of 2\.4\sMB/u)
  await expect(page.getByRole('img', { name: /Scientific image viewport/u })).toBeVisible()
})
