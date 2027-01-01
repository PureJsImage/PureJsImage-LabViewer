/** A FITS file with two images of 8 by 6 pixels. Each pixel is 17 in the first and 83 in the second. */
export function fitsWithTwoImages(): Buffer {
  function image(extension: boolean) {
    const card = (key: string, value: string) =>
      `${key.padEnd(8)}= ${value.padStart(20)}`.padEnd(80)
    const cards = [
      extension ? "XTENSION= 'IMAGE   '".padEnd(80) : card('SIMPLE', 'T'),
      card('BITPIX', '8'),
      card('NAXIS', '2'),
      card('NAXIS1', '8'),
      card('NAXIS2', '6'),
      ...(extension ? [card('PCOUNT', '0'), card('GCOUNT', '1')] : [card('EXTEND', 'T')]),
      'END',
    ]
    return Buffer.concat([
      Buffer.from(cards.join('').padEnd(2880)),
      Buffer.alloc(48, extension ? 83 : 17),
      Buffer.alloc(2880 - 48),
    ])
  }
  return Buffer.concat([image(false), image(true)])
}
