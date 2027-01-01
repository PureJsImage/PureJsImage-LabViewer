import { readFile } from 'node:fs/promises'
import { corpusManifest } from '@pji-workbench/test-corpus'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { creditOf, loadExample, paperOf } from '../src/features/paper/example-paper.js'

const scenarioOf = (id: string) => {
  const scenario = corpusManifest.scenarios.find((candidate) => candidate.id === id)
  if (!scenario) throw new Error(`no ${id}`)
  return scenario
}
const paper = scenarioOf('takehara.plos-0232992')
const file = paperOf(paper)
if (!file) throw new Error('the example is no paper')

const answer = (bytes: Uint8Array<ArrayBuffer>, status = 200) =>
  vi.stubGlobal('fetch', async () => new Response(bytes, { status }))

afterEach(() => vi.unstubAllGlobals())

describe('the example paper', () => {
  it('is told from images by its media type', () => {
    expect(file.path).toBe('examples/corpus/plos-0232992.pdf')
    expect(paperOf(scenarioOf('morone.tubulin'))).toBeUndefined()
    expect(paperOf(scenarioOf('generated.periodic-lattice'))).toBeUndefined()
  })

  it('has the credit of the manifest', () => {
    expect(creditOf(paper)).toEqual({
      short: 'PLOS ONE · Takehara and others · CC BY 4.0',
      full: paper.license.attribution,
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      url: 'https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0232992',
    })
  })

  it('has words for the license, and not its short name', () => {
    expect(creditOf(scenarioOf('cdc.ecoli-sem-jpeg')).short).toBe(
      'CDC Public Health Image Library · Janice Haney Carr · public domain',
    )
  })

  it('opens only the reviewed bytes', async () => {
    const bytes = new Uint8Array(await readFile(`apps/science/public/${file.path}`))
    const { signal } = new AbortController()
    answer(bytes)
    const loaded = await loadExample(file, signal)
    expect([loaded.name, loaded.blob.size]).toEqual(['plos-0232992.pdf', 2_427_455])

    const other = bytes.slice()
    other[1_000_000] = (other[1_000_000] ?? 0) ^ 1
    answer(other)
    await expect(loadExample(file, signal)).rejects.toThrow('not the reviewed file')
    answer(new Uint8Array(0), 404)
    await expect(loadExample(file, signal)).rejects.toThrow('did not give the example (404)')
  })
})
