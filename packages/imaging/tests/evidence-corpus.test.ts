import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type DataPlace,
  EVIDENCE_SCHEMA_VERSION,
  type EvidenceKind,
  type EvidenceRequest,
  type EvidenceResults,
  type PaperId,
} from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'

import { EvidenceWorkerHost } from '../src/evidence.js'
import { fileOf } from './evidence-files.js'

// Real files from a checkout of PureJsImage-corpus. They are not in this repository.
const corpus = process.env['PJI_CORPUS']

function read(sha256: string) {
  const bytes = new Uint8Array(
    readFileSync(join(corpus ?? '', 'assets/vendored/sha256', sha256.slice(0, 2), sha256)),
  )
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(sha256)
  return bytes
}

function start() {
  const host = new EvidenceWorkerHost()
  let next = 1
  return async <Kind extends EvidenceKind>(
    kind: Kind,
    payload: Extract<EvidenceRequest, { kind: Kind }>['payload'],
  ): Promise<EvidenceResults[Kind]> => {
    const { response } = await host.handle({
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      requestId: `corpus-${next++}`,
      kind,
      payload,
    })
    if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`)
    return response.payload as EvidenceResults[Kind]
  }
}

const paperId = 'paper' as PaperId

const PLOS = '7ab411a4e3b628b5cffde58cdce40f8d4e73e89966f7ec5a42e3f18ba2542562'
const JOSS = 'dbdf85883eb3a456f3f40e82efa84c6cdb3008773f2ca9ab92f3a1d504f16e49'
const JOSS_REPEATED = 'f2080641bc99919ee1d5fe516d1f9e6e5fb374b740ccf64691c5be2e77c2fe10'
const SCAN = '47ce0a13a22749b353751dd21018881fdb125c0bd3239afcd2d056748963f251'
const GOLD = '010d70fb17074c401fe8e5b6e9ffb39d564c9564d3317bded5057c9ff1534b19'
const LARGE_SCAN = '34bd7046e314b2d808a0842ab2451f774310690ed4e1d41c13d08807431c92ac'
const TITAN = 'c3d29acfe44e102d2b6a938dc0e1e676569ad0fa8a2d9547c6204c4613bd40da'

describe.skipIf(!corpus)('papers and data of the corpus', () => {
  it('cites a figure of a paper, and finds it changed in a changed copy', async () => {
    const bytes = read(PLOS)
    const call = start()
    const paper = await call('paper.open', { paperId, file: fileOf('plos.pdf', bytes) })
    expect(paper.pages.length).toBeGreaterThan(4)
    const { pictures } = await call('paper.pictures', { paperId })
    const place = pictures.flatMap(({ places }) => places).find(({ page }) => page === 4)
    if (!place) throw new Error('Page 4 shows no stored picture')
    const { citation, check } = await call('cite', {
      kind: 'page-region',
      paperId,
      page: 4,
      area: place.area,
    })
    expect(check).toMatchObject({ verdict: 'yes', content: { file: { sha256: PLOS }, page: 4 } })
    const stored = await call('cite', { kind: 'stored-picture', paperId, picture: place.picture })
    expect(stored.check.verdict).toBe('yes')
    const other = await call('check', {
      citation,
      source: { kind: 'file', file: fileOf('other.pdf', read(JOSS)) },
    })
    expect(other.verdict).toBe('no')
  }, 30_000)

  it('lists a repeated figure and hidden copies once', async () => {
    const call = start()
    await call('paper.open', { paperId, file: fileOf('joss.pdf', read(JOSS_REPEATED)) })
    const { pictures } = await call('paper.pictures', { paperId })
    const indices = pictures.map(({ picture }) => picture)
    expect(new Set(indices).size).toBe(indices.length)
    // The logo stands on many pages. Another figure is drawn twice and shows once.
    expect(pictures[0]?.places.length).toBeGreaterThan(1)
    expect(pictures.find(({ picture }) => picture === 7)?.places).toHaveLength(1)
    expect(indices).not.toContain(8)
  }, 30_000)

  it('cites a scan in the pixels of the scan', async () => {
    const call = start()
    await call('paper.open', { paperId, file: fileOf('scan.pdf', read(SCAN)) })
    const { pages } = await call('paper.pictures', { paperId })
    expect(pages[1]?.scan).toBe(true)
    const area = { x: 100, y: 100, width: 200, height: 100 }
    const { check } = await call('cite', { kind: 'page-region', paperId, page: 2, area })
    expect(check.verdict).toBe('yes')
    expect(check.content.size.width).toBeGreaterThan(2_000)
    for (const key of ['x', 'y', 'width', 'height'] as const)
      expect(Math.abs((check.area?.[key] ?? 0) - area[key])).toBeLessThan(1)
  }, 30_000)

  it('keeps the doubt of the library about a whole page of a large scan', async () => {
    const call = start()
    const paper = await call('paper.open', { paperId, file: fileOf('scan.pdf', read(LARGE_SCAN)) })
    const { width, height } = paper.pages[2] ?? { width: 0, height: 0 }
    const { citation, check } = await call('cite', {
      kind: 'page-region',
      paperId,
      page: 3,
      area: { x: 0, y: 0, width, height },
    })
    expect(citation).toBeDefined()
    expect(check).toMatchObject({ verdict: 'unclear', checks: { file: true } })
    // The library compares 2 ** 24 pixels at most.
    expect(check.content.size.width * check.content.size.height).toBeGreaterThan(2 ** 24)
    expect(check.checks.pixels).toBeUndefined()
  }, 30_000)

  it('confirms the mean of a region, and tells which changed copy still has it', async () => {
    const bytes = read(GOLD)
    const call = start()
    const place: DataPlace = {
      dataset: 0,
      axes: [
        { id: 'x', length: 768 },
        { id: 'y', length: 768 },
      ],
      components: 1,
      displayAxes: ['x', 'y'],
      fixedIndices: [],
      component: 0,
      region: { x: 340, y: 560, width: 96, height: 96 },
      measure: 'mean',
      shown: 663.1775114999878,
    }
    const { citation, check } = await call('cite', {
      kind: 'data',
      file: fileOf('gold.gsf', bytes),
      place,
    })
    expect(check).toMatchObject({
      verdict: 'yes',
      present: { kind: 'mean', value: 663.1775114999878, samples: { valid: 9_216, missing: 0 } },
    })
    const changedAt = async (x: number, y: number) => {
      const copy = bytes.slice()
      const at = copy.length - (768 * 768 - (y * 768 + x)) * 4
      const view = new DataView(copy.buffer)
      view.setFloat32(at, view.getFloat32(at, true) + 500, true)
      const source = { kind: 'file', file: fileOf('copy.gsf', copy) } as const
      const answer = await call('check', { citation, source })
      return [answer.verdict, answer.checks.value]
    }
    expect(await changedAt(0, 0)).toEqual(['unclear', true])
    expect(await changedAt(350, 570)).toEqual(['no', false])
  }, 30_000)

  it('confirms one channel of a FITS cube', async () => {
    const file = fileOf('titan.fits', read(TITAN))
    const place: DataPlace = {
      dataset: 0,
      // The names of the Lab reader. The library calls the third axis `axis-2`.
      axes: [
        { id: 'x', length: 51 },
        { id: 'y', length: 51 },
        { id: 'axis-3', length: 131 },
      ],
      components: 1,
      displayAxes: ['x', 'y'],
      fixedIndices: [{ axisId: 'axis-3', index: 9 }],
      component: 0,
      region: { x: 24, y: 38, width: 1, height: 1 },
      measure: 'sample',
      shown: 0.45714855194091797,
    }
    const { citation, check } = await start()('cite', { kind: 'data', file, place })
    expect(citation).toBeDefined()
    expect(check).toMatchObject({
      verdict: 'yes',
      present: { value: 0.45714855194091797, unit: 'Jy/beam' },
    })
  }, 30_000)
})
