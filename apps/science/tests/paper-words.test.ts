import type {
  CitationCheck,
  CitationContent,
  OpenedPaper,
  PaperId,
  PaperPicture,
  PaperText,
} from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'

import {
  citedText,
  drawingNotesTitle,
  encodingText,
  fileNameFor,
  labBlock,
  pageNotes,
  pagesText,
  sizeText,
  textBelow,
  verdictText,
  wordsIn,
} from '../src/features/paper/paper-words.js'

const paperId = 'p' as PaperId
const places = (...pages: number[]): PaperPicture => ({
  picture: 1,
  width: 650,
  height: 249,
  encoding: 'FlateDecode',
  fillsPage: false,
  places: pages.map((page, index) => ({
    picture: index + 1,
    page,
    area: { x: 18, y: 12, width: 156, height: 60 },
  })),
})
const content: CitationContent = {
  file: { name: 'plos-0232992.pdf', bytes: 2_427_455, sha256: '7ab4'.repeat(16) },
  page: 4,
  at: {},
  size: { width: 2550, height: 3300 },
  place: { x: 1, y: 2, width: 3, height: 4 },
  notes: [],
  madeBy: 'purejsimage 0.34.0',
}
const paper: OpenedPaper = {
  paperId,
  name: 'plos-0232992.pdf',
  bytes: 2_427_455,
  pages: Array.from({ length: 8 }, (_, index) => ({
    page: index + 1,
    width: 612,
    height: 792,
    rotation: 0,
  })),
}

describe('words for pictures and pages', () => {
  it('names the pages of a picture', () => {
    expect(pagesText(places(4))).toBe('On page 4')
    expect(pagesText(places(1, 2, 3, 4))).toBe('On pages 1, 2, 3 and 4')
    expect(pagesText(places(1, 1))).toBe('On page 1, 2 times')
    expect(pagesText(places())).toBe('In the file, but not visible on a page.')
    expect(pagesText(places(...Array.from({ length: 480 }, (_, index) => index + 1)))).toBe(
      'On 480 pages, from 1 to 480',
    )
  })

  it('names the compression in known words', () => {
    expect(encodingText('DCTDecode')).toBe('JPEG')
    expect(encodingText('FlateDecode')).toBe('stored without loss')
  })

  it('tells about scans and pages without text', () => {
    const page = { page: 1, text: false, hiddenText: false, scan: true }
    expect(pageNotes(page)).toEqual(['This page has no text. You can still cite a region of it.'])
    expect(pageNotes({ ...page, hiddenText: true })).toEqual([
      'This page is a scan. Its text was added by another program and can have errors.',
    ])
    expect(pageNotes({ ...page, scan: false, text: true })).toEqual([])
    expect(pageNotes(undefined)).toEqual([])
  })

  it('does not call mixed colors a missing part', () => {
    expect(drawingNotesTitle(['Font Helvetica replaced', 'CMYK page blended in RGB'])).toBe(
      'Parts of this page are missing or replaced',
    )
    expect(drawingNotesTitle(['CMYK group blended in RGB'])).toBe(
      'Colors of this page can differ from print',
    )
  })
})

describe('text of a citation', () => {
  const credit = 'Takehara and others (2020). CC BY 4.0.'
  it('names a page region with its place, file and credit', () => {
    const area = { x: 47.6, y: 286, width: 260.2, height: 172.3 }
    expect(sizeText(area)).toBe('91.8 × 60.8 mm')
    expect(
      citedText({ choice: { kind: 'page-region', page: 4, area }, paper, content, credit }),
    ).toBe(
      `Page region on page 4 of 8: 91.8 × 60.8 mm, 16.8 mm from the left and 100.9 mm from the top of the page. File plos-0232992.pdf, 2427455 bytes, SHA-256 ${content.file.sha256}. ${credit} Read with PureJsImage Lab, purejsimage 0.34.0.`,
    )
  })

  it('names a stored picture with its copy, and never calls it a region of the page', () => {
    const entry = places(2, 3)
    const text = citedText({
      choice: {
        kind: 'stored-picture',
        entry,
        copy: 2,
        region: { x: 5, y: 6, width: 7, height: 8 },
      },
      paper,
      content,
    })
    expect(text).toContain('Stored picture: 650 × 249 px, stored without loss, on page 3 of 8')
    expect(text).toContain('Region: x 5, y 6, width 7, height 8 px, pixels count from 0.')
    expect(text).not.toContain('Page region')
  })

  it('makes names for saved files', () => {
    const area = { x: 0, y: 0, width: 1, height: 1 }
    expect(fileNameFor('plos-0232992.pdf', { kind: 'page-region', page: 4, area })).toBe(
      'plos-0232992-page-4-region',
    )
    expect(
      fileNameFor('a/b: c.PDF', { kind: 'stored-picture', entry: places(2, 3), copy: 2 }),
    ).toBe('a-b-c-page-3-picture')
  })
})

describe('the answer about a citation', () => {
  const check = (given: Partial<CitationCheck>): CitationCheck => ({
    verdict: 'yes',
    reason: 'why',
    checks: { file: true },
    placeFound: true,
    content,
    notes: [],
    ...given,
  })
  it('never makes a bad answer softer', () => {
    expect(verdictText(check({}), 'Page region')).toMatchObject({
      mood: 'good',
      text: 'Same file, same pixels, same page region.',
    })
    const other = { verdict: 'unclear', checks: { file: false, pixels: true } } as const
    expect(verdictText(check(other), 'Page region')).toMatchObject({
      mood: 'doubt',
      text: 'Another file with the same place. Check that it is the document you mean.',
    })
    expect(verdictText(check({ verdict: 'unclear' }), 'Page region').text).toBe(
      'It is the cited file.',
    )
    expect(
      verdictText(check({ verdict: 'no', checks: { file: false } }), 'Page region'),
    ).toMatchObject({ mood: 'bad', title: 'This file does not match the citation' })
    expect(verdictText(check({ verdict: 'no', placeFound: false }), 'Page region').text).toContain(
      'no such place',
    )
  })

  it('reads only short texts from the block that the Lab wrote', () => {
    expect(labBlock({ kind: 'Page region', name: 'x'.repeat(301), credit: 7 })).toEqual({
      kind: 'Page region',
    })
    expect(labBlock('text')).toEqual({})
    expect(labBlock(null)).toEqual({})
  })
})

describe('words around a place', () => {
  const line = (y: number, x: number, ...words: string[]) =>
    words.map((text, index) => ({ text, x: x + index * 40, y, width: 36, height: 9 }))
  const text: PaperText = {
    paperId,
    page: 4,
    notes: [],
    lines: [
      line(260, 43, 'Text', 'above'),
      line(655, 43, 'Fig', '2.', 'Petals.'),
      line(666, 43, 'Second', 'line.'),
      line(667, 400, 'Other', 'column'),
      line(690, 43, 'After', 'a', 'gap'),
    ],
  }
  const figure = { x: 43, y: 282, width: 250, height: 365 }
  it('finds the lines below a figure, without the next paragraph and column', () => {
    expect(textBelow(text, figure)).toBe('Fig 2. Petals. Second line.')
    expect(textBelow(text, { ...figure, height: 100 })).toBe('')
  })
  it('takes the words whose middle is inside', () => {
    expect(wordsIn(text, { x: 60, y: 650, width: 75, height: 30 })).toBe('Fig 2.\nSecond line.')
    expect(wordsIn(text, figure)).toBe('')
  })
})
