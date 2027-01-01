import {
  EVIDENCE_LIMITS,
  EvidenceError,
  type PageArea,
  type PaperDrawing,
  type PaperDrawRequest,
  type PaperId,
  type PaperPage,
  type PaperPicturePixels,
  type PaperPictureRequest,
  type PaperPictures,
  type PaperText,
  type PicturePlace,
  type Region,
} from '@pji-workbench/contracts'
import type { PdfPages } from 'purejsimage/pdf-pages'
import type { PdfPicture, PdfSelection } from 'purejsimage/readers/pdf'

import { during, load } from './errors.js'
import { planPicture, readPagePixels, readPicturePixels } from './pixels.js'

/** Words are measured on a larger page, because the library gives whole pixels. */
const TEXT_SCALE = 8
const TEXT_SIDE = 8_000

const loadPages = () => import('purejsimage/pdf-pages')
const loadPictures = () => import('purejsimage/readers/pdf')

/** An empty PDF with one page of this size. */
function emptyPage(width: number, height: number): Uint8Array<ArrayBuffer> {
  const parts = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${width.toFixed(6)} ${height.toFixed(6)}]>>`,
  ]
  let text = '%PDF-1.4\n'
  let table = '0000000000 65535 f \n'
  parts.forEach((part, index) => {
    table += `${String(text.length).padStart(10, '0')} 00000 n \n`
    text += `${index + 1} 0 obj${part}endobj\n`
  })
  return new TextEncoder().encode(
    `${text}xref\n0 4\n${table}trailer<</Size 4/Root 1 0 R>>\nstartxref\n${text.length}\n%%EOF`,
  )
}

/** The rectangle that a picture fills, before the page cuts off a part. */
function boxOf([a, b, c, d, e, f]: PdfPicture['matrix'], unit: number) {
  const left = e + Math.min(0, a) + Math.min(0, c)
  const top = f + Math.min(0, b) + Math.min(0, d)
  return {
    left: left * unit,
    top: top * unit,
    right: (left + Math.abs(a) + Math.abs(c)) * unit,
    bottom: (top + Math.abs(b) + Math.abs(d)) * unit,
  }
}

/** One open PDF. It owns the bytes and every object of the library, and lets go of all on `close`. */
export class OpenPaper {
  readonly #control: AbortController
  readonly #pages: PdfPages
  #stored: Promise<PdfSelection> | undefined
  #listed: PaperPictures | undefined
  /** Pixels for one point in the numbers of the library, by page size. */
  readonly #grids = new Map<string, number>()

  private constructor(
    readonly id: PaperId,
    readonly name: string,
    readonly bytes: Uint8Array<ArrayBuffer>,
    pages: PdfPages,
    control: AbortController,
  ) {
    this.#pages = pages
    this.#control = control
  }

  static async open(
    id: PaperId,
    name: string,
    bytes: Uint8Array<ArrayBuffer>,
    signal: AbortSignal,
  ): Promise<OpenPaper> {
    const { openPdfPages } = await load(loadPages, signal)
    const control = new AbortController()
    const stop = () => control.abort(signal.reason)
    signal.addEventListener('abort', stop, { once: true })
    try {
      const pages = await during('open', signal, () =>
        openPdfPages(bytes, { signal: control.signal }),
      )
      if (pages.pages.length === 0) {
        pages.close()
        throw new EvidenceError('PAPER_DAMAGED', 'This PDF has no pages.')
      }
      return new OpenPaper(id, name, bytes, pages, control)
    } finally {
      signal.removeEventListener('abort', stop)
    }
  }

  get pages(): readonly PaperPage[] {
    return this.#pages.pages
  }

  /** Stops every call for this paper. */
  close(): void {
    this.#control.abort(new EvidenceError('STALE_ID', 'This paper was closed.'))
    this.#pages.close()
    this.#stored = undefined
    this.#listed = undefined
  }

  /** A signal for one call: it also stops when the paper closes. */
  signal(call: AbortSignal): AbortSignal {
    return AbortSignal.any([call, this.#control.signal])
  }

  page(number: number): PaperPage {
    const page = this.#pages.pages[number - 1]
    if (!page)
      throw new EvidenceError(
        'INVALID_PAYLOAD',
        `This paper has pages 1 to ${this.#pages.pages.length}.`,
      )
    return page
  }

  async draw(request: PaperDrawRequest, signal: AbortSignal): Promise<PaperDrawing> {
    const started = performance.now()
    const { width } = request
    const page = this.page(request.page)
    // The same rounding as in the library.
    const height = Math.ceil(page.height * (width / page.width) - 1e-9)
    const region = request.region ?? { x: 0, y: 0, width, height }
    if (region.x + region.width > width || region.y + region.height > height)
      throw new EvidenceError('INVALID_PAYLOAD', 'region lies outside the page')
    if (region.width * region.height > EVIDENCE_LIMITS.maxDrawPixels)
      throw new EvidenceError(
        'LIMIT_EXCEEDED',
        'The drawing has too many pixels. Draw a smaller part.',
      )
    return during('page', signal, async () => {
      const drawn = await this.#pages.draw(page.page, { width, region, signal })
      const rgba = await readPagePixels(drawn.dataset, region.width, region.height, signal)
      return {
        paperId: this.id,
        page: page.page,
        pageWidth: width,
        pageHeight: height,
        region,
        rgba,
        notes: drawn.notes.map(({ kind, count, box }) => ({
          kind,
          count,
          box: { ...box, x: box.x + region.x, y: box.y + region.y },
        })),
        elapsedMilliseconds: performance.now() - started,
      }
    })
  }

  async pictures(signal: AbortSignal): Promise<PaperPictures> {
    this.#listed ??= await this.#list(signal)
    return this.#listed
  }

  async picture(request: PaperPictureRequest, signal: AbortSignal): Promise<PaperPicturePixels> {
    const stored = await this.#selection(signal)
    const size = stored.pictures[request.picture]
    if (!size) throw new EvidenceError('INVALID_PAYLOAD', 'This paper has no such picture.')
    return during('page', signal, async () => {
      const dataset = await stored.select({ dataset: request.picture })
      const { levels, components } = dataset.descriptor
      const plan = planPicture(size, levels?.length ?? 1, request.region, request.fit)
      const rgba = await readPicturePixels(dataset, plan, signal)
      return {
        paperId: this.id,
        picture: request.picture,
        pictureWidth: size.width,
        pictureHeight: size.height,
        region: plan.region,
        width: plan.width,
        height: plan.height,
        reduction: plan.reduction,
        hasAlpha: components.length === 4,
        rgba,
      }
    })
  }

  async text(number: number, signal: AbortSignal): Promise<PaperText> {
    const page = this.page(number)
    const scale = Math.min(TEXT_SCALE, TEXT_SIDE / Math.max(page.width, page.height))
    const { lines, notes } = await during('page', signal, () =>
      this.#pages.text(number, { scale, signal }),
    )
    return {
      paperId: this.id,
      page: number,
      lines: lines.map((line) =>
        line.map(([text, x, y, width, height]) => ({
          text,
          x: x / scale,
          y: y / scale,
          width: width / scale,
          height: height / scale,
        })),
      ),
      notes,
    }
  }

  /** A part of a page in the pixels that `cite` counts in, with every pixel that it touches. */
  async gridRegion(number: number, area: PageArea, signal: AbortSignal): Promise<Region> {
    const page = this.page(number)
    const left = Math.max(0, area.x)
    const top = Math.max(0, area.y)
    const right = Math.min(page.width, area.x + area.width)
    const bottom = Math.min(page.height, area.y + area.height)
    if (right <= left || bottom <= top)
      throw new EvidenceError('INVALID_PAYLOAD', 'area lies outside the page')
    const scale = await this.#gridScale(number, signal)
    const x = Math.floor(left * scale + 1e-6)
    const y = Math.floor(top * scale + 1e-6)
    return {
      x,
      y,
      width: Math.max(1, Math.ceil(right * scale - 1e-6) - x),
      height: Math.max(1, Math.ceil(bottom * scale - 1e-6) - y),
    }
  }

  /** The library has no function for this. An empty page of the same size answers at once. */
  async #gridScale(number: number, signal: AbortSignal): Promise<number> {
    const page = this.page(number)
    const scan = (await this.#selection(signal)).report.pages[number - 1]
    // A scan counts in its own pixels.
    if (scan?.scan) return Math.max(1, Math.round(scan.width * scan.scale)) / page.width
    const key = `${page.width} ${page.height}`
    const known = this.#grids.get(key)
    if (known !== undefined) return known
    const { readText } = await load(loadPages, signal)
    const empty = { name: 'page.pdf', input: emptyPage(page.width, page.height) }
    for await (const answer of readText([empty], { pages: '1' })) {
      if (!('width' in answer)) break
      const scale = answer.width / page.width
      this.#grids.set(key, scale)
      return scale
    }
    throw new EvidenceError('INTERNAL_ERROR', 'The library gave no size for this page.')
  }

  /** Calls share this work, so only closing the paper stops it. */
  async #selection(signal: AbortSignal): Promise<PdfSelection> {
    const lifetime = this.#control.signal
    this.#stored ??= load(loadPictures, lifetime)
      .then(({ openPdf }) => during('page', lifetime, () => openPdf(this.bytes)))
      .catch((error: unknown) => {
        this.#stored = undefined
        throw error
      })
    const stored = await this.#stored
    signal.throwIfAborted()
    return stored
  }

  async #list(signal: AbortSignal): Promise<PaperPictures> {
    const stored = await this.#selection(signal)
    const copies = new Map<number, { readonly places: PicturePlace[]; fillsPage: boolean }>()
    for (const [index, picture] of stored.pictures.entries()) {
      signal.throwIfAborted()
      const first = stored.firstOf(index) ?? index
      const entry = copies.get(first) ?? { places: [], fillsPage: false }
      copies.set(first, entry)
      entry.fillsPage ||= stored.fillsPage(index)
      if (!picture.region) continue
      const scale = await this.#gridScale(picture.page, signal)
      const unit =
        this.page(picture.page).width / (stored.report.pages[picture.page - 1]?.width ?? 1)
      const box = boxOf(picture.matrix, unit)
      // The region is in whole pixels. The box is exact where nothing cuts the picture off.
      const x = Math.max(box.left, picture.region.x / scale)
      const y = Math.max(box.top, picture.region.y / scale)
      const right = Math.min(box.right, (picture.region.x + picture.region.width) / scale)
      const bottom = Math.min(box.bottom, (picture.region.y + picture.region.height) / scale)
      entry.places.push({
        picture: index,
        page: picture.page,
        area: { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) },
      })
    }
    const pictures = [...copies].flatMap(([index, entry]) => {
      const picture = stored.pictures[index]
      return picture
        ? [
            {
              picture: index,
              width: picture.width,
              height: picture.height,
              encoding: picture.encoding,
              ...entry,
            },
          ]
        : []
    })
    return {
      paperId: this.id,
      pages: stored.report.pages.map(({ page, text, hiddenText, scan, unsupported }) => ({
        page,
        text,
        hiddenText,
        scan,
        ...(unsupported ? { incomplete: unsupported } : {}),
      })),
      pictures: pictures.slice(0, EVIDENCE_LIMITS.maxPictures),
      omitted: Math.max(0, pictures.length - EVIDENCE_LIMITS.maxPictures),
      repaired: stored.report.rebuilt,
    }
  }
}
