import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { chooseFromMenu, openWorkbench, waitForWorkbenchSettled } from './support/workbench.js'

const HEIGHTS = resolve('apps/science/public/registered-control/image.gsf')
const OTHER_HEIGHTS = resolve('apps-e2e/science/tests/fixtures/registered-b/image.gsf')
const READER = 'purejsimage/gsf'

/** The same project as an older release of the reader wrote it. */
function withOlderReader(project: string): string {
  return JSON.stringify(
    JSON.parse(project, (_key, value: unknown) =>
      typeof value === 'object' &&
      value !== null &&
      'id' in value &&
      value.id === READER &&
      'version' in value
        ? { ...value, version: '0.1.0' }
        : value,
    ),
  )
}

test('opens a project from an older reader version and still refuses another file', async ({
  page,
}, info) => {
  const file = info.outputPath('heights.gsf')
  await copyFile(HEIGHTS, file)
  await openWorkbench(page)
  await page.getByLabel('Choose local scientific files').setInputFiles(file)
  const image = page.getByRole('img', { name: /Scientific image viewport/u })
  await expect(image).toBeVisible()
  await waitForWorkbenchSettled(page)
  const downloading = page.waitForEvent('download')
  await chooseFromMenu(page, 'Project', 'Export')
  const older = withOlderReader(await readFile(await (await downloading).path(), 'utf8'))
  expect(older).toContain('"version":"0.1.0"')

  const note = page.getByTestId('reader-update')
  const mismatch = page.getByRole('alertdialog', { name: 'Source identity mismatch' })
  let count = 0
  const openProjectWith = async (source: string): Promise<void> => {
    // The browser reports no change when the same file is chosen twice, so each turn has its own.
    const project = info.outputPath(`older-${++count}.pji-lab.json`)
    await writeFile(project, older)
    await chooseFromMenu(page, 'Project', 'New')
    await expect(image).toHaveCount(0)
    await page.getByLabel('Import PureJsImage Lab project').setInputFiles(project)
    await expect(page.getByRole('heading', { name: /must be rebound/u })).toBeVisible()
    await page.getByLabel('Rebind local source files').setInputFiles(source)
  }

  await openProjectWith(file)
  await expect(image).toBeVisible()
  await expect(note).toContainText(`saved with version 0.1.0 of the reader ${READER}`)
  await expect(mismatch).toHaveCount(0)

  // A new project has nothing to do with the note.
  await chooseFromMenu(page, 'Project', 'New')
  await expect(note).toHaveCount(0)

  // Another file with the same name.
  const other = info.outputPath('other', 'heights.gsf')
  await mkdir(dirname(other), { recursive: true })
  await copyFile(OTHER_HEIGHTS, other)
  await openProjectWith(other)
  await expect(mismatch).toBeVisible()
  await expect(image).toHaveCount(0)
  await expect(note).toHaveCount(0)
})
