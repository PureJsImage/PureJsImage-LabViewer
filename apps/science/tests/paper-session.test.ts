import {
  type CitationCheck,
  type CitationContent,
  type CiteAnswer,
  EvidenceError,
  type OpenedPaper,
  type PaperDrawing,
  type PaperDrawRequest,
  type PaperId,
  type PaperPicture,
  type PaperPicturePixels,
  type PaperPictures,
  type PaperText,
} from '@pji-workbench/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  type EvidenceCalls,
  PaperSession,
  savedRegion,
  sheetOf,
} from '../src/features/paper/paper-session.js'
import { sheetHeight } from '../src/features/paper/sheet.js'

const paperId = 'paper' as PaperId
const paper: OpenedPaper = {
  paperId,
  name: 'paper.pdf',
  bytes: 1234,
  pages: Array.from({ length: 30 }, (_, index) => ({
    page: index + 1,
    width: index === 4 ? 792 : 612,
    height: index === 4 ? 612 : 792,
    rotation: 0,
  })),
}
const figure: PaperPicture = {
  picture: 3,
  width: 2220,
  height: 1521,
  encoding: 'DCTDecode',
  fillsPage: false,
  places: [
    { picture: 3, page: 4, area: { x: 43, y: 282, width: 533, height: 365 } },
    { picture: 7, page: 6, area: { x: 43, y: 100, width: 266, height: 182 } },
  ],
}
const contents: PaperPictures = {
  paperId,
  pages: paper.pages.map(({ page }) => ({ page, text: true, hiddenText: false, scan: false })),
  pictures: [figure],
  omitted: 0,
  repaired: false,
}
const screen = { width: 874, height: 664, ratio: 1 }

interface Call<Result> {
  readonly request: Result extends PaperDrawing ? PaperDrawRequest : unknown
  readonly signal: AbortSignal | undefined
  answer(result: Result): void
  fail(error: unknown): void
}

/** A client whose answers come when the test wants them, also after the call was cancelled. */
function slowEvidence() {
  const draws: Call<PaperDrawing>[] = []
  const reads: { readonly request: Parameters<EvidenceCalls['readPicture']>[0] }[] = []
  const cites: Call<CiteAnswer>[] = []
  const checks: Call<CitationCheck>[] = []
  const texts: number[] = []
  const closed: PaperId[] = []
  const later = <Result>(list: Call<Result>[], request: unknown, signal?: AbortSignal) =>
    new Promise<Result>((answer, fail) => {
      list.push({ request, signal, answer, fail } as Call<Result>)
    })
  const calls: EvidenceCalls = {
    drawPage: (request, options) => later(draws, request, options?.signal),
    readPicture: async (request) => {
      reads.push({ request })
      const region = request.region ?? { x: 0, y: 0, width: 2220, height: 1521 }
      const reduction = request.fit ? Math.max(1, Math.floor(region.width / request.fit.width)) : 1
      return {
        paperId,
        picture: request.picture,
        pictureWidth: 2220,
        pictureHeight: 1521,
        region,
        width: Math.ceil(region.width / reduction),
        height: Math.ceil(region.height / reduction),
        reduction,
        hasAlpha: false,
        rgba: new Uint8ClampedArray(4),
      } satisfies PaperPicturePixels
    },
    listPictures: async () => contents,
    readText: async (_, page) => {
      texts.push(page)
      return { paperId, page, lines: [], notes: [] } satisfies PaperText
    },
    cite: (request, options) => later(cites, request, options?.signal),
    check: (request, options) => later(checks, request, options?.signal),
    closePaper: async (id) => {
      closed.push(id)
    },
  }
  return { calls, draws, reads, cites, checks, texts, closed }
}

const drawing = ({ page, width, region }: PaperDrawRequest): PaperDrawing => {
  const size = paper.pages[page - 1] ?? { width: 1, height: 1 }
  const height = sheetHeight({ kind: 'page', ...size }, width)
  return {
    paperId,
    page,
    pageWidth: width,
    pageHeight: height,
    region: region ?? { x: 0, y: 0, width, height },
    rgba: new Uint8ClampedArray(4),
    notes: [],
    elapsedMilliseconds: 1,
  }
}

/** Stands for a canvas. It keeps its size, so that a test knows which drawing it is. */
const image = (_: unknown, width: number, height: number) =>
  ({ width, height }) as unknown as HTMLCanvasElement

const turn = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

async function openSession() {
  const evidence = slowEvidence()
  const session = new PaperSession(paper, evidence.calls, image, screen)
  const started = session.start(new AbortController().signal)
  const [first] = evidence.draws
  if (!first) throw new Error('page 1 was not asked for')
  first.answer(drawing(first.request))
  await started
  await turn()
  /** Answers the newest drawing. */
  const draw = async () => {
    const last = evidence.draws.at(-1)
    if (!last) throw new Error('nothing was asked for')
    last.answer(drawing(last.request))
    await turn()
  }
  /** Shows a page after a rest, so that it is drawn at once. */
  const goTo = async (page: number) => {
    await vi.advanceTimersByTimeAsync(500)
    session.showPage(page)
    await turn()
    await draw()
  }
  return { session, evidence, draw, goTo }
}

describe('pages', () => {
  it('opens with the whole page 1 at the pixels of the screen', async () => {
    const { session, evidence } = await openSession()
    const { stage, whole, view, waiting, settled } = session.getState()
    expect(stage).toMatchObject({ kind: 'page', page: { page: 1 } })
    expect({ waiting, settled }).toEqual({ waiting: false, settled: true })
    expect(whole).toMatchObject({ width: view.width, region: { width: view.width } })
    expect(evidence.draws).toHaveLength(1)
  })

  it('shows the last of 20 pages that were asked for quickly, whatever comes back', async () => {
    const { session, evidence, draw } = await openSession()
    await vi.advanceTimersByTimeAsync(500)
    for (let page = 2; page <= 21; page += 1) {
      session.showPage(page)
      await vi.advanceTimersByTimeAsync(20)
    }
    await vi.advanceTimersByTimeAsync(200)
    const asked = evidence.draws.slice(1).filter(({ request }) => request.priority === 'visible')
    // Not one drawing for each page that passes by.
    expect(asked.length).toBeLessThan(4)
    expect(asked.at(-1)?.request.page).toBe(21)
    await draw()
    for (const late of asked.slice(0, -1)) late.answer(drawing(late.request))
    await turn()
    const { stage, whole, view, waiting } = session.getState()
    expect(stage).toMatchObject({ page: { page: 21 } })
    expect(waiting).toBe(false)
    expect(whole?.width).toBe(view.width)
  })

  it('goes back to the page before when the drawing is cancelled', async () => {
    const { session, evidence, goTo } = await openSession()
    await goTo(3)
    const before = session.getState()
    await vi.advanceTimersByTimeAsync(500)
    session.showPage(7)
    session.showPage(8)
    await turn()
    expect(session.getState()).toMatchObject({ waiting: true, stage: { page: { page: 8 } } })
    session.cancelDrawing()
    const after = session.getState()
    expect(after).toMatchObject({ waiting: false, stopped: true, stage: { page: { page: 3 } } })
    expect(after.whole).toBe(before.whole)
    const late = evidence.draws.at(-1)
    late?.answer(drawing(late.request))
    await turn()
    expect(session.getState().whole).toBe(before.whole)
  })

  it('says why a page has no drawing and still shows the others', async () => {
    const { session, evidence, goTo } = await openSession()
    await vi.advanceTimersByTimeAsync(500)
    session.showPage(2)
    await turn()
    evidence.draws.at(-1)?.fail(new EvidenceError('PAGE_TOO_COMPLEX', 'too much'))
    await turn()
    expect(session.getState()).toMatchObject({
      waiting: false,
      settled: true,
      problem: 'PAGE_TOO_COMPLEX',
      whole: undefined,
    })
    await goTo(3)
    expect(session.getState()).toMatchObject({ problem: undefined, stage: { page: { page: 3 } } })
  })

  it('draws a page again when a person asks for it', async () => {
    const { session, evidence, draw } = await openSession()
    await vi.advanceTimersByTimeAsync(500)
    session.showPage(2)
    await turn()
    evidence.draws.at(-1)?.fail(new EvidenceError('WORKER_CRASHED', 'gone'))
    await turn()
    expect(session.getState()).toMatchObject({ waiting: false, problem: 'WORKER_CRASHED' })
    await vi.advanceTimersByTimeAsync(500)
    session.drawAgain()
    await turn()
    expect(session.getState()).toMatchObject({ waiting: true, problem: undefined })
    await draw()
    expect(session.getState()).toMatchObject({ waiting: false, stage: { page: { page: 2 } } })
    expect(session.getState().whole).toBeDefined()
  })

  it('keeps the zoom from page to page and starts each page at its top', async () => {
    const { session, goTo } = await openSession()
    session.zoomBy(3)
    session.moveBy(0, -900)
    const { view } = session.getState()
    await goTo(2)
    expect(session.getState().view).toMatchObject({ width: view.width, y: 12 })
    // A page with another size has the same zoom, not the same width.
    await goTo(5)
    expect(session.getState().view.width).toBe(Math.round((view.width * 792) / 612))
    session.fit('width')
    await goTo(6)
    expect(session.getState()).toMatchObject({ mode: 'width', view: { width: 850, y: 12 } })
  })
})

describe('the sharp part', () => {
  it('is drawn after the view rests, at the width of the page on the screen', async () => {
    const { session, evidence, draw } = await openSession()
    session.zoomBy(2)
    await vi.advanceTimersByTimeAsync(60)
    session.zoomBy(2)
    expect(session.getState().settled).toBe(false)
    await vi.advanceTimersByTimeAsync(110)
    expect(evidence.draws).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(20)
    expect(evidence.draws).toHaveLength(2)
    const { view, whole } = session.getState()
    const request = evidence.draws[1]?.request
    expect(request).toMatchObject({ page: 1, width: view.width, priority: 'visible' })
    expect(request?.region?.width).toBeLessThan(view.width)
    await draw()
    const state = session.getState()
    expect(state.settled).toBe(true)
    expect(state.part).toMatchObject({ width: view.width, region: request?.region })
    expect(state.whole).toBe(whole)
  })

  it('is not drawn again for a small move, and never kept for another zoom', async () => {
    const { session, evidence, draw } = await openSession()
    session.zoomBy(4)
    await vi.advanceTimersByTimeAsync(130)
    await draw()
    session.moveBy(-40, -40)
    await vi.advanceTimersByTimeAsync(500)
    expect(evidence.draws).toHaveLength(2)
    session.zoomBy(1.1)
    await vi.advanceTimersByTimeAsync(130)
    expect(evidence.draws).toHaveLength(3)
    session.zoomBy(1.1)
    const old = evidence.draws[2]
    expect(old?.signal?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(130)
    expect(old?.signal?.aborted).toBe(true)
    await draw()
    old?.answer(drawing(old.request))
    await turn()
    expect(session.getState().part?.width).toBe(session.getState().view.width)
  })

  it('reads stored pixels only as fine as the file has them', async () => {
    const { session, evidence } = await openSession()
    session.showPicture(figure, 3)
    await turn()
    const { whole, view, choice } = session.getState()
    expect(evidence.reads.at(-1)?.request).toMatchObject({
      picture: 3,
      fit: { width: view.width, height: view.height },
    })
    expect(whole?.width).toBe(2220)
    expect(choice).toEqual({ kind: 'stored-picture', entry: figure, copy: 3 })
    session.fullSize()
    await vi.advanceTimersByTimeAsync(130)
    expect(evidence.reads.at(-1)?.request.region).toBeDefined()
    expect(session.getState().part?.madeFor).toBe(Number.POSITIVE_INFINITY)
    const count = evidence.reads.length
    session.zoomBy(3)
    await vi.advanceTimersByTimeAsync(500)
    // The part on the screen has every stored pixel already.
    expect(evidence.reads).toHaveLength(count)
  })
})

describe('small pictures', () => {
  it('draws only the pages that the strip shows, one at a time, and after the page', async () => {
    const { session, evidence, draw } = await openSession()
    session.wantThumbnails([1, 2, 3])
    session.wantThumbnails([8, 9])
    await turn()
    const small = () => evidence.draws.filter(({ request }) => request.priority === 'background')
    expect(small().map(({ request }) => request.page)).toEqual([1])
    await vi.advanceTimersByTimeAsync(500)
    session.showPage(10)
    expect(small()[0]?.signal?.aborted).toBe(true)
    small()[0]?.fail(new EvidenceError('ABORTED', 'cancelled'))
    await turn()
    expect(small()).toHaveLength(1)
    await draw()
    expect(small().map(({ request }) => request.page)).toEqual([1, 8])
    await draw()
    await draw()
    expect(session.thumbnail(8)).toMatchObject({ width: 104 })
    expect(session.thumbnail(9)).toBeDefined()
    expect(session.thumbnail(1)).toBeUndefined()
  })

  it('does not ask again for a page that cannot be drawn', async () => {
    const { session, evidence } = await openSession()
    session.wantThumbnails([4])
    await turn()
    evidence.draws.at(-1)?.fail(new EvidenceError('PAGE_TOO_COMPLEX', 'too much'))
    await turn()
    session.wantThumbnails([4])
    await turn()
    expect(evidence.draws).toHaveLength(2)
  })
})

describe('the chosen place', () => {
  const area = { x: 47, y: 286, width: 260, height: 172 }
  const answer: CiteAnswer = {
    citation: { page: 4 },
    check: {
      verdict: 'yes',
      reason: 'The same file.',
      checks: { file: true },
      placeFound: true,
      content: {
        file: { bytes: 1234, sha256: 'a'.repeat(64) },
        page: 4,
        at: {},
        size: { width: 2550, height: 3300 },
        place: { x: 1, y: 2, width: 3, height: 4 },
        notes: [],
        madeBy: 'purejsimage 0.34.0',
      },
      notes: [],
    },
  }

  it('belongs to its page, and a citation belongs to its region', async () => {
    const { session, evidence, goTo } = await openSession()
    await goTo(4)
    session.chooseArea(area)
    session.startCite()
    expect(evidence.cites[0]?.request).toEqual({ kind: 'page-region', paperId, page: 4, area })
    session.chooseArea({ ...area, x: 50 })
    expect(session.getState().cite).toEqual({ state: 'none' })
    expect(evidence.cites[0]?.signal?.aborted).toBe(true)
    evidence.cites[0]?.answer(answer)
    await turn()
    expect(session.getState().cite).toEqual({ state: 'none' })
    session.startCite()
    evidence.cites[1]?.answer(answer)
    await turn()
    expect(session.getState().cite).toMatchObject({ state: 'done' })
    await goTo(5)
    expect(session.getState().choice).toMatchObject({ page: 4 })
    expect(session.getState().cite).toMatchObject({ state: 'done' })
  })

  it('cites the copy on the open page, and comes back from the picture to the region', async () => {
    const { session, evidence, goTo } = await openSession()
    await goTo(6)
    session.chooseArea({ x: 50, y: 110, width: 20, height: 20 })
    session.zoomBy(2)
    const { view, choice } = session.getState()
    session.showPicture(figure, 7)
    await turn()
    session.startCite()
    expect(evidence.cites[0]?.request).toEqual({ kind: 'stored-picture', paperId, picture: 7 })
    session.chooseArea({ x: 10, y: 20, width: 30, height: 40 })
    session.startCite()
    expect(evidence.cites[1]?.request).toMatchObject({
      picture: 7,
      region: { x: 10, y: 20, width: 30, height: 40 },
    })
    session.removeRegion()
    expect(session.getState().choice).toEqual({ kind: 'stored-picture', entry: figure, copy: 7 })
    session.backToPage()
    expect(session.getState()).toMatchObject({
      stage: { kind: 'page', page: { page: 6 } },
      waiting: false,
      view,
      choice,
    })
  })

  it('has the words of the page of the place, which are read once', async () => {
    const { session, evidence, goTo } = await openSession()
    await goTo(4)
    expect(evidence.texts).toEqual([])
    for (const x of [44, 45, 46]) session.chooseArea({ ...area, x })
    await turn()
    expect(session.getState().text).toMatchObject({ page: 4 })
    session.chooseFigure(figure, 3)
    session.showPicture(figure, 3)
    await turn()
    expect(session.getState().text).toMatchObject({ page: 4 })
    await goTo(5)
    expect(session.getState().text).toMatchObject({ page: 4 })
    session.showPicture(figure, 7)
    await turn()
    expect(session.getState().text).toMatchObject({ page: 6 })
    expect(evidence.texts).toEqual([4, 6])
  })

  it('zooms to a figure that was clicked', async () => {
    const { session, goTo } = await openSession()
    await goTo(4)
    const { view } = session.getState()
    session.chooseFigure(figure, 3)
    const now = session.getState()
    expect(now.choice).toEqual({ kind: 'stored-picture', entry: figure, copy: 3 })
    expect(now.view.width).toBeGreaterThan(view.width)
    expect(now.mode).toBe('free')
  })

  const content: CitationContent = { ...answer.check.content }
  it('opens a citation at its page and place', async () => {
    const { session, evidence, draw } = await openSession()
    session.openCitation('saved.citation.json', content, { page: 4 })
    expect(session.getState().citation?.answer).toEqual({ state: 'checking' })
    evidence.checks[0]?.answer({ ...answer.check, area })
    await turn()
    await vi.advanceTimersByTimeAsync(200)
    await draw()
    expect(session.getState()).toMatchObject({
      stage: { kind: 'page', page: { page: 4 } },
      citation: { answer: { state: 'done' } },
      // The cited place is no region of the person.
      choice: undefined,
    })
    session.closeCitation()
    expect(session.getState().citation).toBeUndefined()
  })

  it('opens a cited picture, and keeps the page when this file has no such place', async () => {
    const { session, evidence } = await openSession()
    const { page: _, ...rest } = content
    session.openCitation('saved.citation.json', { ...rest, dataset: 7 }, {})
    evidence.checks[0]?.answer(answer.check)
    await turn()
    expect(session.getState().stage).toMatchObject({ kind: 'picture', copy: 7 })
    session.backToPage()
    session.openCitation('other.citation.json', { ...content, page: 40 }, {})
    evidence.checks[1]?.answer({ ...answer.check, verdict: 'no', placeFound: false })
    await turn()
    expect(session.getState().stage).toMatchObject({ kind: 'page', page: { page: 1 } })
  })
})

describe('saving and closing', () => {
  it('draws a region at 300 dpi with at most 4000 pixels on a side', () => {
    const area = { x: 47, y: 286, width: 260, height: 172 }
    expect(savedRegion({ width: 612, height: 792 }, area)).toEqual({
      width: 2550,
      region: { x: 196, y: 1192, width: 1083, height: 716 },
    })
    const poster = { width: 3370, height: 2384 }
    const { region } = savedRegion(poster, { x: 0, y: 0, ...poster })
    expect(region.width).toBeLessThanOrEqual(4000)
    expect(region.width).toBeGreaterThan(3990)
    expect(region.width * region.height).toBeLessThan(16_000_000)
  })

  it('closes the paper once and stops everything', async () => {
    const { session, evidence } = await openSession()
    session.showPage(2)
    await turn()
    let changes = 0
    session.subscribe(() => {
      changes += 1
    })
    session.close()
    expect(evidence.closed).toEqual([paperId])
    await vi.advanceTimersByTimeAsync(1000)
    const last = evidence.draws.at(-1)
    last?.answer(drawing(last.request))
    await turn()
    expect(changes).toBe(0)
    expect(sheetOf(session.getState().stage)).toMatchObject({ kind: 'page' })
  })
})
