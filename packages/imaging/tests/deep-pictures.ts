import { crc32, deflateSync } from 'node:zlib'

/** Small pictures with more than 8 bits for a sample. They are made for these tests. */

const bytesOf = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))

function chunk(name: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(name, 'latin1'), data])
  const size = Buffer.alloc(4)
  size.writeUInt32BE(data.length)
  const check = Buffer.alloc(4)
  check.writeUInt32BE(crc32(body))
  return Buffer.concat([size, body, check])
}

/** A gray PNG with 16 bits for a sample. */
export function deepPng(
  width: number,
  height: number,
  sample: (x: number, y: number) => number,
): Uint8Array<ArrayBuffer> {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([16, 0, 0, 0, 0], 8)
  const rows = Buffer.alloc(height * (1 + 2 * width))
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1)
      rows.writeUInt16BE(sample(x, y), y * (1 + 2 * width) + 1 + 2 * x)
  return Uint8Array.from(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(rows)),
      chunk('IEND', new Uint8Array()),
    ]),
  )
}

/** JPEG 2000 without loss, 24 by 16 pixels with three levels. A sample is 1000 y + 100 x. */
export const deepJp2 = bytesOf(
  'AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAEAAAABgAAQ8HAAAAAAAP' +
    'Y29scgEAAAAAABEAAADwanAyY/9P/1EAKQAAAAAAGAAAABAAAAAAAAAAAAAAABgAAAAQAAAAAAAAAAAAAQ8BAf9S' +
    'AAwAAAABAAIEBAAB/1wACkCAiIiQiIiQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AA' +
    'CgAAAAAAeAAB/5Pf+JFoEhbUDdKJ8dapEuOHtlGiARIsz6tXCFLUvCsc4iAlnnYntGwsCg0gVrZNP0QZwA/AHgf4' +
    'CwAsWrjN09PdA4JhVmXt29AgMDfAB9oTAP2DgEslQB8sQBf/f1IqTmzsyqAABDDSfpB//9k=',
)

/** The same with signed samples. Each one is 9000 lower, so the first rows are negative. */
export const signedJp2 = bytesOf(
  'AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAEAAAABgAAY8HAAAAAAAP' +
    'Y29scgEAAAAAABEAAADsanAyY/9P/1EAKQAAAAAAGAAAABAAAAAAAAAAAAAAABgAAAAQAAAAAAAAAAAAAY8BAf9S' +
    'AAwAAAABAAIEBAAB/1wACkCAiIiQiIiQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AA' +
    'CgAAAAAAdAAB/5PH/gxSEnelX0pu2vaxml+yDcfqi4bcR9HPGWqAz21T/pGq5ZSw+x+I5zWZmZfAD8AeB/gLACxa' +
    'uM3T090DgmFWZe3b0CAwN8AH2hMA/YOASyVAHyxAF/9/UipObOzKoAAEMNJ+kH//2Q==',
)
