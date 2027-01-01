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
  ...readdirSync(new URL('docs/', root))
    .filter((name) => name.endsWith('.md'))
    .map((name) => `docs/${name}`),
]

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
})
