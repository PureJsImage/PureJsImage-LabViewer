import {
  type CitationCheck,
  type CitationContent,
  type CitationJson,
  type CiteAnswer,
  type CiteRequest,
  EvidenceError,
  type EvidenceErrorCode,
  type OpenedPaper,
  type PageArea,
  type PaperNote,
  type PaperPage,
  type PaperPicture,
  type PaperPictures,
  type PaperText,
  type Region,
} from '@pji-workbench/contracts'
import type { EvidenceWorkerClient } from '@pji-workbench/imaging/evidence'

import {
  type FitMode,
  fitSheet,
  fullSize,
  holds,
  moveSheet,
  type Point,
  type Screen,
  type SheetSize,
  type SheetView,
  sheetHeight,
  showArea,
  shownRegion,
  standing,
  type Turn,
  turnSheet,
  zoomSheet,
} from './sheet.js'

export type EvidenceCalls = Pick<
  EvidenceWorkerClient,
  'drawPage' | 'listPictures' | 'readPicture' | 'readText' | 'cite' | 'check' | 'closePaper'
>

/** What the middle shows: a page, or one stored picture alone. */
export type Stage =
  | Readonly<{ kind: 'page'; page: PaperPage }>
  | Readonly<{
      kind: 'picture'
      entry: PaperPicture
      /** The copy to read and to cite. */
      copy: number
      /** The page to go back to. */
      page: PaperPage
    }>

/** What the Place tab is about. */
export type Choice =
  | Readonly<{ kind: 'page-region'; page: number; area: PageArea }>
  | Readonly<{
      kind: 'stored-picture'
      entry: PaperPicture
      copy: number
      /** A part in stored pixels. Left out for the whole picture. */
      region?: Region
    }>

/** Pixels of a part of a sheet. `region` counts on a sheet that is `width` wide. */
export interface SheetImage {
  readonly source: CanvasImageSource
  readonly region: Region
  readonly width: number
  /** Width of the view it was made for. Infinite when the file has no finer pixels. */
  readonly madeFor: number
}

export type CiteState =
  | Readonly<{ state: 'none' | 'checking' }>
  | Readonly<{ state: 'done'; answer: CiteAnswer }>
  | Readonly<{ state: 'failed'; code: EvidenceErrorCode; reason: string }>

/** A citation that a person opened together with this paper. */
export interface OpenedCitation {
  readonly name: string
  readonly content: CitationContent
  readonly answer:
    | Readonly<{ state: 'checking' }>
    | Readonly<{ state: 'done'; check: CitationCheck }>
    | Readonly<{ state: 'failed'; code: EvidenceErrorCode; reason: string }>
}

export type PaperTab = 'place' | 'pictures' | 'info'
export type PaperTool = 'move' | 'region'

export interface PaperState {
  readonly stage: Stage
  /** The stage has no drawing of its own yet. */
  readonly waiting: boolean
  /** Nothing is missing on the screen: no drawing waits or runs. */
  readonly settled: boolean
  readonly whole: SheetImage | undefined
  readonly part: SheetImage | undefined
  readonly view: SheetView
  readonly mode: FitMode
  readonly screen: Screen
  readonly tool: PaperTool
  readonly choice: Choice | undefined
  readonly contents: PaperPictures | undefined
  /** The list of pictures could not be made. */
  readonly contentsFailed: EvidenceErrorCode | undefined
  /** The text of the page of the chosen place. */
  readonly text: PaperText | undefined
  readonly cite: CiteState
  readonly citation: OpenedCitation | undefined
  readonly notes: readonly PaperNote[]
  /** Why the stage has no drawing. */
  readonly problem: EvidenceErrorCode | undefined
  /** A person stopped the last drawing. */
  readonly stopped: boolean
  readonly tab: PaperTab
  /** The place under the pointer, in units of the sheet. */
  readonly pointer: Point | undefined
}

/** One whole drawing below this size. Above it only the part on the screen is drawn. */
const WHOLE_PIXELS = 3_000_000
/** Room for the part on the screen and a little around it. */
const PART_PIXELS = 8_000_000
/** Part of the room that is drawn on each side, for small moves. */
const AROUND = 0.2
const REST_MILLISECONDS = 120
/** Two pages in less than this time: the next one waits, because more can follow. */
const HURRY_MILLISECONDS = 150
const THUMBNAIL_LIMIT = 120
const TEXT_LIMIT = 8
export const THUMBNAIL_WIDTH = 104
const PICTURE_THUMBNAIL = { width: 64, height: 48 } as const

/** The page where a chosen place lies. A picture that no page shows has none. */
export const pageOf = (choice: Choice | undefined): number | undefined =>
  choice?.kind === 'stored-picture'
    ? choice.entry.places.find(({ picture }) => picture === choice.copy)?.page
    : choice?.page

export function sheetOf(stage: Stage): SheetSize {
  return stage.kind === 'page'
    ? { kind: 'page', width: stage.page.width, height: stage.page.height }
    : { kind: 'picture', width: stage.entry.width, height: stage.entry.height }
}

export const codeOf = (error: unknown): EvidenceErrorCode =>
  error instanceof EvidenceError ? error.code : 'INTERNAL_ERROR'

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : '')

const pause = (milliseconds: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const stop = (): void => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop)
      resolve()
    }, milliseconds)
    signal.addEventListener('abort', stop, { once: true })
  })

/** What a person gets back when the next drawing is cancelled. */
type Before = Pick<
  PaperState,
  'stage' | 'whole' | 'part' | 'view' | 'mode' | 'choice' | 'notes' | 'problem' | 'text'
>

/**
 * One open paper: what the view shows, and every call for it. An answer counts only while the call
 * that asked for it is the newest of its kind.
 */
export class PaperSession {
  readonly #listeners = new Set<() => void>()
  readonly #thumbnails = new Map<string, HTMLCanvasElement | null>()
  readonly #texts = new Map<number, PaperText>()
  readonly #textAsked = new Set<number>()
  readonly #turns = new Map<number, Turn>()
  #state: PaperState
  #before: Before | undefined
  /** The place on the page that "Back to page 4" returns to. */
  #page: Before | undefined
  #load = new AbortController()
  #part = new AbortController()
  #side = new AbortController()
  #cite = new AbortController()
  #check = new AbortController()
  readonly #closed = new AbortController()
  #rest: ReturnType<typeof setTimeout> | undefined
  #switchedAt = Number.NEGATIVE_INFINITY
  #wantedPages: readonly number[] = []
  #wantedPictures: readonly number[] = []
  #sideRuns = false

  constructor(
    readonly paper: OpenedPaper,
    private readonly evidence: EvidenceCalls,
    private readonly makeImage: (
      rgba: Uint8ClampedArray<ArrayBuffer>,
      width: number,
      height: number,
    ) => HTMLCanvasElement,
    screen: Screen,
  ) {
    const [page] = paper.pages
    if (!page) throw new EvidenceError('PAPER_DAMAGED', 'This PDF has no pages.')
    const stage: Stage = { kind: 'page', page }
    this.#state = {
      stage,
      waiting: true,
      settled: false,
      whole: undefined,
      part: undefined,
      view: fitSheet(sheetOf(stage), screen, 'page'),
      mode: 'page',
      screen,
      tool: 'move',
      choice: undefined,
      contents: undefined,
      contentsFailed: undefined,
      text: undefined,
      cite: { state: 'none' },
      citation: undefined,
      notes: [],
      problem: undefined,
      stopped: false,
      tab: 'place',
      pointer: undefined,
    }
  }

  readonly getState = (): PaperState => this.#state

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  #set(change: Partial<PaperState>): void {
    if (this.#closed.signal.aborted) return
    this.#state = { ...this.#state, ...change }
    for (const listener of this.#listeners) listener()
  }

  /** Draws page 1. A failure of this first page is the failure of the paper. */
  async start(signal: AbortSignal): Promise<void> {
    const stop = (): void => this.#load.abort(signal.reason)
    signal.addEventListener('abort', stop, { once: true })
    try {
      await this.#draw(this.#load.signal)
    } finally {
      signal.removeEventListener('abort', stop)
    }
    signal.throwIfAborted()
    void this.#list()
  }

  close(): void {
    this.#listeners.clear()
    clearTimeout(this.#rest)
    for (const control of [this.#load, this.#part, this.#side, this.#cite, this.#check])
      control.abort()
    this.#closed.abort()
    this.#thumbnails.clear()
    void this.evidence.closePaper(this.paper.paperId).catch(() => undefined)
  }

  // Pages

  get pageCount(): number {
    return this.paper.pages.length
  }

  /** The page on the stage, or the page behind a stored picture. */
  get pageNumber(): number {
    return this.#state.stage.page.page
  }

  showPage(
    number: number,
    options: { readonly end?: boolean; readonly area?: PageArea } = {},
  ): void {
    const page = this.paper.pages[Math.max(1, Math.min(this.pageCount, Math.round(number))) - 1]
    if (!page) return
    const { stage } = this.#state
    if (stage.kind === 'page' && stage.page === page) {
      if (options.area) this.#show(options.area)
      return
    }
    const { view, mode, screen } = this.#state
    const next: Stage = { kind: 'page', page }
    const sheet = sheetOf(next)
    const turn = this.#turns.get(page.page) ?? 0
    const fromPicture = stage.kind === 'picture' ? this.#page : undefined
    const oldMode = fromPicture?.mode ?? mode
    const oldView = fromPicture?.view ?? view
    let nextView: SheetView
    if (options.area) nextView = showArea(sheet, screen, turn, options.area)
    else if (oldMode === 'free') {
      // The next page has the same zoom and starts at its top.
      const width = Math.max(1, Math.round((oldView.width * page.width) / stage.page.width))
      const same = { ...oldView, turn, width, height: sheetHeight(sheet, width) }
      nextView = moveSheet(
        { ...same, y: options.end ? -Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER },
        screen,
        0,
        0,
      )
    } else {
      nextView = fitSheet(sheet, screen, oldMode, turn)
      if (options.end) nextView = moveSheet(nextView, screen, 0, -Number.MAX_SAFE_INTEGER)
    }
    const choice = fromPicture ? fromPicture.choice : this.#state.choice
    this.#page = undefined
    this.#enter(next, nextView, options.area ? 'free' : oldMode, choice)
  }

  /** Back to what was on the screen before. */
  cancelDrawing(): void {
    const before = this.#before
    if (!this.#state.waiting || !before) return
    this.#load.abort()
    this.#before = undefined
    this.#set({ ...before, waiting: false, stopped: true })
    this.#needText()
    this.#settle(0)
  }

  /** After a failure that can have passed, for example when the Worker stopped. */
  drawAgain(): void {
    const { stage, view, mode, choice, contentsFailed, problem } = this.#state
    if (problem) this.#enter(stage, view, mode, choice)
    if (!contentsFailed) return
    this.#set({ contentsFailed: undefined })
    void this.#list()
  }

  /** One stored picture alone, with its own pixels. */
  showPicture(entry: PaperPicture, copy: number): void {
    const { stage, screen } = this.#state
    if (stage.kind === 'picture' && stage.copy === copy) return
    if (stage.kind === 'page') this.#page = this.#now()
    const next: Stage = { kind: 'picture', entry, copy, page: stage.page }
    this.#enter(next, fitSheet(sheetOf(next), screen, 'page'), 'page', {
      kind: 'stored-picture',
      entry,
      copy,
    })
    this.#set({ tab: 'place' })
  }

  backToPage(): void {
    const { stage, screen } = this.#state
    if (stage.kind !== 'picture') return
    const page = this.#page
    this.#page = undefined
    this.#load.abort()
    this.#before = undefined
    if (page?.whole && page.stage.kind === 'page') {
      // The window can have another size now.
      const view =
        page.mode === 'free'
          ? moveSheet(page.view, screen, 0, 0)
          : fitSheet(sheetOf(page.stage), screen, page.mode, page.view.turn)
      this.#resetCite()
      this.#set({ ...page, view, waiting: false, pointer: undefined })
      this.#needText()
      this.#settle(0)
      return
    }
    const next: Stage = { kind: 'page', page: stage.page }
    this.#enter(next, fitSheet(sheetOf(next), screen, 'page'), 'page', page?.choice)
  }

  #now(): Before {
    const { stage, whole, part, view, mode, choice, notes, problem, text } = this.#state
    return { stage, whole, part, view, mode, choice, notes, problem, text }
  }

  #enter(stage: Stage, view: SheetView, mode: FitMode, choice: Choice | undefined): void {
    // Several pages in a row: "Cancel" goes back to the last one that was drawn.
    if (!this.#state.waiting) this.#before = this.#now()
    this.#load.abort()
    this.#part.abort()
    this.#side.abort()
    clearTimeout(this.#rest)
    const load = new AbortController()
    this.#load = load
    if (choice !== this.#state.choice) this.#resetCite()
    const thumbnail = stage.kind === 'page' ? this.thumbnail(stage.page.page) : undefined
    this.#set({
      stage,
      view,
      mode,
      choice,
      waiting: true,
      settled: false,
      stopped: false,
      problem: undefined,
      pointer: undefined,
      part: undefined,
      notes: [],
      // The thumbnail stands for the page until the page is drawn.
      whole: thumbnail && {
        source: thumbnail,
        region: { x: 0, y: 0, width: thumbnail.width, height: thumbnail.height },
        width: thumbnail.width,
        madeFor: 0,
      },
    })
    this.#needText()
    const now = performance.now()
    const hurry = now - this.#switchedAt < HURRY_MILLISECONDS
    this.#switchedAt = now
    void (hurry ? pause(HURRY_MILLISECONDS, load.signal) : Promise.resolve())
      .then(() => this.#draw(load.signal))
      .catch((error: unknown) => {
        if (load.signal.aborted) return
        this.#before = undefined
        this.#set({ waiting: false, settled: true, whole: undefined, problem: codeOf(error) })
      })
      .finally(() => {
        if (this.#load === load) void this.#readSide()
      })
  }

  /** The first drawing of the stage. */
  async #draw(signal: AbortSignal): Promise<void> {
    const { stage, view, screen } = this.#state
    const sheet = sheetOf(stage)
    if (stage.kind === 'picture') {
      const image = await this.#readPicture(stage.copy, undefined, standing(view), view, signal)
      signal.throwIfAborted()
      this.#arrive({ whole: image })
      return
    }
    const small = view.width * view.height <= WHOLE_PIXELS
    const width = small ? view.width : fitSheet(sheet, screen, 'page').width
    const drawn = await this.evidence.drawPage(
      { paperId: this.paper.paperId, page: stage.page.page, width, priority: 'visible' },
      { signal },
    )
    signal.throwIfAborted()
    this.#arrive({
      whole: {
        source: this.makeImage(drawn.rgba, drawn.region.width, drawn.region.height),
        region: drawn.region,
        width: drawn.pageWidth,
        madeFor: drawn.pageWidth,
      },
      notes: drawn.notes,
    })
  }

  #arrive(change: Partial<PaperState>): void {
    this.#before = undefined
    this.#set({ ...change, waiting: false, problem: undefined })
    this.#settle(0)
  }

  async #readPicture(
    picture: number,
    region: Region | undefined,
    fit: { readonly width: number; readonly height: number },
    view: SheetView,
    signal: AbortSignal,
  ): Promise<SheetImage> {
    const read = await this.evidence.readPicture(
      {
        paperId: this.paper.paperId,
        picture,
        ...(region ? { region } : {}),
        fit: { width: Math.max(1, fit.width), height: Math.max(1, fit.height) },
      },
      { signal },
    )
    return {
      source: this.makeImage(read.rgba, read.width, read.height),
      region: read.region,
      width: read.pictureWidth,
      madeFor: read.reduction === 1 ? Number.POSITIVE_INFINITY : view.width,
    }
  }

  // The view

  #look(view: SheetView, mode: FitMode): void {
    this.#set({ view, mode })
    this.#settle(REST_MILLISECONDS)
  }

  /** After the view came to rest: draw the part on the screen with the pixels of this zoom. */
  #settle(wait: number): void {
    clearTimeout(this.#rest)
    if (this.#state.waiting) return
    const needed = this.#neededPart()
    if (!needed) {
      this.#part.abort()
      if (!this.#state.settled) this.#set({ settled: true })
      return
    }
    if (this.#state.settled) this.#set({ settled: false })
    this.#rest = setTimeout(() => {
      this.#part.abort()
      const part = new AbortController()
      this.#part = part
      this.#drawPart(needed, part.signal)
        .then((image) => {
          if (!part.signal.aborted) this.#set({ part: image, settled: true })
        })
        .catch(() => {
          // The whole drawing stays. It is less sharp, but it is right.
          if (!part.signal.aborted) this.#set({ settled: true })
        })
    }, wait)
  }

  /** The region to draw, in the pixels that the drawing counts in. */
  #neededPart(): Region | undefined {
    const { stage, view, screen, whole, part, problem } = this.#state
    if (problem) return undefined
    const sheet = sheetOf(stage)
    const shown = shownRegion(view, screen)
    if (!shown) return undefined
    const scale = sheet.kind === 'page' ? 1 : sheet.width / view.width
    const inSheet = (region: Region): Region => {
      if (scale === 1) return region
      const x = Math.floor(region.x * scale)
      const y = Math.floor(region.y * scale)
      return {
        x,
        y,
        width: Math.min(sheet.width, Math.ceil((region.x + region.width) * scale)) - x,
        height: Math.min(sheet.height, Math.ceil((region.y + region.height) * scale)) - y,
      }
    }
    const sharp = (image: SheetImage | undefined): boolean =>
      image !== undefined &&
      (sheet.kind === 'page' ? image.madeFor === view.width : image.madeFor >= view.width) &&
      holds(image.region, inSheet(shown))
    if (sharp(whole) || sharp(part)) return undefined
    const wider = shownRegion(view, screen, AROUND)
    return inSheet(wider && wider.width * wider.height <= PART_PIXELS ? wider : shown)
  }

  async #drawPart(region: Region, signal: AbortSignal): Promise<SheetImage> {
    const { stage, view } = this.#state
    if (stage.kind === 'picture') {
      const scale = view.width / stage.entry.width
      const fit = {
        width: Math.ceil(region.width * scale),
        height: Math.ceil(region.height * scale),
      }
      return this.#readPicture(stage.copy, region, fit, view, signal)
    }
    const drawn = await this.evidence.drawPage(
      {
        paperId: this.paper.paperId,
        page: stage.page.page,
        width: view.width,
        region,
        priority: 'visible',
      },
      { signal },
    )
    return {
      source: this.makeImage(drawn.rgba, drawn.region.width, drawn.region.height),
      region: drawn.region,
      width: drawn.pageWidth,
      madeFor: drawn.pageWidth,
    }
  }

  resize(screen: Screen): void {
    const { stage, mode, view, screen: old } = this.#state
    if (screen.width < 1 || screen.height < 1) return
    if (screen.width === old.width && screen.height === old.height && screen.ratio === old.ratio)
      return
    let next = view
    if (mode !== 'free') {
      const fit = fitSheet(sheetOf(stage), screen, mode, view.turn)
      // A page as wide as the window stays at the lines that a person reads.
      next = mode === 'page' ? fit : { ...fit, y: (view.y * fit.width) / view.width }
    }
    this.#set({ screen })
    this.#look(moveSheet(next, screen, 0, 0), mode)
  }

  fit(mode: 'page' | 'width'): void {
    const { stage, screen, view } = this.#state
    this.#look(fitSheet(sheetOf(stage), screen, mode, view.turn), mode)
  }

  fullSize(): void {
    const { stage, screen, view } = this.#state
    this.#look(fullSize(sheetOf(stage), view, screen), 'free')
  }

  zoomBy(factor: number, at?: Point): void {
    const { stage, screen, view } = this.#state
    // Small steps of a wheel must not get lost when the width is rounded.
    const wanted = view.width * factor
    const width = factor > 1 ? Math.max(view.width + 1, wanted) : Math.min(view.width - 1, wanted)
    this.#look(zoomSheet(sheetOf(stage), view, screen, width, at), 'free')
  }

  /** False when the sheet is at its edge already. */
  moveBy(x: number, y: number): boolean {
    const { view, screen, mode } = this.#state
    const next = moveSheet(view, screen, x, y)
    if (next.x === view.x && next.y === view.y) return false
    // A page that is as wide as the window stays so when it moves down.
    this.#look(next, mode === 'page' ? 'free' : mode)
    return true
  }

  turnView(): void {
    const { stage, screen, view, mode } = this.#state
    if (stage.kind !== 'page') return
    const turn = ((view.turn + 90) % 360) as Turn
    this.#turns.set(stage.page.page, turn)
    const sheet = sheetOf(stage)
    this.#look(
      mode === 'free' ? turnSheet(sheet, view, screen, turn) : fitSheet(sheet, screen, mode, turn),
      mode,
    )
  }

  #show(area: PageArea): void {
    const { stage, screen, view } = this.#state
    this.#look(showArea(sheetOf(stage), screen, view.turn, area), 'free')
  }

  point(pointer: Point | undefined): void {
    this.#set({ pointer })
  }

  setTool(tool: PaperTool): void {
    this.#set({ tool })
  }

  setTab(tab: PaperTab): void {
    this.#set({ tab })
  }

  // The place that a person chose

  choose(choice: Choice | undefined): void {
    this.#resetCite()
    this.#set({ choice, ...(choice ? { tab: 'place' as const } : {}) })
    this.#needText()
  }

  /** While a region is drawn or moved. */
  chooseArea(area: PageArea): void {
    const { stage } = this.#state
    this.choose(
      stage.kind === 'page'
        ? { kind: 'page-region', page: stage.page.page, area }
        : { kind: 'stored-picture', entry: stage.entry, copy: stage.copy, region: area },
    )
  }

  removeRegion(): void {
    const { stage } = this.#state
    this.choose(
      stage.kind === 'picture'
        ? { kind: 'stored-picture', entry: stage.entry, copy: stage.copy }
        : undefined,
    )
  }

  /** A figure on the page: choose it and show it large. */
  chooseFigure(entry: PaperPicture, copy: number): void {
    const place = entry.places.find(({ picture }) => picture === copy)
    this.choose({ kind: 'stored-picture', entry, copy })
    if (place) this.showPage(place.page, { area: place.area })
  }

  // Citations

  startCite(): void {
    const { choice } = this.#state
    if (!choice) return
    this.#cite.abort()
    const control = new AbortController()
    this.#cite = control
    this.#set({ cite: { state: 'checking' } })
    const { paperId } = this.paper
    const request: CiteRequest =
      choice.kind === 'page-region'
        ? { kind: 'page-region', paperId, page: choice.page, area: choice.area }
        : {
            kind: 'stored-picture',
            paperId,
            picture: choice.copy,
            ...(choice.region ? { region: choice.region } : {}),
          }
    this.evidence.cite(request, { signal: control.signal }).then(
      (answer) => {
        if (control.signal.aborted) return
        // A citation counts in whole pixels of the page. From now on the region has that size too.
        const { area } = answer.check
        const cited = choice.kind === 'page-region' && area ? { ...choice, area } : choice
        this.#set({ cite: { state: 'done', answer }, choice: cited })
      },
      (error: unknown) => {
        if (control.signal.aborted) return
        this.#set({ cite: { state: 'failed', code: codeOf(error), reason: reasonOf(error) } })
      },
    )
  }

  cancelCite(): void {
    this.#resetCite()
  }

  #resetCite(): void {
    this.#cite.abort()
    if (this.#state.cite.state !== 'none') this.#set({ cite: { state: 'none' } })
  }

  /** Looks for the place of a saved citation in this paper and shows it. */
  openCitation(name: string, content: CitationContent, citation: CitationJson | string): void {
    this.#check.abort()
    const control = new AbortController()
    this.#check = control
    const { paperId } = this.paper
    this.#set({ tab: 'place', citation: { name, content, answer: { state: 'checking' } } })
    this.evidence
      .check({ citation, source: { kind: 'paper', paperId } }, { signal: control.signal })
      .then(
        (check) => {
          if (control.signal.aborted) return
          this.#set({ citation: { name, content, answer: { state: 'done', check } } })
          this.showCited()
        },
        (error: unknown) => {
          if (control.signal.aborted) return
          const answer = { state: 'failed', code: codeOf(error), reason: reasonOf(error) } as const
          this.#set({ citation: { name, content, answer } })
        },
      )
  }

  /** Goes to the cited place, when this file has it. */
  showCited(): void {
    const { citation, contents } = this.#state
    if (citation?.answer.state !== 'done') return
    const { check, content } = { check: citation.answer.check, content: citation.content }
    if (check.area && content.page) this.showPage(content.page, { area: check.area })
    else if (check.placeFound && content.dataset !== undefined) {
      const entry = contents?.pictures.find(
        ({ picture, places }) =>
          picture === content.dataset || places.some((place) => place.picture === content.dataset),
      )
      if (entry) this.showPicture(entry, content.dataset)
    }
  }

  closeCitation(): void {
    this.#check.abort()
    this.#set({ citation: undefined })
  }

  // Lists, words and thumbnails

  async #list(): Promise<void> {
    try {
      const contents = await this.evidence.listPictures(this.paper.paperId, {
        signal: this.#closed.signal,
      })
      this.#set({ contents })
      // A cited picture is found by this list.
      if (this.#state.citation?.content.dataset !== undefined) this.showCited()
    } catch (error) {
      this.#set({ contentsFailed: codeOf(error) })
    }
  }

  /** Words are read for the page that a person works with, not for each page that passes by. */
  #needText(): void {
    const page = pageOf(this.#state.choice)
    const text = page === undefined ? undefined : this.#texts.get(page)
    if (text !== this.#state.text) this.#set({ text })
    if (page === undefined || text || this.#textAsked.has(page)) return
    this.#textAsked.add(page)
    this.evidence
      .readText(this.paper.paperId, page, { signal: this.#closed.signal })
      .then((read) => {
        const [first] = this.#texts.keys()
        if (this.#texts.size >= TEXT_LIMIT && first !== undefined) {
          this.#texts.delete(first)
          this.#textAsked.delete(first)
        }
        this.#texts.set(page, read)
        if (pageOf(this.#state.choice) === page) this.#set({ text: read })
      })
      // A page without readable words is cited all the same.
      .catch(() => undefined)
  }

  thumbnail(page: number): HTMLCanvasElement | undefined {
    return this.#thumbnails.get(`page ${page}`) ?? undefined
  }

  pictureThumbnail(picture: number): HTMLCanvasElement | undefined {
    return this.#thumbnails.get(`picture ${picture}`) ?? undefined
  }

  /** The pages that the strip shows now. Only these are drawn. */
  wantThumbnails(pages: readonly number[]): void {
    this.#wantedPages = pages
    void this.#readSide()
  }

  wantPictures(pictures: readonly number[]): void {
    this.#wantedPictures = pictures
    void this.#readSide()
  }

  /** One small drawing at a time, and none while a person waits for a page. */
  async #readSide(): Promise<void> {
    if (this.#sideRuns) return
    this.#sideRuns = true
    try {
      for (;;) {
        if (this.#closed.signal.aborted || this.#state.waiting) return
        const page = this.#wantedPages.find((item) => !this.#thumbnails.has(`page ${item}`))
        const picture = this.#wantedPictures.find(
          (item) => !this.#thumbnails.has(`picture ${item}`),
        )
        if (page === undefined && picture === undefined) return
        const side = new AbortController()
        this.#side = side
        const key = page === undefined ? `picture ${picture}` : `page ${page}`
        try {
          const image =
            page === undefined
              ? await this.#smallPicture(picture ?? 0, side.signal)
              : await this.#smallPage(page, side.signal)
          this.#keep(key, image)
        } catch (error) {
          // Cancelled for a page: it is read later. Anything else would fail again.
          if (!side.signal.aborted && codeOf(error) !== 'WORKER_RESTARTED') this.#keep(key, null)
        }
      }
    } finally {
      this.#sideRuns = false
    }
  }

  #keep(key: string, image: HTMLCanvasElement | null): void {
    this.#thumbnails.set(key, image)
    if (this.#thumbnails.size > THUMBNAIL_LIMIT) {
      const wanted = new Set([
        ...this.#wantedPages.map((page) => `page ${page}`),
        ...this.#wantedPictures.map((picture) => `picture ${picture}`),
      ])
      const old = [...this.#thumbnails.keys()].find((item) => !wanted.has(item))
      if (old !== undefined) this.#thumbnails.delete(old)
    }
    this.#set({})
  }

  async #smallPage(page: number, signal: AbortSignal): Promise<HTMLCanvasElement> {
    const drawn = await this.evidence.drawPage(
      {
        paperId: this.paper.paperId,
        page,
        width: Math.round(THUMBNAIL_WIDTH * this.#state.screen.ratio),
        priority: 'background',
      },
      { signal },
    )
    return this.makeImage(drawn.rgba, drawn.region.width, drawn.region.height)
  }

  async #smallPicture(picture: number, signal: AbortSignal): Promise<HTMLCanvasElement> {
    const { ratio } = this.#state.screen
    const read = await this.evidence.readPicture(
      {
        paperId: this.paper.paperId,
        picture,
        fit: {
          width: Math.round(PICTURE_THUMBNAIL.width * ratio),
          height: Math.round(PICTURE_THUMBNAIL.height * ratio),
        },
      },
      { signal },
    )
    return this.makeImage(read.rgba, read.width, read.height)
  }

  // Pixels to save

  /** A page region at 300 dpi, or stored pixels without a change. */
  async pixelsOf(
    choice: Choice,
    signal: AbortSignal,
  ): Promise<{
    readonly rgba: Uint8ClampedArray<ArrayBuffer>
    readonly width: number
    readonly height: number
  }> {
    const { paperId } = this.paper
    if (choice.kind === 'stored-picture') {
      const { rgba, width, height } = await this.evidence.readPicture(
        { paperId, picture: choice.copy, ...(choice.region ? { region: choice.region } : {}) },
        { signal },
      )
      return { rgba, width, height }
    }
    const page = this.paper.pages[choice.page - 1]
    if (!page) throw new EvidenceError('INVALID_PAYLOAD', 'This paper has no such page.')
    const { width, region } = savedRegion(page, choice.area)
    const { rgba } = await this.evidence.drawPage(
      { paperId, page: page.page, width, region, priority: 'visible' },
      { signal },
    )
    return { rgba, width: region.width, height: region.height }
  }
}

const SAVED_DPI = 300
const SAVED_SIDE = 4_000

/** The drawing for a saved region: 300 dpi, and less when a side would be longer than 4000 pixels. */
export function savedRegion(
  page: Pick<PaperPage, 'width' | 'height'>,
  area: PageArea,
): { readonly width: number; readonly region: Region } {
  const longest = Math.max(area.width, area.height)
  const scale = Math.min(SAVED_DPI / 72, (SAVED_SIDE - 1) / longest)
  const width = Math.max(1, Math.round(page.width * scale))
  const height = sheetHeight({ kind: 'page', ...page }, width)
  const unit = width / page.width
  const x = Math.min(width - 1, Math.max(0, Math.round(area.x * unit)))
  const y = Math.min(height - 1, Math.max(0, Math.round(area.y * unit)))
  return {
    width,
    region: {
      x,
      y,
      width: Math.max(1, Math.min(width, Math.round((area.x + area.width) * unit)) - x),
      height: Math.max(1, Math.min(height, Math.round((area.y + area.height) * unit)) - y),
    },
  }
}
