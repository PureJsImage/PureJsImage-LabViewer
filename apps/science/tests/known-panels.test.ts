import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { sha256Of } from '../src/features/paper/example-paper.js'
import { knownPanels, panelAt } from '../src/features/paper/known-panels.js'

const PUBLIC = 'apps/science/public'
const paper = new Blob([
  new Uint8Array(await readFile(`${PUBLIC}/examples/corpus/plos-0232992.pdf`)),
])
const panels = await knownPanels(paper)
const [panel] = panels
if (!panel) throw new Error('no panel')

interface MeasuredPanel {
  readonly letter: string
  readonly page: number
  readonly box: readonly number[]
  readonly source: { readonly path: string; readonly pixels: readonly number[] }
  readonly scale: readonly [number, number]
  readonly match: { readonly correlation: number }
  readonly scaleBar: { readonly drawn: number; readonly expected: number }
}

const corpus = process.env['PJI_CORPUS']
const record = corpus ? join(corpus, 'expectations/documents/document-pdf-plos-0232992.json') : ''

describe('a panel with a known original', () => {
  it('belongs to one exact paper', async () => {
    const other = new Uint8Array(await paper.arrayBuffer())
    other[2_000_000] = (other[2_000_000] ?? 0) ^ 1
    expect(await knownPanels(new Blob([other]))).toEqual([])
    expect(await knownPanels(new Blob(['%PDF-1.7']))).toEqual([])
  })

  it('serves the reviewed file', async () => {
    const bytes = await readFile(`${PUBLIC}/${panel.original.path}`)
    expect(bytes.byteLength).toBe(panel.original.sizeBytes)
    expect(await sha256Of(new Blob([new Uint8Array(bytes)]))).toBe(panel.original.sha256)
  })

  it('is found when the region and the panel are nearly the same', () => {
    const { area } = panel
    expect(panelAt(panels, { page: 4, area })?.letter).toBe('C')
    const near = { x: area.x - 5, y: area.y + 4, width: area.width + 8, height: area.height - 9 }
    expect(panelAt(panels, { page: 4, area: near })?.letter).toBe('C')
    // Another page, a part of the panel, the whole figure, and no region at all.
    expect(panelAt(panels, { page: 3, area })).toBeUndefined()
    expect(panelAt(panels, { page: 4, area: { ...area, height: 60 } })).toBeUndefined()
    const figure = { x: 43.2, y: 282.33, width: 532.8, height: 364.99 }
    expect(panelAt(panels, { page: 4, area: figure })).toBeUndefined()
    expect(panelAt(panels, { page: 4, area: undefined })).toBeUndefined()
  })

  it.skipIf(!existsSync(record))('says what the record of the corpus says', async () => {
    const { panels: measured }: { panels: readonly MeasuredPanel[] } = JSON.parse(
      await readFile(record, 'utf8'),
    )
    const c = measured.find(({ letter }) => letter === panel.letter)
    if (!c) throw new Error('no panel C')
    const { area, differences, original } = panel
    for (const [at, edge] of [area.x, area.y, area.x + area.width, area.y + area.height].entries())
      expect(edge).toBeCloseTo(c.box[at] ?? 0, 2)
    const { part } = original
    for (const [at, edge] of [part.x, part.y, part.x + part.width, part.y + part.height].entries())
      expect(edge).toBeCloseTo(c.source.pixels[at] ?? 0, 1)
    expect([panel.page, original.name]).toEqual([c.page, c.source.path])
    const words = differences.join(' ').replaceAll('\u00a0', ' ')
    expect(words).toContain(`${Math.round(((c.scale[0] + c.scale[1]) / 2) * 100)} % of its size`)
    expect(words).toContain(`correlation of both pictures is ${c.match.correlation.toFixed(3)}`)
    const { drawn, expected } = c.scaleBar
    expect(words).toContain(`${((1 - drawn / expected) * 100).toFixed(1)} % too short for 10 µm`)
  })
})
