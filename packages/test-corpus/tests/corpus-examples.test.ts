import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'

import { corpusManifest, resolveExampleFixture } from '../src/index.js'
import fixture from './fixtures/corpus-examples.json' with { type: 'json' }

const examples = Object.entries(fixture.cases)
const publicFile = (path: string): URL =>
  new URL(`../../../apps/science/public/${path}`, import.meta.url)

describe('examples taken from PureJsImage-corpus', () => {
  it('holds exactly the five reviewed files', () => {
    expect(
      corpusManifest.scenarios.filter(({ corpus }) => corpus !== undefined).map(({ id }) => id),
    ).toEqual(examples.map(([id]) => id))
  })

  for (const [id, expected] of examples) {
    it(`serves ${expected.file} with the corpus hash, size and credit`, async () => {
      const scenario = corpusManifest.scenarios.find((candidate) => candidate.id === id)
      expect(scenario?.corpus).toEqual({ caseId: expected.caseId, commit: fixture.corpusCommit })
      expect(scenario?.license.attribution).toBe(expected.attribution)
      expect(scenario?.license.redistribution).toBe('approved')
      expect(scenario?.source.files).toHaveLength(1)
      const file = scenario?.source.files[0]
      expect(file).toMatchObject({
        path: `examples/corpus/${expected.file}`,
        sizeBytes: expected.bytes,
        sha256: expected.sha256,
      })
      const bytes = await readFile(publicFile(`examples/corpus/${expected.file}`))
      expect(bytes.byteLength).toBe(expected.bytes)
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(expected.sha256)
    })
  }

  it('keeps all five thumbnails below 120 kB together and says what they were made from', async () => {
    let total = 0
    for (const [id] of examples) {
      const preview = corpusManifest.scenarios.find((candidate) => candidate.id === id)?.preview
      expect(preview?.credit, id).toMatch(/^Thumbnail: /u)
      total += (await stat(publicFile(preview?.value.slice(1) ?? ''))).size
    }
    expect(total).toBeLessThan(120_000)
  })

  it('shows each example by a small picture of 400 x 300 made from it', async () => {
    for (const { id, preview, status } of corpusManifest.scenarios) {
      if (status !== 'enabled') continue
      expect(preview.kind, id).toBe('bundled-image')
      expect(preview.value, id).toMatch(/^\/examples\/thumbnails\/[a-z\d_-]+\.jpg$/u)
      expect(preview.credit, id).toMatch(/^Thumbnail: /u)
      const jpeg = await readFile(publicFile(preview.value.slice(1)))
      expect(jpeg.byteLength, id).toBeLessThan(32_000)
      // The frame header holds the height, then the width.
      const frame = jpeg.indexOf(Buffer.from([0xff, 0xc0]))
      expect([jpeg.readUInt16BE(frame + 7), jpeg.readUInt16BE(frame + 5)], id).toEqual([400, 300])
    }
  })

  it('names the five cards of the first screen with one task and how to do it', () => {
    const first = corpusManifest.scenarios.filter(({ corpus }) => corpus !== undefined)
    expect(first.map(({ title, card }) => [title, card.task])).toEqual([
      ['Gold nanoparticles', 'Measure a particle about 5 nm wide'],
      ['Step height grid', 'Read heights with their unit'],
      ['Titan, seen by ALMA', 'Click a pixel and read its spectrum'],
      ['Petal cells in a paper', 'Cite one panel of Figure 2'],
      ['Microtubules in a HeLa cell', 'Step through 3.6 µm of depth'],
    ])
    for (const { card, id } of first) expect(card.how, id).toMatch(/^[A-Z].+\.$/u)
  })

  it('offers the paper with steps for a person instead of a script', () => {
    expect(resolveExampleFixture('takehara.plos-0232992').locator).toMatchObject({
      kind: 'bundled',
      name: 'plos-0232992.pdf',
      mediaType: 'application/pdf',
    })
    const paper = corpusManifest.scenarios.find(({ id }) => id === 'takehara.plos-0232992')
    expect(paper?.workflows.map(({ artifactKind }) => artifactKind)).toEqual(['steps'])
  })
})
