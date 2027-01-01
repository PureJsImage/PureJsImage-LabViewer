import {
  type CitationCheck,
  type CiteAnswer,
  type DataPlace,
  EVIDENCE_LIMITS,
  EVIDENCE_SCHEMA_VERSION,
  type EvidenceErrorCode,
  type EvidenceEvent,
  type EvidenceKind,
  type EvidenceRequest,
  type EvidenceResults,
  type OpenedPaper,
  type PaperId,
  type StructuredCloneBlob,
} from '@pji-workbench/contracts'
import { cite, openCitation } from 'purejsimage/cite'
import { afterEach, describe, expect, it } from 'vitest'

import { EvidenceWorkerHost } from '../src/evidence.js'
import {
  fileOf,
  fitsCube,
  grayAt,
  grayTiff,
  gsfFile,
  heavyPdf,
  lockedPdf,
  PICTURE,
  paperPdf,
  pdfOf,
  scaledCube,
} from './evidence-files.js'

const hosts: EvidenceWorkerHost[] = []
let next = 1

function start() {
  const events: EvidenceEvent[] = []
  const host = new EvidenceWorkerHost((event) => events.push(event))
  hosts.push(host)
  const send = async (kind: EvidenceKind, payload: unknown, requestId = `test-${next++}`) => {
    const message = { schemaVersion: EVIDENCE_SCHEMA_VERSION, requestId, kind, payload }
    return (await host.handle(message)).response
  }
  const call = async <Kind extends EvidenceKind>(
    kind: Kind,
    payload: Extract<EvidenceRequest, { kind: Kind }>['payload'],
    requestId?: string,
  ): Promise<EvidenceResults[Kind]> => {
    const response = await send(kind, payload, requestId)
    if (!response.ok) throw new Error(`${response.error.code}: ${response.error.message}`)
    return response.payload as EvidenceResults[Kind]
  }
  const fails = async <Kind extends EvidenceKind>(
    kind: Kind,
    payload: Extract<EvidenceRequest, { kind: Kind }>['payload'],
    requestId?: string,
  ): Promise<EvidenceErrorCode | undefined> => {
    const response = await send(kind, payload, requestId)
    return response.ok ? undefined : response.error.code
  }
  return { host, events, call, fails }
}

const id = (name: string) => name as PaperId
const open = (
  worker: ReturnType<typeof start>,
  bytes: Parameters<typeof fileOf>[1],
  name = 'paper',
): Promise<OpenedPaper> =>
  worker.call('paper.open', { paperId: id(name), file: fileOf(`${name}.pdf`, bytes) })

afterEach(async () => {
  // No test leaves a paper or a request behind.
  for (const host of hosts.splice(0))
    for (const paperId of ['paper', 'next', 'third'])
      await host.handle({
        schemaVersion: EVIDENCE_SCHEMA_VERSION,
        requestId: 'end',
        kind: 'paper.close',
        payload: { paperId },
      })
})

describe('papers', () => {
  it('opens a paper, tells the progress and draws upright pages', async () => {
    const worker = start()
    const bytes = paperPdf()
    const opened = await open(worker, bytes)
    expect(opened).toMatchObject({ name: 'paper.pdf', bytes: bytes.length })
    expect(opened.pages).toHaveLength(5)
    expect(opened.pages[2]).toEqual({ page: 3, width: 792, height: 612, rotation: 90 })
    expect(worker.events).toEqual([
      expect.objectContaining({
        kind: 'paper.progress',
        loaded: bytes.length,
        total: bytes.length,
      }),
    ])
    const drawn = await worker.call('paper.draw', {
      paperId: id('paper'),
      page: 1,
      width: 306,
      priority: 'visible',
    })
    expect(drawn).toMatchObject({
      pageWidth: 306,
      pageHeight: 396,
      region: { x: 0, y: 0, width: 306, height: 396 },
    })
    expect(drawn.rgba).toHaveLength(306 * 396 * 4)
    expect(drawn.rgba.every((value, at) => at % 4 !== 3 || value === 255)).toBe(true)
    expect(drawn.rgba.some((value) => value === 0)).toBe(true)
  })

  it('draws a part that matches the same part of the whole page', async () => {
    const worker = start()
    await open(worker, paperPdf())
    const request = { paperId: id('paper'), page: 1, width: 612, priority: 'visible' } as const
    const whole = await worker.call('paper.draw', request)
    const region = { x: 60, y: 60, width: 150, height: 50 }
    const part = await worker.call('paper.draw', { ...request, region })
    expect(part.region).toEqual(region)
    const cut: number[] = []
    for (let y = region.y; y < region.y + region.height; y += 1)
      cut.push(...whole.rgba.subarray((y * 612 + 60) * 4, (y * 612 + 210) * 4))
    expect([...part.rgba]).toEqual(cut)
    // Both name the replaced font at the same place of the page.
    expect(part.notes[0]).toMatchObject({ count: whole.notes[0]?.count })
    expect(Math.abs((part.notes[0]?.box.x ?? 0) - (whole.notes[0]?.box.x ?? 99))).toBeLessThan(2)
    expect(await worker.fails('paper.draw', { ...request, page: 6 })).toBe('INVALID_PAYLOAD')
    expect(await worker.fails('paper.draw', { ...request, width: 100_000 })).toBe('LIMIT_EXCEEDED')
    expect(await worker.fails('paper.draw', { ...request, region: { ...region, x: 600 } })).toBe(
      'INVALID_PAYLOAD',
    )
  })

  it('lists each stored picture once, with the places that show', async () => {
    const worker = start()
    await open(worker, paperPdf())
    const { pictures, pages, omitted, repaired } = await worker.call('paper.pictures', {
      paperId: id('paper'),
    })
    expect({ omitted, repaired }).toEqual({ omitted: 0, repaired: false })
    expect(pages.map(({ text, scan }) => ({ text, scan }))).toEqual([
      { text: true, scan: false },
      { text: false, scan: false },
      { text: true, scan: false },
      { text: false, scan: false },
      { text: false, scan: true },
    ])
    expect(pictures).toHaveLength(3)
    const [repeated, small, scan] = pictures
    expect(repeated).toMatchObject({ picture: 0, ...PICTURE, fillsPage: false })
    expect(repeated?.places.map(({ page, area }) => ({ page, area }))).toEqual([
      { page: 1, area: { x: 100, y: 292, width: 200, height: 150 } },
      { page: 2, area: { x: 50, y: 117, width: 100, height: 75 } },
    ])
    // The file draws it twice, and a clip hides the second one.
    expect(small).toMatchObject({ width: 8, height: 8 })
    expect(small?.places).toHaveLength(1)
    expect(scan).toMatchObject({ width: 306, height: 396, fillsPage: true })
    expect(scan?.places[0]?.area).toEqual({ x: 0, y: 0, width: 612, height: 792 })
  })

  it('gives the stored pixels, and never more than the view needs', async () => {
    const worker = start()
    await open(worker, paperPdf())
    const request = { paperId: id('paper'), picture: 0 }
    const whole = await worker.call('paper.picture', request)
    expect(whole).toMatchObject({ width: 64, height: 48, reduction: 1, hasAlpha: false })
    expect([...whole.rgba.subarray((5 * 64 + 7) * 4, (5 * 64 + 7) * 4 + 4)]).toEqual([
      grayAt(7, 5),
      grayAt(7, 5),
      grayAt(7, 5),
      255,
    ])
    const part = await worker.call('paper.picture', {
      ...request,
      region: { x: 10, y: 4, width: 3, height: 2 },
    })
    expect(part.region).toEqual({ x: 10, y: 4, width: 3, height: 2 })
    expect([...part.rgba].filter((_, at) => at % 4 === 0)).toEqual([34, 37, 40, 35, 38, 41])
    // 64 x 48 pixels for a view of 20 x 20: cells of 3 x 3, the last ones narrower.
    const small = await worker.call('paper.picture', { ...request, fit: { width: 20, height: 20 } })
    expect(small).toMatchObject({ width: 22, height: 16, reduction: 3 })
    expect(small.rgba[0]).toBe(grayAt(1, 1))
    expect(small.rgba[21 * 4]).toBe(grayAt(63, 1))
    expect(await worker.fails('paper.picture', { ...request, picture: 99 })).toBe('INVALID_PAYLOAD')
    expect(
      await worker.fails('paper.picture', {
        ...request,
        region: { x: 60, y: 0, width: 5, height: 5 },
      }),
    ).toBe('INVALID_PAYLOAD')
  })

  it('gives words in points of the page', async () => {
    const worker = start()
    await open(worker, paperPdf())
    const { lines } = await worker.call('paper.text', { paperId: id('paper'), page: 1 })
    expect(lines.map((line) => line.map(({ text }) => text))).toEqual([['Depth', '25', 'nm']])
    const [first] = lines[0] ?? []
    expect(first?.x).toBeGreaterThan(70)
    expect(first?.x).toBeLessThan(75)
    expect(first?.y).toBeGreaterThan(65)
    expect((first?.y ?? 0) + (first?.height ?? 0)).toBeLessThan(100)
  })

  it('keeps the open paper when another file fails', async () => {
    const worker = start()
    await open(worker, paperPdf())
    const broken = new TextEncoder().encode('%PDF-1.4 this is no paper at all')
    const openNext = (bytes: Parameters<typeof fileOf>[1]) =>
      worker.fails('paper.open', { paperId: id('next'), file: fileOf('next.pdf', bytes) })
    expect(await openNext(broken)).toBe('PAPER_DAMAGED')
    expect(await openNext(lockedPdf())).toBe('PAPER_LOCKED')
    expect(
      await openNext(pdfOf(['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[]/Count 0>>'])),
    ).toBe('PAPER_DAMAGED')
    const huge = { ...fileOf('huge.pdf', broken).blob, size: EVIDENCE_LIMITS.maxPaperBytes + 1 }
    expect(
      await worker.fails('paper.open', {
        paperId: id('next'),
        file: {
          name: 'huge.pdf',
          blob: { ...huge, arrayBuffer: later, slice: () => huge } as StructuredCloneBlob,
        },
      }),
    ).toBe('PAPER_TOO_LARGE')
    const gone = new DOMException('The file changed.', 'NotReadableError')
    const unreadable = {
      size: 10,
      type: '',
      arrayBuffer: () => Promise.reject(gone),
      slice: () => unreadable,
    } as StructuredCloneBlob
    expect(
      await worker.fails('paper.open', {
        paperId: id('next'),
        file: { name: 'gone.pdf', blob: unreadable },
      }),
    ).toBe('FILE_UNREADABLE')
    expect(worker.host.openPapers).toBe(1)
    const request = { page: 1, width: 100, priority: 'visible' } as const
    await worker.call('paper.draw', { ...request, paperId: id('paper') })
    // Failed files do not count, so the next good one opens beside the first.
    await open(worker, paperPdf(), 'next')
    await worker.call('paper.draw', { ...request, paperId: id('next') })
    await worker.call('paper.draw', { ...request, paperId: id('paper') })
    expect(
      await worker.fails('paper.open', {
        paperId: id('third'),
        file: fileOf('third.pdf', paperPdf()),
      }),
    ).toBe('LIMIT_EXCEEDED')
  })

  it('closes a paper and stops its calls', async () => {
    const worker = start()
    await open(worker, heavyPdf(6_000))
    const drawing = worker.fails('paper.draw', {
      paperId: id('paper'),
      page: 1,
      width: 952,
      priority: 'visible',
    })
    const waiting = worker.fails('paper.text', { paperId: id('paper'), page: 2 })
    await later()
    await worker.call('paper.close', { paperId: id('paper') })
    expect(await drawing).toBe('STALE_ID')
    expect(await waiting).toBe('STALE_ID')
    expect(worker.host.openPapers).toBe(0)
    expect(await worker.fails('paper.pictures', { paperId: id('paper') })).toBe('STALE_ID')
  })

  it('cancels a drawing soon, and draws the next page', async () => {
    const worker = start()
    await open(worker, heavyPdf(6_000))
    const request = { paperId: id('paper'), width: 952, priority: 'visible' } as const
    const heavy = worker.fails('paper.draw', { ...request, page: 1 }, 'heavy')
    await new Promise((resolve) => setTimeout(resolve, 50))
    await worker.call('request.cancel', { targetRequestId: 'heavy' })
    expect(await heavy).toBe('ABORTED')
    await worker.call('paper.draw', { ...request, page: 2 })
  })
})

describe('citations of a paper', () => {
  const change = async (bytes: Parameters<typeof fileOf>[1], citation: unknown) => {
    const worker = start()
    return worker.call('check', {
      citation,
      source: { kind: 'file', file: fileOf('other.pdf', bytes) },
    })
  }

  it('cites a region of a page and tells yes, unclear and no', async () => {
    const worker = start()
    await open(worker, paperPdf())
    const area = { x: 70, y: 70, width: 150, height: 30 }
    const { citation, check } = await worker.call('cite', {
      kind: 'page-region',
      paperId: id('paper'),
      page: 1,
      area,
    })
    expect(check).toMatchObject({
      verdict: 'yes',
      checks: { file: true, pixels: true, words: true },
      placeFound: true,
      content: { page: 1, text: 'Depth 25 nm', file: { name: 'paper.pdf' } },
    })
    // The region grows to whole pixels of the citation, which are 0.64 points wide.
    for (const key of ['x', 'y', 'width', 'height'] as const)
      expect(Math.abs((check.area?.[key] ?? 0) - area[key])).toBeLessThan(1.3)
    // The JSON works in the library alone, and as text with a block of the Lab.
    const alone = await openCitation(JSON.stringify(citation), { file: paperPdf() })
    expect(alone.same).toBe('yes')
    const saved = JSON.stringify({ ...citation, lab: { kind: 'page-region' } })
    const again = await worker.call('check', {
      citation: saved,
      source: { kind: 'paper', paperId: id('paper') },
    })
    expect(again.verdict).toBe('yes')
    expect(again.content.lab).toEqual({ kind: 'page-region' })
    expect(again.reason).toContain('"lab"')

    const elsewhere = await change(paperPdf({ line: 310 }), citation)
    expect(elsewhere).toMatchObject({ verdict: 'unclear', checks: { file: false, pixels: true } })
    const inside = await change(paperPdf({ depth: '85' }), citation)
    expect(inside).toMatchObject({ verdict: 'no', placeFound: true })
    const noPaper = await change(gsfFile(), citation)
    expect(noPaper).toMatchObject({ verdict: 'no', placeFound: false })
  })

  it('counts a scanned page in its own pixels', async () => {
    const worker = start()
    await open(worker, paperPdf())
    const { check } = await worker.call('cite', {
      kind: 'page-region',
      paperId: id('paper'),
      page: 5,
      area: { x: 100, y: 200, width: 50, height: 60 },
    })
    expect(check.verdict).toBe('yes')
    expect(check.content).toMatchObject({
      size: { width: 306, height: 396 },
      place: { x: 50, y: 100, width: 25, height: 30 },
    })
    expect(check.area).toEqual({ x: 100, y: 200, width: 50, height: 60 })
  })

  it('cites a stored picture', async () => {
    const worker = start()
    await open(worker, paperPdf())
    const { citation, check } = await worker.call('cite', {
      kind: 'stored-picture',
      paperId: id('paper'),
      picture: 0,
      region: { x: 10, y: 10, width: 20, height: 20 },
    })
    expect(citation).toBeDefined()
    expect(check).toMatchObject({
      verdict: 'yes',
      content: { dataset: 0, size: PICTURE, place: { x: 10, y: 10, width: 20, height: 20 } },
    })
    expect(check.content.page).toBeUndefined()
  })

  it('refuses a place that the page does not have', async () => {
    const worker = start()
    await open(worker, paperPdf())
    const cited = (page: number, x: number) =>
      worker.fails('cite', {
        kind: 'page-region',
        paperId: id('paper'),
        page,
        area: { x, y: 10, width: 20, height: 20 },
      })
    expect(await cited(1, 700)).toBe('INVALID_PAYLOAD')
    expect(await cited(9, 10)).toBe('INVALID_PAYLOAD')
    expect(await cited(1, 600)).toBeUndefined()
  })
})

describe('citations of measured data', () => {
  const axes = [
    { id: 'x', length: 40 },
    { id: 'y', length: 30 },
  ]
  const region = { x: 4, y: 8, width: 2, height: 2 }
  const place: DataPlace = {
    dataset: 0,
    axes,
    components: 1,
    displayAxes: ['x', 'y'],
    fixedIndices: [],
    component: 0,
    region,
    measure: 'mean',
    shown: 5.5625,
  }
  const citeIn = (
    worker: ReturnType<typeof start>,
    change: Partial<DataPlace> = {},
    file = fileOf('surface.gsf', gsfFile()),
  ): Promise<CiteAnswer> =>
    worker.call('cite', { kind: 'data', file, place: { ...place, ...change } })

  it('confirms the number on the screen before it gives a citation', async () => {
    const worker = start()
    const { citation, check } = await citeIn(worker)
    expect(check).toMatchObject({
      verdict: 'yes',
      checks: { file: true, pixels: true, value: true },
      cited: { kind: 'mean', value: 5.5625, samples: { valid: 4, missing: 0 } },
      present: { kind: 'mean', value: 5.5625 },
    })
    expect(citation?.['value']).toMatchObject({ kind: 'mean', value: 5.5625 })
    for (const [measure, shown] of [
      ['minimum', 5],
      ['maximum', 6.125],
    ] as const)
      expect((await citeIn(worker, { measure, shown })).citation).toBeDefined()
    const sample = await citeIn(worker, {
      measure: 'sample',
      region: { x: 4, y: 8, width: 1, height: 1 },
      shown: 5,
    })
    expect(sample.check).toMatchObject({ verdict: 'yes', present: { kind: 'sample', value: 5 } })
  })

  it('gives no citation when the second reading gives another number', async () => {
    const { citation, check } = await citeIn(start(), { shown: 5.56 })
    expect(citation).toBeUndefined()
    expect(check).toMatchObject({
      verdict: 'no',
      cited: { value: 5.56 },
      present: { value: 5.5625 },
    })
  })

  it('names the cited plane by the order of the axes', async () => {
    const worker = start()
    const file = fileOf('cube.fits', fitsCube())
    const { citation } = await worker.call('cite', {
      kind: 'data',
      file,
      place: {
        dataset: 0,
        axes: [
          { id: 'x', length: 6 },
          { id: 'y', length: 5 },
          { id: 'frequency', length: 4 },
          { id: 'more', length: 1 },
        ],
        components: 1,
        displayAxes: ['x', 'y'],
        fixedIndices: [
          { axisId: 'frequency', index: 2 },
          { axisId: 'more', index: 0 },
        ],
        component: 0,
        region: { x: 2, y: 1, width: 1, height: 1 },
        measure: 'sample',
        shown: 212,
      },
    })
    const check = await worker.call('check', { citation, source: { kind: 'file', file } })
    expect(check).toMatchObject({
      verdict: 'yes',
      plane: {
        dataset: 0,
        displayAxes: [0, 1],
        fixedIndices: [
          { axis: 2, index: 2 },
          { axis: 3, index: 0 },
        ],
        component: 0,
      },
    })
  })

  it('compares a citation with other files', async () => {
    const worker = start()
    const { citation } = await citeIn(worker)
    const check = (bytes: Parameters<typeof fileOf>[1]): Promise<CitationCheck> =>
      worker.call('check', {
        citation,
        source: { kind: 'file', file: fileOf('copy.gsf', bytes) },
      })
    expect((await check(gsfFile())).verdict).toBe('yes')
    const outside = gsfFile()
    outside[outside.length - 2] = (outside.at(-2) ?? 0) ^ 1
    expect(await check(outside)).toMatchObject({
      verdict: 'unclear',
      checks: { file: false, value: true },
      present: { value: 5.5625 },
    })
    expect(await check(gsfFile(3))).toMatchObject({
      verdict: 'no',
      placeFound: true,
      cited: { value: 5.5625 },
      present: { value: 8.5625 },
    })
    const text = await check(new TextEncoder().encode('This is no image.'))
    expect(text).toMatchObject({
      verdict: 'no',
      placeFound: false,
      problem: 'This looks like text. Choose an image file or check the download.',
    })
    expect(text.present).toBeUndefined()
    // A smaller image opens, and it lacks the place.
    const small = await check(grayTiff())
    expect(small).toMatchObject({ verdict: 'no', placeFound: false })
    expect(small.problem).toBeUndefined()
  })

  it('finds the axis of a cube by its position', async () => {
    const worker = start()
    const cube = fileOf('cube.fits', fitsCube())
    const answer = await citeIn(
      worker,
      {
        axes: [
          { id: 'x', length: 6 },
          { id: 'y', length: 5 },
          // The reader of the Lab can use another name than the library.
          { id: 'axis-3', length: 4 },
          { id: 'axis-4', length: 1 },
        ],
        fixedIndices: [
          { axisId: 'axis-4', index: 0 },
          { axisId: 'axis-3', index: 2 },
        ],
        measure: 'sample',
        region: { x: 3, y: 4, width: 1, height: 1 },
        shown: 243,
      },
      cube,
    )
    expect(answer.check).toMatchObject({
      verdict: 'yes',
      present: { value: 243, unit: 'Jy/beam' },
    })
    expect(Object.values(answer.check.content.at).sort()).toEqual([0, 2])
    const wrong = await worker.fails('cite', { kind: 'data', file: cube, place })
    expect(wrong).toBe('CANNOT_CITE')
  })

  it('cites stored counts when the view shows them', async () => {
    const worker = start()
    const cube = fileOf('cube.cub', scaledCube())
    const at = {
      axes: [
        { id: 'x', length: 6 },
        { id: 'y', length: 5 },
      ],
      measure: 'sample',
      region: { x: 3, y: 2, width: 1, height: 1 },
    } as const
    const value = await citeIn(worker, { ...at, shown: 17.5 }, cube)
    expect(value.check).toMatchObject({ verdict: 'yes', present: { value: 17.5 } })
    expect(value.check.content.stored).toBeUndefined()
    const counts = await citeIn(worker, { ...at, shown: 15 }, cube)
    expect(counts.check).toMatchObject({
      verdict: 'yes',
      present: { value: 15 },
      content: { stored: true },
    })
    // Neither the value nor the count.
    const wrong = await citeIn(worker, { ...at, shown: 16 }, cube)
    expect(wrong.citation).toBeUndefined()
    expect(wrong.check).toMatchObject({ verdict: 'no', present: { value: 17.5 } })
  })

  it('cites a gray picture file, which the library reads as a color picture', async () => {
    const answer = await citeIn(
      start(),
      {
        axes: [
          { id: 'x', length: 8 },
          { id: 'y', length: 6 },
        ],
        region: { x: 3, y: 2, width: 2, height: 1 },
        shown: 19.5,
      },
      fileOf('gray.tif', grayTiff()),
    )
    expect(answer.check).toMatchObject({ verdict: 'yes', present: { kind: 'mean', value: 19.5 } })
  })

  it('does not cite a file that the library cannot open', async () => {
    const file = fileOf('notes.txt', new TextEncoder().encode('words'))
    expect(await start().fails('cite', { kind: 'data', file, place })).toBe('CANNOT_CITE')
  })
})

describe('reading a citation', () => {
  it('tells what is no citation, what is damaged and what is too new', async () => {
    const worker = start()
    const read = (citation: unknown) => worker.fails('citation.read', { citation })
    expect(await read('words')).toBe('NOT_A_CITATION')
    expect(await read('{}')).toBe('NOT_A_CITATION')
    expect(await read('{"citation":1}')).toBe('CITATION_DAMAGED')
    expect(await read('{"citation":2}')).toBe('CITATION_TOO_NEW')
    // A check says the same, and does not look at the file first.
    expect(
      await worker.fails('check', {
        citation: '{}',
        source: { kind: 'file', file: fileOf('a.gsf', gsfFile()) },
      }),
    ).toBe('NOT_A_CITATION')
  })

  it('says in plain words what is damaged', async () => {
    const bytes = gsfFile()
    const { citations } = await cite(bytes, { name: 'surface.gsf', point: { x: 2, y: 8 } })
    const [citation] = citations
    const citationWith = (place: object) =>
      JSON.stringify({ ...citation, regions: [{ ...citation?.regions[0], ...place }] })
    await expect(
      start().call('citation.read', { citation: citationWith({ x: 1e6 }) }),
    ).rejects.toThrow(
      /^CITATION_DAMAGED: This citation is damaged: "x" must be a whole number from 0 to \d+\.$/u,
    )
  })

  it('tells which file it needs', async () => {
    const bytes = gsfFile()
    const { citations } = await cite(bytes, { name: 'surface.gsf', point: { x: 2, y: 8 } })
    const lab = { kind: 'data-file', pixelSize: { value: 2, unit: 'nm', origin: 'user' } }
    const content = await start().call('citation.read', {
      citation: JSON.stringify({ ...citations[0], lab }),
    })
    expect(content).toMatchObject({
      file: { name: 'surface.gsf', bytes: bytes.length, sha256: citations[0]?.file.sha256 },
      size: { width: 40, height: 30 },
      place: { x: 2, y: 8, width: 1, height: 1 },
      value: { kind: 'sample', value: 3 },
      lab,
    })
  })
})

describe('messages', () => {
  it('answers a bad message with its own request ID', async () => {
    const { host } = start()
    const { response } = await host.handle({ requestId: 'mine', kind: 'paper.open' })
    expect(response).toMatchObject({
      requestId: 'mine',
      ok: false,
      error: { code: 'INVALID_MESSAGE' },
    })
    expect((await host.handle('hello')).response.requestId).toBe('invalid-request')
  })

  it('gives the pixels away as a transfer', async () => {
    const worker = start()
    await open(worker, paperPdf())
    const { response, transfer } = await worker.host.handle({
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      requestId: 'pixels',
      kind: 'paper.draw',
      payload: { paperId: 'paper', page: 4, width: 50, priority: 'background' },
    })
    expect(response.ok && response.kind === 'paper.draw' && response.payload.rgba.buffer).toBe(
      transfer[0],
    )
  })

  it('refuses a request ID that is in use, and too many requests', async () => {
    const worker = start()
    await open(worker, heavyPdf(6_000))
    const request = { paperId: id('paper'), page: 1, width: 952, priority: 'visible' } as const
    const all = Array.from({ length: EVIDENCE_LIMITS.maxRequests }, (_, index) =>
      worker.fails('paper.draw', request, `many-${index}`),
    )
    expect(await worker.fails('paper.draw', request, 'many-0')).toBe('INVALID_MESSAGE')
    expect(await worker.fails('paper.draw', request)).toBe('LIMIT_EXCEEDED')
    await worker.call('paper.close', { paperId: id('paper') })
    expect(new Set(await Promise.all(all))).toEqual(new Set(['STALE_ID']))
  })
})

const later = () =>
  new Promise<ArrayBuffer>((resolve) => setTimeout(resolve, 0, new ArrayBuffer(0)))
