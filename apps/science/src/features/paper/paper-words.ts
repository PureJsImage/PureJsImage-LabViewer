import {
  type CitationCheck,
  type CitationContent,
  type EvidenceErrorCode,
  formatCount,
  type OpenedPaper,
  type PageArea,
  type PaperPageContent,
  type PaperPicture,
  type PaperText,
  type PaperWord,
  type Region,
} from '@pji-workbench/contracts'

import type { Choice } from './paper-session.js'
import { millimetres } from './sheet.js'

/** The names for what a person cites. They stand in the panel, on the page and in saved texts. */
export const PAGE_REGION = 'Page region'
export const STORED_PICTURE = 'Stored picture'

export const WHAT_A_REGION_IS =
  'Cut from the page as the Lab draws it. It can hold letters, lines and parts of pictures.'
export const WHAT_A_PICTURE_IS =
  'These are the pixels inside the PDF. They can be scaled or compressed copies of the original.'
export const NOT_THE_INSTRUMENT_FILE =
  'A picture in a paper is not the instrument file. Gray values and scale can differ from the measurement.'
export const NOTHING_CHOSEN = 'Draw a region on the page, or choose a stored picture.'
export const NO_PICTURES = 'No stored pictures. Figures can also be drawn with lines. Use Region.'
export const NOT_IN_A_PROJECT =
  'Papers are not part of a project. Save the citation to come back to this place.'

const mm = (points: number): string => millimetres(points).toFixed(1)

export const lengthText = (points: number): string => `${mm(points)} mm`
export const sizeText = ({ width, height }: PageArea): string => `${mm(width)} × ${mm(height)} mm`
export const pixelsText = ({
  width,
  height,
}: {
  readonly width: number
  readonly height: number
}): string => `${formatCount(width)} × ${formatCount(height)} px`

const ENCODINGS: Readonly<Record<string, string>> = {
  DCTDecode: 'JPEG',
  JPXDecode: 'JPEG 2000',
  CCITTFaxDecode: 'fax compression',
  JBIG2Decode: 'JBIG2',
}

/** How the file stores the pixels, in the word that a person knows. */
export const encodingText = (encoding: string): string =>
  ENCODINGS[encoding] ?? 'stored without loss'

export const pictureText = (picture: PaperPicture): string =>
  `${pixelsText(picture)}, ${encodingText(picture.encoding)}`

function series(items: readonly (string | number)[]): string {
  if (items.length < 2) return String(items[0] ?? '')
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
}

const MANY_PAGES = 8

/** "On page 4", "On pages 1, 2, 3 and 4", or that no page shows the picture. */
export function pagesText(picture: PaperPicture): string {
  const pages = [...new Set(picture.places.map(({ page }) => page))].sort((a, b) => a - b)
  if (pages.length === 0) return 'In the file, but not visible on a page.'
  const twice = picture.places.length - pages.length
  const more = twice > 0 && pages.length === 1 ? `, ${picture.places.length} times` : ''
  if (pages.length === 1) return `On page ${pages[0]}${more}`
  if (pages.length <= MANY_PAGES) return `On pages ${series(pages)}`
  return `On ${formatCount(pages.length)} pages, from ${pages[0]} to ${pages.at(-1)}`
}

/** What a reader must know about a page before citing it. */
export function pageNotes(content: PaperPageContent | undefined): readonly string[] {
  if (!content) return []
  const notes: string[] = []
  if (content.hiddenText)
    notes.push(
      content.scan
        ? 'This page is a scan. Its text was added by another program and can have errors.'
        : 'Part of the text of this page is invisible. It was added by another program and can have errors.',
    )
  else if (!content.text) notes.push('This page has no text. You can still cite a region of it.')
  if (content.incomplete) notes.push('Some pictures of this page can be missing in the list.')
  return notes
}

/** Colors that are mixed in another way are neither missing nor replaced. */
const ONLY_COLORS = /^(?:CMYK|Blend mode)/u

export function drawingNotesTitle(kinds: readonly string[]): string {
  return kinds.every((kind) => ONLY_COLORS.test(kind))
    ? 'Colors of this page can differ from print'
    : 'Parts of this page are missing or replaced'
}

const PROBLEMS: Partial<Record<EvidenceErrorCode, string>> = {
  PAPER_LOCKED: 'This PDF needs a password. Save a copy without a password and open that.',
  PAPER_DAMAGED: 'This PDF is damaged and cannot be opened.',
  PAPER_TOO_LARGE: 'This PDF is larger than 256 MB. The Lab cannot open it.',
  PAGE_TOO_COMPLEX: 'This page needs too much work to draw. Choose another page.',
  FILE_UNREADABLE: 'This file could not be read. Choose it again.',
  CODE_UNAVAILABLE: 'A part of the Lab did not load. Check the connection and reload the page.',
  WORKER_CRASHED: 'The Lab ran out of memory or stopped while it read this paper. Try again.',
  LIMIT_EXCEEDED:
    'This needs more memory than the Lab uses for one picture. Choose a smaller part.',
}

export const problemText = (code: EvidenceErrorCode): string =>
  PROBLEMS[code] ?? 'This did not work. Try again, or open the paper again.'

/** What is wrong with the file stays wrong. Everything else can pass. */
export const canTryAgain = (code: EvidenceErrorCode): boolean =>
  !['PAPER_DAMAGED', 'PAGE_TOO_COMPLEX', 'LIMIT_EXCEEDED', 'UNSUPPORTED'].includes(code)

/** A page that cannot be drawn. The rest of the paper still works. */
export const pageProblemText = (code: EvidenceErrorCode): string =>
  code === 'PAPER_DAMAGED'
    ? 'This page is damaged and cannot be drawn. Choose another page.'
    : problemText(code)

/** The name of the chosen place, as it stands in the panel and in the saved citation. */
export function choiceName(choice: Choice): string {
  if (choice.kind === 'page-region') return `Region of page ${choice.page}`
  const page = choice.entry.places.find(({ picture }) => picture === choice.copy)?.page
  const where = page === undefined ? '' : ` on page ${page}`
  return choice.region ? `Region of a stored picture${where}` : `Stored picture${where}`
}

const placeText = ({ x, y, width, height }: Region): string =>
  `x ${x}, y ${y}, width ${width}, height ${height} px, pixels count from 0`

export interface CopiedText {
  readonly choice: Choice
  readonly paper: OpenedPaper
  readonly content: CitationContent
  readonly credit?: string | undefined
}

/** One paragraph that says what was cited, where it is and who made it. */
export function citedText({ choice, paper, content, credit }: CopiedText): string {
  const sentences: string[] = []
  if (choice.kind === 'page-region') {
    const { area } = choice
    sentences.push(
      `${PAGE_REGION} on page ${choice.page} of ${paper.pages.length}: ${sizeText(area)}, ${lengthText(area.x)} from the left and ${lengthText(area.y)} from the top of the page.`,
    )
  } else {
    const { entry, copy, region } = choice
    const place = entry.places.find(({ picture }) => picture === copy)
    sentences.push(
      `${STORED_PICTURE}: ${pictureText(entry)}${
        place
          ? `, on page ${place.page} of ${paper.pages.length}, ${sizeText(place.area)}, ${lengthText(place.area.x)} from the left and ${lengthText(place.area.y)} from the top of the page`
          : ', not visible on a page'
      }.`,
    )
    if (region) sentences.push(`Region: ${placeText(region)}.`)
  }
  sentences.push(
    `File ${paper.name}, ${paper.bytes} bytes, SHA-256 ${content.file.sha256}.`,
    ...(credit ? [credit.endsWith('.') ? credit : `${credit}.`] : []),
    `Read with PureJsImage Lab, ${content.madeBy}.`,
  )
  return sentences.join(' ')
}

/** The words whose middle lies in the region, in lines. */
export function wordsIn(text: PaperText, area: PageArea): string {
  const inside = ({ x, y, width, height }: PaperWord): boolean =>
    x + width / 2 >= area.x &&
    x + width / 2 <= area.x + area.width &&
    y + height / 2 >= area.y &&
    y + height / 2 <= area.y + area.height
  return text.lines
    .map((line) =>
      line
        .filter(inside)
        .map((word) => word.text)
        .join(' '),
    )
    .filter((line) => line.length > 0)
    .join('\n')
}

/** Points between a figure and the first line below it. */
const LARGEST_GAP = 36
const MOST_LINES = 14

function boxOfLine(line: readonly PaperWord[]) {
  const left = Math.min(...line.map(({ x }) => x))
  const top = Math.min(...line.map(({ y }) => y))
  return {
    left,
    top,
    right: Math.max(...line.map(({ x, width }) => x + width)),
    bottom: Math.max(...line.map(({ y, height }) => y + height)),
    text: line.map(({ text }) => text).join(' '),
  }
}

/**
 * The block of lines that stands right below a picture. It is often the caption, but only a person
 * can know that, so the Lab does not call it so.
 */
export function textBelow(text: PaperText, area: PageArea): string {
  const right = area.x + area.width
  const lines = text.lines
    .filter((line) => line.length > 0)
    .map(boxOfLine)
    .filter((line) => {
      const shared = Math.min(right, line.right) - Math.max(area.x, line.left)
      return shared > 0.3 * Math.min(area.width, line.right - line.left)
    })
    .sort((one, two) => one.top - two.top)
  const block: string[] = []
  let bottom = area.y + area.height
  let height = 0
  for (const line of lines) {
    if (line.top < bottom - 3) continue
    const own = line.bottom - line.top
    const gap = line.top - bottom
    if (block.length === 0 ? gap > LARGEST_GAP : gap > 0.9 * Math.min(own, height)) break
    block.push(line.text)
    bottom = line.bottom
    height = own
    if (block.length === MOST_LINES) break
  }
  return block.join(' ')
}

export type Mood = 'good' | 'doubt' | 'bad'

/** The answer of the library in the words of the design. `no` is never made softer. */
export function verdictText(
  check: CitationCheck,
  name: string,
): { readonly mood: Mood; readonly title: string; readonly text: string } {
  const what = name.toLowerCase()
  if (check.verdict === 'yes')
    return {
      mood: 'good',
      title: 'This file matches the citation',
      text: `Same file, same pixels, same ${what}.`,
    }
  if (check.verdict === 'unclear')
    return check.checks.file
      ? {
          mood: 'doubt',
          title: 'The cited place could not be checked completely',
          text: 'It is the cited file.',
        }
      : {
          mood: 'doubt',
          title: `Another file with the same ${what}`,
          text: 'Another file with the same place. Check that it is the document you mean.',
        }
  return {
    mood: 'bad',
    title: 'This file does not match the citation',
    text: check.placeFound
      ? `${check.checks.file ? 'It is the cited file, but' : 'It is another file, and'} the ${what} at the cited place is different. The cited ${what} is not confirmed.`
      : `This file has no such place. The cited ${what} is not confirmed.`,
  }
}

const SHORT = 300

/** What the Lab wrote into a saved citation. It comes from a file, so nothing in it is trusted. */
export function labBlock(value: unknown): {
  readonly kind?: string
  readonly name?: string
  readonly credit?: string
} {
  if (typeof value !== 'object' || value === null) return {}
  const fields = value as Readonly<Record<string, unknown>>
  const text = (key: string): string | undefined => {
    const field = fields[key]
    return typeof field === 'string' && field.length > 0 && field.length <= SHORT
      ? field
      : undefined
  }
  const [kind, name, credit] = [text('kind'), text('name'), text('credit')]
  return {
    ...(kind ? { kind } : {}),
    ...(name ? { name } : {}),
    ...(credit ? { credit } : {}),
  }
}

/** "plos-0232992-page-4-region" for the files that a person saves. */
export function fileNameFor(paper: string, choice: Choice): string {
  const base = paper.replace(/\.pdf$/iu, '').replace(/[^\p{L}\p{N}._-]+/gu, '-')
  const page =
    choice.kind === 'page-region'
      ? choice.page
      : choice.entry.places.find(({ picture }) => picture === choice.copy)?.page
  const where = page === undefined ? '' : `-page-${page}`
  const what =
    choice.kind === 'page-region' ? 'region' : choice.region ? 'picture-region' : 'picture'
  return `${base || 'paper'}${where}-${what}`
}
