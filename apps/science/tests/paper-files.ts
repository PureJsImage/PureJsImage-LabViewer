import { type FileBytes, pdfOf } from '../../../packages/imaging/tests/evidence-files.js'

const stream = (content: string) => `<</Length ${content.length}>>stream\n${content}\nendstream`

/**
 * A PDF with one content stream for each page of 612 x 792 points. `padding` bytes make the file
 * larger and mean nothing.
 */
export function pagesPdf(contents: readonly string[], padding = 0): FileBytes {
  const kids = contents.map((_, index) => `${4 + index * 2} 0 R`).join(' ')
  return pdfOf([
    '<</Type/Catalog/Pages 2 0 R>>',
    `<</Type/Pages/Kids[${kids}]/Count ${contents.length}>>`,
    `<</Length ${padding}>>stream\n${' '.repeat(padding)}\nendstream`,
    ...contents.flatMap((content, index) => [
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>>>/Contents ${5 + index * 2} 0 R>>`,
      stream(content),
    ]),
  ])
}

/** A black bar whose place tells which page it is, and a word. */
export const markedPage = (page: number): string =>
  `${(page % 30) * 20} 400 20 300 re f BT /F 24 Tf 72 200 Td (Page number ${page}) Tj ET`

/** Takes seconds to draw. No page of a real paper does. */
export function slowPage(lines = 60_000): string {
  let content = '0.2 w\n'
  for (let line = 0; line < lines; line += 1)
    content += `${(line * 37) % 612} ${(line * 91) % 792} m ${(line * 53) % 612} ${(line * 17) % 792} l S\n`
  return content
}
