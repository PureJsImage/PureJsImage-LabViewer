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

/** Images of 4 by 3 pixels at three times and, for each, at four frequencies. */
export function fitsWithTwoSteps(): Buffer {
  const card = (key: string, value: string) => `${key.padEnd(8)}= ${value.padStart(20)}`.padEnd(80)
  const cards = [
    card('SIMPLE', 'T'),
    card('BITPIX', '8'),
    card('NAXIS', '4'),
    card('NAXIS1', '4'),
    card('NAXIS2', '3'),
    card('NAXIS3', '3'),
    card('NAXIS4', '4'),
    card('CTYPE3', "'TIME    '"),
    card('CTYPE4', "'FREQ    '"),
    'END',
  ]
  return Buffer.concat([
    Buffer.from(cards.join('').padEnd(2880)),
    Buffer.from(Array.from({ length: 144 }, (_, index) => index)),
    Buffer.alloc(2880 - 144),
  ])
}
