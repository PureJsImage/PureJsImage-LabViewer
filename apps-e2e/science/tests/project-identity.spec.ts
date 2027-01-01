import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { scaledCube } from '../../../packages/imaging/tests/evidence-files.js'
import {
  chooseFromMenu,
  openWorkbench,
  waitForImage,
  waitForWorkbenchSettled,
} from './support/workbench.js'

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
  const mismatch = page.getByRole('alertdialog', { name: 'This is another file' })
  // The same project file each time, as a person would choose it.
  const project = info.outputPath('older.pji-lab.json')
  await writeFile(project, older)
  const openProjectWith = async (source: string): Promise<void> => {
    await chooseFromMenu(page, 'Project', 'New')
    await expect(image).toHaveCount(0)
    await page.getByLabel('Import PureJsImage Lab project').setInputFiles(project)
    await expect(page.getByRole('heading', { name: /^This project needs /u })).toBeVisible()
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

/** A project of the time when the Lab showed counts: no scale, and contrast and threshold in counts. */
function inCounts(project: string): string {
  const root = JSON.parse(project)
  const workspace = root.workspace ?? root
  const [{ descriptor }] = workspace.datasets
  descriptor.sampleType = 'int16'
  for (const component of descriptor.components) delete component.storedCounts
  workspace.layers[0].mapping = { mode: 'linear', range: 'manual', minimum: 2, maximum: 20 }
  workspace.analysis.graph = {
    schemaVersion: 1,
    inputs: [{ name: 'source', valueType: { id: 'purejsimage.scientific.dataset', version: 1 } }],
    nodes: [
      {
        id: 'threshold',
        label: 'Threshold',
        operation: { id: 'purejsimage.analysis.threshold', version: 1 },
        inputs: [{ port: 'dataset', source: { kind: 'input', input: 'source' } }],
        parameters: { mode: 'greater-than', component: 0, threshold: 9 },
      },
    ],
    outputs: [{ name: 'mask', source: { kind: 'node', nodeId: 'threshold', output: 'dataset' } }],
  }
  return JSON.stringify(root)
}

test('shows the limits of an older project in the values of the file', async ({ page }, info) => {
  // Counts from 0 to 29, and a value is a count times 0.5 plus 10.
  const file = info.outputPath('counts.cub')
  await writeFile(file, scaledCube())
  await openWorkbench(page)
  await page.getByLabel('Choose local scientific files').setInputFiles(file)
  await waitForImage(page)
  const exported = async (): Promise<string> => {
    const downloading = page.waitForEvent('download')
    await chooseFromMenu(page, 'Project', 'Export')
    return readFile(await (await downloading).path(), 'utf8')
  }
  const project = info.outputPath('counts.pji-lab.json')
  await writeFile(project, inCounts(await exported()))
  await chooseFromMenu(page, 'Project', 'New')
  await page.getByLabel('Import PureJsImage Lab project').setInputFiles(project)
  await expect(page.getByRole('heading', { name: /^This project needs /u })).toBeVisible()
  await page.getByLabel('Rebind local source files').setInputFiles(file)

  await expect(page.getByTestId('reader-update')).toContainText(
    'The saved contrast and threshold were converted to values.',
  )
  const limits = async (): Promise<unknown> => {
    const root = JSON.parse(await exported())
    const { analysis, layers } = root.workspace ?? root
    const { maximum, minimum } = layers[0].mapping
    return { maximum, minimum, threshold: analysis.graph.nodes[0].parameters.threshold }
  }
  const values = { maximum: 20, minimum: 11, threshold: 14.5 }
  expect(await limits()).toEqual(values)

  // A project that was saved after that is not converted again.
  await writeFile(project, await exported())
  await chooseFromMenu(page, 'Project', 'New')
  await page.getByLabel('Import PureJsImage Lab project').setInputFiles(project)
  await expect(page.getByRole('heading', { name: /^This project needs /u })).toBeVisible()
  await page.getByLabel('Rebind local source files').setInputFiles(file)
  await waitForImage(page)
  await expect(page.getByTestId('reader-update')).toHaveCount(0)
  expect(await limits()).toEqual(values)
})

test('says which file a project needs, and that another one is not it', async ({ page }, info) => {
  const file = info.outputPath('heights.gsf')
  await copyFile(HEIGHTS, file)
  await openWorkbench(page)
  await page.getByLabel('Choose local scientific files').setInputFiles(file)
  await waitForImage(page)
  const downloading = page.waitForEvent('download')
  await chooseFromMenu(page, 'Project', 'Export')
  const project = info.outputPath('heights.pji-lab.json')
  await copyFile(await (await downloading).path(), project)
  await chooseFromMenu(page, 'Project', 'New')
  await page.getByLabel('Import PureJsImage Lab project').setInputFiles(project)
  await expect(page.getByRole('heading', { name: 'This project needs heights.gsf' })).toBeVisible()
  const center = page.getByRole('region', { name: 'Image viewport' })
  await expect(center).toContainText('The file has')
  await expect(center).not.toContainText(/rebound|source|identity/iu)

  // A file of another kind cannot be read as the file of the project at all.
  const other = info.outputPath('notes.txt')
  await writeFile(other, 'These are no heights.')
  await page.getByLabel('Rebind local source files').setInputFiles(other)
  const card = page.getByRole('alert')
  await expect(card).toContainText('This is not the file of the project')
  await expect(card).toContainText('You chose notes.txt, 21 bytes. The project did not change.')
  await expect(card.getByRole('button', { name: 'Choose the file' })).toBeVisible()

  // The right file still opens, and the message is gone.
  await page.getByLabel('Rebind local source files').setInputFiles(file)
  await expect(page.getByRole('img', { name: /Scientific image viewport/u })).toBeVisible()
  await expect(card).toHaveCount(0)
})
