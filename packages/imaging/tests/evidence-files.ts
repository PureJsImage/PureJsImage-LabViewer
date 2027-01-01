import type { EvidenceFile, StructuredCloneBlob } from '@pji-workbench/contracts'
import { encodeGsf } from 'purejsimage/scientific/readers/gsf'

/** Small files for the tests of papers and citations. They are made here, so nobody else owns them. */
export type FileBytes = Uint8Array<ArrayBuffer>

const latin = (text: string): FileBytes => Uint8Array.from(text, (letter) => letter.charCodeAt(0))

const stream = (dictionary: string, content: string) =>
  `<<${dictionary}/Length ${content.length}>>stream\n${content}\nendstream`

/** A PDF from the text of its objects. Object 1 is the catalog. */
export function pdfOf(objects: readonly string[], trailer = ''): FileBytes {
  let text = '%PDF-1.4\n'
  let table = '0000000000 65535 f \n'
  objects.forEach((object, index) => {
    table += `${String(text.length).padStart(10, '0')} 00000 n \n`
    text += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  return latin(
    `${text}xref\n0 ${objects.length + 1}\n${table}trailer<</Size ${objects.length + 1}/Root 1 0 R${trailer}>>\nstartxref\n${text.length}\n%%EOF`,
  )
}

/** Width and height of the stored picture, and its gray values from `grayAt`. */
export const PICTURE = { width: 64, height: 48 } as const
export const grayAt = (x: number, y: number) => x * 3 + y

const gray = (width: number, height: number, value: (x: number, y: number) => number) =>
  Array.from({ length: width * height }, (_, at) =>
    String.fromCharCode(value(at % width, Math.floor(at / width))),
  ).join('')

/**
 * Five pages of 612 x 792 points.
 * 1: words, a frame and the picture at x 100, y 292, 200 x 150 points.
 * 2: the same picture, and a small one that is drawn twice and shows once.
 * 3: words on a page that the file turns by 90 degrees.
 * 4: lines without words.
 * 5: a scan. One picture of 306 x 396 pixels fills the page.
 */
export function paperPdf({ depth = '25', line = 300 } = {}): FileBytes {
  const resources = '/Resources<</Font<</F 8 0 R>>/XObject<</I 9 0 R/S 10 0 R/P 11 0 R>>>>'
  const page = (content: number, more = '') =>
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]${more}${resources}/Contents ${content} 0 R>>`
  const words = (x: number, y: number, text: string) => `BT /F 24 Tf ${x} ${y} Td (${text}) Tj ET\n`
  const image = (width: number, height: number, pixels: string) =>
    stream(
      `/Type/XObject/Subtype/Image/Width ${width}/Height ${height}/BitsPerComponent 8/ColorSpace/DeviceGray`,
      pixels,
    )
  return pdfOf([
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R 4 0 R 5 0 R 6 0 R 7 0 R]/Count 5>>',
    page(12),
    page(13),
    page(14, '/Rotate 90'),
    page(15),
    page(16),
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
    image(PICTURE.width, PICTURE.height, gray(PICTURE.width, PICTURE.height, grayAt)),
    image(
      8,
      8,
      gray(8, 8, (x, y) => (x ^ y) * 30),
    ),
    image(
      306,
      396,
      gray(306, 396, (x, y) => (x * 7 + y * 3) % 251),
    ),
    stream(
      '',
      `${words(72, 700, `Depth ${depth} nm`)}90 340 220 170 re S q 200 0 0 150 100 350 cm /I Do Q`,
    ),
    stream(
      '',
      'q 100 0 0 75 50 600 cm /I Do Q q 40 0 0 40 300 300 cm /S Do Q q 0 0 10 10 re W n 40 0 0 40 300 300 cm /S Do Q',
    ),
    stream('', words(72, 300, 'Sideways')),
    stream('', `2 w 100 ${line} m 500 ${line} l S 100 100 m 500 700 l S`),
    stream('', 'q 612 0 0 792 0 0 cm /P Do Q'),
  ])
}

/** One page of crossing lines. It takes much longer to draw than any page of a real paper. */
export function heavyPdf(lines: number): FileBytes {
  let content = '0.2 w\n'
  for (let line = 0; line < lines; line += 1)
    content += `${(line * 37) % 612} ${(line * 91) % 792} m ${(line * 53) % 612} ${(line * 17) % 792} l S\n`
  return pdfOf([
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R 5 0 R]/Count 2>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R>>',
    stream('', content),
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 6 0 R>>',
    stream('', '10 w 100 100 m 500 700 l S'),
  ])
}

/** A PDF that opens only with a password. */
export function lockedPdf(): FileBytes {
  const key = `<${'5a'.repeat(32)}>`
  return pdfOf(
    [
      '<</Type/Catalog/Pages 2 0 R>>',
      '<</Type/Pages/Kids[3 0 R]/Count 1>>',
      '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>',
      `<</Filter/Standard/V 1/R 2/O ${key}/U ${key}/P -4>>`,
    ],
    `/Encrypt 4 0 R/ID[${key}${key}]`,
  )
}

/** A measured image of 40 x 30 values. Value at x, y: `x + y / 8 + offset`. */
export function gsfFile(offset = 0): FileBytes {
  const values = Float32Array.from(
    { length: 40 * 30 },
    (_, at) => (at % 40) + Math.floor(at / 40) / 8 + offset,
  )
  return Uint8Array.from(encodeGsf({ width: 40, height: 30, values }))
}

/** A dark band at the top, a light one at the bottom and one value between them, in 12 tiles. */
export function bandFile(): FileBytes {
  const [width, height] = [900, 700]
  const values = Float32Array.from({ length: width * height }, (_, at) => {
    const row = Math.floor(at / width)
    return row < 50 ? 0 : row < height - 50 ? 0.7 : 1
  })
  return Uint8Array.from(encodeGsf({ width, height, values }))
}

/** A FITS cube of 6 x 5 x 4 x 1 values: `x + 10 * y + 100 * plane`. Its third axis is no length. */
export function fitsCube(): FileBytes {
  const cards = [
    'SIMPLE  =                    T',
    'BITPIX  =                  -32',
    'NAXIS   =                    4',
    'NAXIS1  =                    6',
    'NAXIS2  =                    5',
    'NAXIS3  =                    4',
    'NAXIS4  =                    1',
    "CTYPE3  = 'FREQ    '",
    "BUNIT   = 'Jy/beam '",
    'END',
  ]
  const data = new DataView(new ArrayBuffer(2_880))
  for (let at = 0; at < 120; at += 1)
    data.setFloat32(at * 4, (at % 6) + 10 * (Math.floor(at / 6) % 5) + 100 * Math.floor(at / 30))
  const file = new Uint8Array(5_760).fill(32, 0, 2_880)
  cards.forEach((card, index) => {
    file.set(latin(card), index * 80)
  })
  file.set(new Uint8Array(data.buffer), 2_880)
  return file
}

/** An ISIS cube of 6 x 5 counts from 0. Its label gives a scale: `count * 0.5 + 10`. */
export function scaledCube(...first: readonly number[]): FileBytes {
  const label = `Object = IsisCube
  Object = Core
    StartByte = 1025
    Format    = BandSequential
    Group = Dimensions
      Samples = 6
      Lines   = 5
      Bands   = 1
    End_Group
    Group = Pixels
      Type       = SignedWord
      ByteOrder  = Lsb
      Base       = 10.0
      Multiplier = 0.5
    End_Group
  End_Object
End_Object
End
`
  const file = new Uint8Array(1_024 + 60)
  file.set(latin(label))
  const counts = new DataView(file.buffer, 1_024)
  for (let at = 0; at < 30; at += 1) counts.setInt16(at * 2, first[at] ?? at, true)
  return file
}

/** A plain gray TIFF of 8 x 6 pixels with the values 0, 1, 2 and so on. */
export function grayTiff(): FileBytes {
  const entries = [
    [256, 8],
    [257, 6],
    [258, 8],
    [259, 1],
    [262, 1],
    [273, 110],
    [278, 6],
    [279, 48],
  ] as const
  const file = new Uint8Array(110 + 48)
  const view = new DataView(file.buffer)
  file.set(latin('II*\0'))
  view.setUint32(4, 8, true)
  view.setUint16(8, entries.length, true)
  entries.forEach(([tag, value], index) => {
    const at = 10 + index * 12
    view.setUint16(at, tag, true)
    view.setUint16(at + 2, 4, true)
    view.setUint32(at + 4, 1, true)
    view.setUint32(at + 8, value, true)
  })
  for (let at = 0; at < 48; at += 1) file[110 + at] = at
  return file
}

export function fileOf(name: string, bytes: FileBytes): EvidenceFile {
  return { name, blob: new Blob([bytes]) as StructuredCloneBlob }
}
