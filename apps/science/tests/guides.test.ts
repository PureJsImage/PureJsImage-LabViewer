// The guides name numbers and files. This keeps them true.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PUREJSIMAGE_PACKAGE_VERSION, SUPPORTED_READERS } from '@pji-workbench/imaging'
import { enabledExampleScenarios } from '@pji-workbench/test-corpus'
import { describe, expect, it } from 'vitest'

const root = new URL('../../../', import.meta.url)
const read = (path: string): string => readFileSync(new URL(path, root), 'utf8')
const guides = [
  'README.md',
  ...[...readdirSync(new URL('docs/', root)), 'milestones/checked-numbers.md']
    .filter((name) => name.endsWith('.md'))
    .map((name) => `docs/${name}`),
]

/** The words in the code of the apps, where a line break in the code counts as a space. */
const words = ['apps', 'packages']
  .flatMap((folder) =>
    readdirSync(new URL(`${folder}/`, root)).map((name) => new URL(`${folder}/${name}/src/`, root)),
  )
  .filter((source) => existsSync(source))
  .flatMap((source) =>
    readdirSync(source, { recursive: true, encoding: 'utf8' })
      .filter((name) => /\.tsx?$/u.test(name))
      .map((name) => readFileSync(new URL(name, source), 'utf8')),
  )
  .join('\n')
  .replace(/\s+/gu, ' ')

/** Is this the whole text of something, and not a part of a longer one? */
function shown(name: string): boolean {
  const text = name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  return new RegExp(`[>'"\`}] ?${text}[….:,]? ?[<'"\`{(]`, 'u').test(words)
}

describe('guides', () => {
  const examples = enabledExampleScenarios()

  it('name the real number of examples, readers and the library', () => {
    const readme = read('README.md')
    // The linked EDS files have a card in the library too, but are no scenario.
    expect(readme).toContain(`Lab comes with ${examples.length + 1} [examples]`)
    expect(readme).toContain(`all [${SUPPORTED_READERS.length} scientific browser readers]`)
    expect(readme).toContain(`[purejsimage ${PUREJSIMAGE_PACKAGE_VERSION}]`)
    expect(read('docs/EXAMPLE_LIBRARY_AND_CORPUS.md')).toContain(
      `enables ${examples.length} offline examples`,
    )
    expect(read('docs/CORPUS_AUDIT.md')).toContain(`| Enabled | ${examples.length} |`)
  })

  it('name examples by the titles on their cards', () => {
    const readme = read('README.md')
    for (const title of [
      'Gold nanoparticles',
      'Petal cells in a paper',
      'Titan, seen by ALMA',
      'E. coli colony (real SEM)',
    ]) {
      expect(examples.map((example) => example.title)).toContain(title)
      expect(readme).toContain(`**${title}**`)
    }
  })

  it.each(guides)('%s links only to files that exist', (guide) => {
    const links = [...read(guide).matchAll(/\]\((?!https?:|mailto:|#)([^)#\s]+)/gu)]
    const missing = links
      .map(([, link = '']) => new URL(link, new URL(guide, root)))
      .filter((target) => !existsSync(target))
    expect(
      missing.map((target) => fileURLToPath(target).slice(fileURLToPath(root).length)),
    ).toEqual([])
  })

  // A name in bold is a button, a tab, a tool or a title that a reader looks for on the screen.
  it.each([
    'README.md',
    'apps/science/public/examples/real/README.md',
    'docs/AI_AGENT.md',
    'docs/IMAGING_WORKER.md',
    'docs/MATERIALS_ANALYSIS_WORKFLOW.md',
    'docs/registered-scientific-measurements.md',
  ])('%s names only what the app shows', (guide) => {
    const names = [...read(guide).matchAll(/\*\*([^*]+)\*\*/gu)].map(([, name = '']) =>
      name.replace(/\s+/gu, ' '),
    )
    expect(names.length).toBeGreaterThan(0)
    // The journeys check the numbers that are in bold.
    expect(names.filter((name) => !/^[\d.]+$/u.test(name) && !shown(name))).toEqual([])
  })
})
