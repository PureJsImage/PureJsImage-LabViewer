/** Small readers of the tests. What they say about a file does not come from the Lab. */

export interface Place {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface Numbers {
  readonly mean: number
  readonly minimum: number
  readonly maximum: number
}

/** Values of a Gwyddion Simple Field file: lines of text, zeros up to a multiple of 4, numbers. */
export function readGsf(bytes: Buffer) {
  const end = bytes.indexOf(0)
  const header = bytes.toString('latin1', 0, end)
  const width = Number(/^XRes\s*=\s*(\d+)/mu.exec(header)?.[1])
  const height = Number(/^YRes\s*=\s*(\d+)/mu.exec(header)?.[1])
  const start = (Math.floor(end / 4) + 1) * 4
  const offsetOf = (x: number, y: number) => start + 4 * (width * y + x)
  return {
    width,
    height,
    numbersOf: (place: Place): Numbers => {
      let [sum, minimum, maximum] = [0, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]
      for (let y = place.y; y < place.y + place.height; y += 1)
        for (let x = place.x; x < place.x + place.width; x += 1) {
          const value = bytes.readFloatLE(offsetOf(x, y))
          sum += value
          minimum = Math.min(minimum, value)
          maximum = Math.max(maximum, value)
        }
      return { mean: sum / (place.width * place.height), minimum, maximum }
    },
    /** The same file with another value at one pixel. */
    changed: (x: number, y: number, value: number): Buffer => {
      const copy = Buffer.from(bytes)
      copy.writeFloatLE(value, offsetOf(x, y))
      return copy
    },
  }
}

/** A FITS cube of 32-bit numbers without a scale: cards of 80 letters, blocks of 2880 bytes. */
export function readFitsCube(bytes: Buffer) {
  const cards = new Map<string, string>()
  let at = 0
  for (; bytes.toString('latin1', at, at + 8).trim() !== 'END'; at += 80) {
    const [name = '', rest = ''] = bytes.toString('latin1', at, at + 80).split('=', 2)
    cards.set(name.trim(), rest.split('/')[0]?.trim() ?? '')
  }
  const start = Math.ceil((at + 80) / 2880) * 2880
  const number = (name: string) => Number(cards.get(name))
  const [width, height, planes] = [number('NAXIS1'), number('NAXIS2'), number('NAXIS3')]
  const spectrumOf = (x: number, y: number): readonly number[] =>
    Array.from({ length: planes }, (_, plane) =>
      bytes.readFloatBE(start + 4 * (width * (height * plane + y) + x)),
    )
  return {
    planes,
    unit: cards.get('BUNIT')?.replaceAll("'", '').trim() ?? '',
    /** Planes count from 1, as on the screen. */
    frequencyOf: (plane: number) =>
      number('CRVAL3') + (plane - number('CRPIX3')) * number('CDELT3'),
    spectrumOf,
  }
}

/** One plane after the other, 8 bits for a pixel, as ImageJ saves a stack. */
export function readImageJStack(bytes: Buffer) {
  const directory = bytes.readUInt32BE(4)
  const tags = new Map<number, number>()
  for (let entry = 0; entry < bytes.readUInt16BE(directory); entry += 1) {
    const at = directory + 2 + 12 * entry
    const short = bytes.readUInt16BE(at + 2) === 3 && bytes.readUInt32BE(at + 4) === 1
    tags.set(
      bytes.readUInt16BE(at),
      short ? bytes.readUInt16BE(at + 8) : bytes.readUInt32BE(at + 8),
    )
  }
  const [width = 0, height = 0, start = 0] = [256, 257, 273].map((tag) => tags.get(tag))
  return {
    /** Planes count from 1, as on the screen. */
    valueOf: (x: number, y: number, plane: number) =>
      bytes[start + width * (height * (plane - 1) + y) + x],
  }
}
