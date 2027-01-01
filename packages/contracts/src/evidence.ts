import type { AxisIndex, Region, StructuredCloneBlob } from './index.js'

/** Messages of the evidence Worker: PDF papers, citations and their checks. */
export const EVIDENCE_SCHEMA_VERSION = 1 as const

export const EVIDENCE_LIMITS = Object.freeze({
  /** A PDF is read as a whole. The library takes no larger file. */
  maxPaperBytes: 256 * 1_024 * 1_024,
  /** The paper on the screen, and the next one until its first page is drawn. */
  maxOpenPapers: 2,
  /** Pixels of one drawing of a page or of a part of it. */
  maxDrawPixels: 16_000_000,
  /** Pixels of one copy of a stored picture. */
  maxPicturePixels: 40_000_000,
  /** Entries in the list of stored pictures. */
  maxPictures: 2_000,
  /** Letters of the JSON of a citation, with the `lab` block. */
  maxCitationLength: 1_024 * 1_024,
  /** Requests that wait or run at the same time. */
  maxRequests: 64,
  maxStringLength: 4_096,
  maxAxes: 32,
})

export type PaperId = string & { readonly __paperId: unique symbol }

/** `visible` is for what a person looks at now, `background` for thumbnails. */
export type DrawPriority = 'visible' | 'background'

export interface EvidenceFile {
  readonly name: string
  readonly blob: StructuredCloneBlob
}

/**
 * A part of a page in points (1/72 inch) from the top left corner of the upright page. It does not
 * depend on the zoom. One point is 25.4 / 72 mm.
 */
export interface PageArea {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface PaperPage {
  /** Counts from 1. */
  readonly page: number
  /** Points, as the page stands upright. */
  readonly width: number
  readonly height: number
  /** Degrees clockwise that the file turns the page. Drawings are upright already. */
  readonly rotation: number
}

export interface OpenedPaper {
  readonly paperId: PaperId
  readonly name: string
  readonly bytes: number
  readonly pages: readonly PaperPage[]
}

export interface PaperDrawRequest {
  readonly paperId: PaperId
  readonly page: number
  /** Width of the whole page in pixels, also when only a part is drawn. */
  readonly width: number
  /** The part to draw, in pixels of the page at this width. */
  readonly region?: Region | undefined
  readonly priority: DrawPriority
}

/** Something on the page that is missing or replaced, such as a font that the file does not hold. */
export interface PaperNote {
  readonly kind: string
  readonly count: number
  /** In pixels of the page at the width of the drawing. */
  readonly box: Region
}

export interface PaperDrawing {
  readonly paperId: PaperId
  readonly page: number
  /** The whole page at the width of the request. */
  readonly pageWidth: number
  readonly pageHeight: number
  /** What `rgba` shows. */
  readonly region: Region
  /** Four bytes for each pixel, without transparency. The Worker keeps no copy. */
  readonly rgba: Uint8ClampedArray<ArrayBuffer>
  readonly notes: readonly PaperNote[]
  readonly elapsedMilliseconds: number
}

export interface PaperPageContent {
  readonly page: number
  /** Letters that show on the page. */
  readonly text: boolean
  /** Invisible letters, such as the words that another program added to a scan. */
  readonly hiddenText: boolean
  /** The page is made up of pictures alone. */
  readonly scan: boolean
  /** Why some pictures of this page can be missing in the list. */
  readonly incomplete?: 'damaged' | 'complex'
}

export interface PicturePlace {
  /** Number of this copy. `paper.picture` and `cite` take it. */
  readonly picture: number
  readonly page: number
  readonly area: PageArea
}

/** One stored picture. Copies of the same picture on several pages are one entry. */
export interface PaperPicture {
  /** Number of the first copy in the file. */
  readonly picture: number
  readonly width: number
  readonly height: number
  /** The compression in the file, such as `DCTDecode` for JPEG. */
  readonly encoding: string
  /** Where a page shows it. Empty for a picture that is in the file and on no page. */
  readonly places: readonly PicturePlace[]
  /** It is a whole scanned page, or a layer of one. */
  readonly fillsPage: boolean
}

export interface PaperPictures {
  readonly paperId: PaperId
  readonly pages: readonly PaperPageContent[]
  readonly pictures: readonly PaperPicture[]
  /** Entries above the limit of the list. */
  readonly omitted: number
  /** The file was damaged and the library repaired it. Pages and pictures can be missing. */
  readonly repaired: boolean
}

export interface PaperPictureRequest {
  readonly paperId: PaperId
  readonly picture: number
  /** A part in pixels of the stored picture. Left out for the whole picture. */
  readonly region?: Region | undefined
  /** The view that shows it. Left out for every stored pixel. */
  readonly fit?: Readonly<{ width: number; height: number }> | undefined
}

export interface PaperPicturePixels {
  readonly paperId: PaperId
  readonly picture: number
  /** The stored size. */
  readonly pictureWidth: number
  readonly pictureHeight: number
  /** What `rgba` shows, in pixels of the stored picture. */
  readonly region: Region
  /** Size of `rgba`. */
  readonly width: number
  readonly height: number
  /** Stored pixels for one pixel of `rgba` in each direction. 1 means no change. */
  readonly reduction: number
  readonly hasAlpha: boolean
  readonly rgba: Uint8ClampedArray<ArrayBuffer>
}

export interface PaperWord extends PageArea {
  readonly text: string
}

export interface PaperText {
  readonly paperId: PaperId
  readonly page: number
  /** Raised and lowered characters are words of their own. */
  readonly lines: readonly (readonly PaperWord[])[]
  /** What a reader must know, such as words from text recognition. */
  readonly notes: readonly string[]
}

/** A number of a citation or of a file, with all its digits. */
export interface EvidenceNumber {
  readonly kind: string
  /** A whole number that needs more than 53 bits is a text. */
  readonly value: number | string
  readonly unit?: string
  readonly samples?: Readonly<{ valid: number; missing: number }>
}

/** What a citation says. Nothing of it is checked before `check`. */
export interface CitationContent {
  readonly file: Readonly<{ name?: string; bytes: number; sha256: string }>
  /** The picture of the file. A page region has `page`, all others can have `dataset`. */
  readonly page?: number
  readonly dataset?: number
  /** Index on each further axis, by the name that the citation uses. */
  readonly at: Readonly<Record<string, number>>
  /** The value is the count in the file, without the scale and offset that the file gives for it. */
  readonly stored?: true
  /** The grid in which `place` counts. */
  readonly size: Readonly<{ width: number; height: number }>
  readonly place: Region
  readonly text?: string
  readonly value?: EvidenceNumber
  readonly notes: readonly string[]
  readonly madeBy: string
  /** The block that the Lab adds. The library does not check it. */
  readonly lab?: unknown
}

/** The JSON of `purejsimage/cite`. Save it unchanged, so that the library alone can open it. */
export type CitationJson = Readonly<Record<string, unknown>>

export type DataMeasure = 'sample' | 'mean' | 'minimum' | 'maximum'

/** A point or a rectangle of a measured plane, as the imaging Worker describes it. */
export interface DataPlace {
  /** Position in the list `datasets` of the opened source. */
  readonly dataset: number
  /** All axes of the dataset in their order. The library can use other names for them. */
  readonly axes: readonly Readonly<{ id: string; length: number }>[]
  readonly components: number
  readonly displayAxes: readonly [string, string]
  readonly fixedIndices: readonly AxisIndex[]
  readonly component: number
  /** Whole pixels of the plane. One pixel for a sample. */
  readonly region: Region
  readonly measure: DataMeasure
  /** The full number that the Lab shows. The second reading must find it again. */
  readonly shown: number
}

export type CiteRequest =
  | Readonly<{ kind: 'page-region'; paperId: PaperId; page: number; area: PageArea }>
  | Readonly<{
      kind: 'stored-picture'
      paperId: PaperId
      picture: number
      region?: Region | undefined
    }>
  | Readonly<{ kind: 'data'; file: EvidenceFile; place: DataPlace }>

export type CheckSource =
  | Readonly<{ kind: 'file'; file: EvidenceFile }>
  | Readonly<{ kind: 'paper'; paperId: PaperId }>

export interface CheckRequest {
  /** The text of the JSON file, or its parsed value. */
  readonly citation: unknown
  readonly source: CheckSource
}

/** A plane by the order of the axes in the file, because the library can use other names for them. */
export interface CitedPlane {
  /** Position in the list `datasets` of the opened source. */
  readonly dataset: number
  readonly displayAxes: readonly [across: number, down: number]
  readonly fixedIndices: readonly Readonly<{ axis: number; index: number }>[]
  readonly component: number
}

/** The answer of the library about a citation and a file. */
export interface CitationCheck {
  /** The verdict of the library, never a softer one. */
  readonly verdict: 'yes' | 'unclear' | 'no'
  /** What the library compared, and what differs. */
  readonly reason: string
  /** Each comparison on its own. Left out when the library could not make it. */
  readonly checks: Readonly<{
    file: boolean
    words?: boolean
    pixels?: boolean
    parts?: boolean
    value?: boolean
  }>
  /** False when the file has no such place, or is not of this kind. Then no number was compared. */
  readonly placeFound: boolean
  /** The number in the citation. */
  readonly cited?: EvidenceNumber
  /** The number that this file gives now. */
  readonly present?: EvidenceNumber
  readonly content: CitationContent
  /** The cited page region in points. Only for a paper that is open. */
  readonly area?: PageArea
  /** The cited plane of measured data. Left out for a paper and for an ordinary picture. */
  readonly plane?: CitedPlane
  /** Why the file has no image at all, so that nothing was compared. */
  readonly problem?: string
  readonly notes: readonly string[]
}

export interface CiteAnswer {
  /** Left out when the second reading gives another number or place. Then nothing can be saved. */
  readonly citation?: CitationJson
  /** The second reading. `cited` is the number that the Lab shows. */
  readonly check: CitationCheck
}

interface Request<Kind extends string, Payload> {
  readonly schemaVersion: typeof EVIDENCE_SCHEMA_VERSION
  readonly requestId: string
  readonly kind: Kind
  readonly payload: Payload
}

export type EvidenceRequest =
  | Request<'paper.open', Readonly<{ paperId: PaperId; file: EvidenceFile }>>
  | Request<'paper.draw', PaperDrawRequest>
  | Request<'paper.pictures', Readonly<{ paperId: PaperId }>>
  | Request<'paper.picture', PaperPictureRequest>
  | Request<'paper.text', Readonly<{ paperId: PaperId; page: number }>>
  | Request<'paper.close', Readonly<{ paperId: PaperId }>>
  | Request<'citation.read', Readonly<{ citation: unknown }>>
  | Request<'cite', CiteRequest>
  | Request<'check', CheckRequest>
  | Request<'request.cancel', Readonly<{ targetRequestId: string }>>

export interface EvidenceResults {
  'paper.open': OpenedPaper
  'paper.draw': PaperDrawing
  'paper.pictures': PaperPictures
  'paper.picture': PaperPicturePixels
  'paper.text': PaperText
  'paper.close': null
  'citation.read': CitationContent
  cite: CiteAnswer
  check: CitationCheck
  'request.cancel': null
}

export type EvidenceKind = EvidenceRequest['kind']

export type EvidenceErrorCode =
  /** A message that does not follow this contract. */
  | 'INVALID_MESSAGE'
  | 'INVALID_PAYLOAD'
  | 'ABORTED'
  /** The paper is closed. */
  | 'STALE_ID'
  /** Too many requests, papers or pixels at once. */
  | 'LIMIT_EXCEEDED'
  | 'PAPER_TOO_LARGE'
  | 'PAPER_LOCKED'
  | 'PAPER_DAMAGED'
  | 'PAGE_TOO_COMPLEX'
  | 'NOT_A_CITATION'
  | 'CITATION_DAMAGED'
  | 'CITATION_TOO_NEW'
  /** The library cannot name this place in a citation. */
  | 'CANNOT_CITE'
  /** The file could not be read, so nothing was checked. */
  | 'FILE_UNREADABLE'
  | 'UNSUPPORTED'
  /** A script did not load, for example without a network or after a new version was published. */
  | 'CODE_UNAVAILABLE'
  /** The client stopped the Worker, or the Worker failed. */
  | 'WORKER_RESTARTED'
  | 'WORKER_CRASHED'
  | 'INTERNAL_ERROR'

export class EvidenceError extends Error {
  constructor(
    readonly code: EvidenceErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'EvidenceError'
  }
}

export type EvidenceResponse =
  | {
      readonly [Kind in EvidenceKind]: Readonly<{
        schemaVersion: typeof EVIDENCE_SCHEMA_VERSION
        requestId: string
        ok: true
        kind: Kind
        payload: EvidenceResults[Kind]
      }>
    }[EvidenceKind]
  | Readonly<{
      schemaVersion: typeof EVIDENCE_SCHEMA_VERSION
      requestId: string
      ok: false
      kind: 'error'
      error: Readonly<{ code: EvidenceErrorCode; message: string }>
    }>

/** Messages that the Worker sends without an answer. */
export type EvidenceEvent =
  | Readonly<{ schemaVersion: typeof EVIDENCE_SCHEMA_VERSION; kind: 'worker.ready' }>
  | Readonly<{
      schemaVersion: typeof EVIDENCE_SCHEMA_VERSION
      kind: 'paper.progress'
      requestId: string
      loaded: number
      total: number
    }>

type Fields = Readonly<Record<string, unknown>>

const invalid = (message: string) => new EvidenceError('INVALID_PAYLOAD', message)
const tooMuch = (message: string) => new EvidenceError('LIMIT_EXCEEDED', message)

function fields(value: unknown, label: string): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw invalid(`${label} must be an object`)
  return value as Fields
}

function text(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0)
    throw invalid(`${label} must be a non-empty string`)
  if (value.length > EVIDENCE_LIMITS.maxStringLength) throw tooMuch(`${label} is too long`)
  return value
}

function whole(value: unknown, label: string, minimum: number): number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum)
    throw invalid(`${label} must be a whole number from ${minimum}`)
  return value as number
}

function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    throw invalid(`${label} must be a finite number`)
  return value
}

function regionOf(value: unknown, label: string): Region {
  const { x, y, width, height } = fields(value, label)
  return {
    x: whole(x, `${label} x`, 0),
    y: whole(y, `${label} y`, 0),
    width: whole(width, `${label} width`, 1),
    height: whole(height, `${label} height`, 1),
  }
}

function areaOf(value: unknown): PageArea {
  const given = fields(value, 'area')
  const area = {
    x: finite(given['x'], 'area x'),
    y: finite(given['y'], 'area y'),
    width: finite(given['width'], 'area width'),
    height: finite(given['height'], 'area height'),
  }
  if (area.width <= 0 || area.height <= 0) throw invalid('area must have a width and a height')
  return area
}

function fileOf(value: unknown): EvidenceFile {
  const { name, blob } = fields(value, 'file')
  const given = fields(blob, 'file blob')
  if (
    typeof given['arrayBuffer'] !== 'function' ||
    typeof given['slice'] !== 'function' ||
    !Number.isSafeInteger(given['size'])
  )
    throw invalid('file blob must be a Blob')
  return { name: text(name, 'file name'), blob: blob as StructuredCloneBlob }
}

const paperIdOf = (value: unknown) => text(value, 'paperId') as PaperId

function citationOf(value: unknown): unknown {
  // The library checks every field. The Lab only stops a text that is far too long.
  if (typeof value === 'string') {
    if (value.length > EVIDENCE_LIMITS.maxCitationLength)
      throw new EvidenceError('NOT_A_CITATION', 'The text is too long for a citation')
    return value
  }
  return fields(value, 'citation')
}

function placeOf(value: unknown): DataPlace {
  const given = fields(value, 'place')
  const { axes, displayAxes, fixedIndices, measure } = given
  if (!Array.isArray(axes) || axes.length < 2) throw invalid('place needs two axes or more')
  if (axes.length > EVIDENCE_LIMITS.maxAxes) throw tooMuch('place has too many axes')
  const checkedAxes = axes.map((item: unknown) => {
    const axis = fields(item, 'axis')
    return { id: text(axis['id'], 'axis id'), length: whole(axis['length'], 'axis length', 1) }
  })
  const lengthOf = (id: string) => {
    const axis = checkedAxes.find((item) => item.id === id)
    if (!axis) throw invalid(`place has no axis "${id}"`)
    return axis.length
  }
  if (new Set(checkedAxes.map(({ id }) => id)).size !== checkedAxes.length)
    throw invalid('axis names must differ')
  if (!Array.isArray(displayAxes) || displayAxes.length !== 2)
    throw invalid('displayAxes must name two axes')
  const across = text(displayAxes[0], 'horizontal axis')
  const down = text(displayAxes[1], 'vertical axis')
  if (across === down) throw invalid('displayAxes must name two axes')
  if (!Array.isArray(fixedIndices)) throw invalid('fixedIndices must be a list')
  const fixed = new Map<string, number>()
  for (const item of fixedIndices as unknown[]) {
    const { axisId, index } = fields(item, 'fixed index')
    const id = text(axisId, 'axisId')
    const at = whole(index, 'index', 0)
    if (id === across || id === down || fixed.has(id)) throw invalid(`axis "${id}" is set twice`)
    if (at >= lengthOf(id)) throw invalid(`index ${at} is outside axis "${id}"`)
    fixed.set(id, at)
  }
  if (fixed.size !== checkedAxes.length - 2) throw invalid('fixedIndices must set all other axes')
  const region = regionOf(given['region'], 'region')
  if (region.x + region.width > lengthOf(across) || region.y + region.height > lengthOf(down))
    throw invalid('region lies outside the plane')
  if (measure !== 'sample' && measure !== 'mean' && measure !== 'minimum' && measure !== 'maximum')
    throw invalid('measure must be sample, mean, minimum or maximum')
  if (measure === 'sample' && (region.width !== 1 || region.height !== 1))
    throw invalid('a sample is one pixel')
  const components = whole(given['components'], 'components', 1)
  const component = whole(given['component'], 'component', 0)
  if (component >= components) throw invalid('component is not in this dataset')
  return {
    dataset: whole(given['dataset'], 'dataset', 0),
    axes: checkedAxes,
    components,
    displayAxes: [across, down],
    fixedIndices: [...fixed].map(([axisId, index]) => ({ axisId, index })),
    component,
    region,
    measure,
    shown: finite(given['shown'], 'shown'),
  }
}

function citeRequestOf(payload: Fields): CiteRequest {
  const { kind } = payload
  if (kind === 'data')
    return { kind, file: fileOf(payload['file']), place: placeOf(payload['place']) }
  const paperId = paperIdOf(payload['paperId'])
  if (kind === 'page-region')
    return {
      kind,
      paperId,
      page: whole(payload['page'], 'page', 1),
      area: areaOf(payload['area']),
    }
  if (kind !== 'stored-picture') throw invalid('cite needs a page region, a stored picture or data')
  return {
    kind,
    paperId,
    picture: whole(payload['picture'], 'picture', 0),
    ...(payload['region'] === undefined ? {} : { region: regionOf(payload['region'], 'region') }),
  }
}

function checkSourceOf(value: unknown): CheckSource {
  const given = fields(value, 'source')
  if (given['kind'] === 'paper') return { kind: 'paper', paperId: paperIdOf(given['paperId']) }
  if (given['kind'] === 'file') return { kind: 'file', file: fileOf(given['file']) }
  throw invalid('source must be a file or a paper')
}

function drawRequestOf(payload: Fields): PaperDrawRequest {
  const { priority } = payload
  if (priority !== 'visible' && priority !== 'background')
    throw invalid('priority must be visible or background')
  const width = whole(payload['width'], 'width', 1)
  const region = payload['region'] === undefined ? undefined : regionOf(payload['region'], 'region')
  if (region && region.width * region.height > EVIDENCE_LIMITS.maxDrawPixels)
    throw tooMuch('The drawing has too many pixels. Draw a smaller part.')
  return {
    paperId: paperIdOf(payload['paperId']),
    page: whole(payload['page'], 'page', 1),
    width,
    ...(region ? { region } : {}),
    priority,
  }
}

function pictureRequestOf(payload: Fields): PaperPictureRequest {
  const fit = payload['fit'] === undefined ? undefined : fields(payload['fit'], 'fit')
  return {
    paperId: paperIdOf(payload['paperId']),
    picture: whole(payload['picture'], 'picture', 0),
    ...(payload['region'] === undefined ? {} : { region: regionOf(payload['region'], 'region') }),
    ...(fit
      ? {
          fit: {
            width: whole(fit['width'], 'fit width', 1),
            height: whole(fit['height'], 'fit height', 1),
          },
        }
      : {}),
  }
}

function payloadOf(kind: string, value: unknown): EvidenceRequest['payload'] {
  const payload = fields(value, 'payload')
  switch (kind) {
    case 'paper.open':
      return { paperId: paperIdOf(payload['paperId']), file: fileOf(payload['file']) }
    case 'paper.draw':
      return drawRequestOf(payload)
    case 'paper.pictures':
    case 'paper.close':
      return { paperId: paperIdOf(payload['paperId']) }
    case 'paper.picture':
      return pictureRequestOf(payload)
    case 'paper.text':
      return {
        paperId: paperIdOf(payload['paperId']),
        page: whole(payload['page'], 'page', 1),
      }
    case 'citation.read':
      return { citation: citationOf(payload['citation']) }
    case 'cite':
      return citeRequestOf(payload)
    case 'check':
      return {
        citation: citationOf(payload['citation']),
        source: checkSourceOf(payload['source']),
      }
    case 'request.cancel':
      return { targetRequestId: text(payload['targetRequestId'], 'targetRequestId') }
    default:
      throw new EvidenceError('INVALID_MESSAGE', `unknown kind: ${kind}`)
  }
}

/** Checks a message from outside and keeps only the fields of this contract. */
export function validateEvidenceRequest(value: unknown): EvidenceRequest {
  const { schemaVersion, requestId, kind, payload } = fields(value, 'message')
  if (schemaVersion !== EVIDENCE_SCHEMA_VERSION)
    throw new EvidenceError('INVALID_MESSAGE', 'unsupported schema version')
  const checkedKind = text(kind, 'kind')
  return {
    schemaVersion,
    requestId: text(requestId, 'requestId'),
    kind: checkedKind,
    payload: payloadOf(checkedKind, payload),
  } as EvidenceRequest
}
