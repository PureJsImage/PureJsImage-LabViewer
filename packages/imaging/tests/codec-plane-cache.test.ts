import { createImageLibrary, MemorySource } from 'purejsimage'
import { bmpCodec } from 'purejsimage/codecs/bmp'
import { jpegCodec } from 'purejsimage/codecs/jpeg'
import {
  rasterSampleBytes,
  readRasterSample,
  resolveNumericTileSource,
  type ScientificDataset,
  ScientificReaderRegistry,
} from 'purejsimage/scientific'
import { jp2Reader } from 'purejsimage/scientific/readers/jp2'
import { jpegReader } from 'purejsimage/scientific/readers/jpeg'
import { pngReader } from 'purejsimage/scientific/readers/png'
import { describe, expect, it } from 'vitest'

import {
  cacheCodecAdapterPlane,
  usesCodecAdapterReader,
  wrapCodecAdapterDataset,
} from '../src/codec-plane-cache.js'
import { deepJp2, deepPng, signedJp2 } from './deep-pictures.js'

function encodedBmp(width = 64, height = 48): Uint8Array<ArrayBuffer> {
  const rowBytes = width * 3 + ((4 - ((width * 3) % 4)) % 4)
  const pixels = new Uint8Array(rowBytes * height)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (height - 1 - y) * rowBytes + x * 3
      pixels[offset] = 80
      pixels[offset + 1] = y * 4
      pixels[offset + 2] = x * 3
    }
  }
  const output = new Uint8Array(54 + pixels.byteLength)
  const view = new DataView(output.buffer)
  output.set([0x42, 0x4d])
  view.setUint32(2, output.byteLength, true)
  view.setUint32(10, 54, true)
  view.setUint32(14, 40, true)
  view.setInt32(18, width, true)
  view.setInt32(22, height, true)
  view.setUint16(26, 1, true)
  view.setUint16(28, 24, true)
  view.setUint32(34, pixels.byteLength, true)
  output.set(pixels, 54)
  return output
}

async function encodedJpeg(): Promise<Uint8Array> {
  const images = createImageLibrary({ codecs: [bmpCodec, jpegCodec] })
  return (await images.open(encodedBmp())).jpeg({ quality: 95 }).toUint8Array()
}

interface Part {
  readonly level: number
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** The samples of one component in a part of a picture, row by row. */
async function samplesOf(dataset: ScientificDataset, part: Part): Promise<readonly number[]> {
  const { level, ...region } = part
  const samples = new Array<number>(part.width * part.height).fill(Number.NaN)
  for await (const block of dataset.readPlane({
    displayAxes: ['x', 'y'],
    fixedIndices: [],
    resolutionLevel: level,
    ...region,
  })) {
    const { sampleType } = block.format
    const view = new DataView(block.data.buffer, block.data.byteOffset, block.data.byteLength)
    for (let y = 0; y < block.height; y += 1)
      for (let x = 0; x < block.width; x += 1) {
        const at = y * block.stride + x * rasterSampleBytes(sampleType)
        samples[(block.y - part.y + y) * part.width + block.x - part.x + x] = Number(
          readRasterSample(block.data, view, at, sampleType),
        )
      }
  }
  return samples
}

describe('codec adapter plane cache', () => {
  it.each([
    ['PNG', 'png', deepPng(24, 16, (x, y) => 1_000 * y + 100 * x)],
    ['JPEG 2000', 'jp2', deepJp2],
    ['signed JPEG 2000', 'jp2', signedJp2],
  ] as const)(
    'gives a deep %s with the samples and levels of the file',
    async (_name, format, bytes) => {
      const document = await new ScientificReaderRegistry([jp2Reader, pngReader]).open({
        primary: { id: 'deep', name: `deep.${format}`, source: new MemorySource(bytes) },
      })
      const file = await document.openDataset(document.datasets[0]?.id ?? '')
      const numeric = cacheCodecAdapterPlane(
        resolveNumericTileSource(file, { targetSampleType: 'float32' }),
      )
      const wrapped = wrapCodecAdapterDataset(file, `purejsimage/${format}`, numeric)
      const levels = file.descriptor.levels.map(({ level, axisLengths }) => ({
        level,
        width: axisLengths[0]?.length ?? 0,
        height: axisLengths[1]?.length ?? 0,
      }))
      expect(levels).toHaveLength(format === 'png' ? 1 : 3)
      // The full image comes again at the end, when the smaller ones are in the cache too.
      for (const { level, width, height } of [...levels, ...levels.slice(0, 1)]) {
        const part = { level, x: 1, y: 2, width: width - 2, height: height - 2 }
        const samples = await samplesOf(file, part)
        expect(samples.every(Number.isFinite)).toBe(true)
        expect(await samplesOf(wrapped, part)).toEqual(samples)
        const tiles = []
        for await (const tile of numeric.readNumericTiles({
          displayAxes: ['x', 'y'],
          fixedIndices: [],
          resolutionLevel: level,
          x: part.x,
          y: part.y,
          width: part.width,
          height: part.height,
          targetSampleType: 'float32',
        }))
          tiles.push(...tile.data)
        expect(tiles).toEqual(samples)
      }
      await document.close?.()
    },
  )

  it('identifies ordinary codec scientific readers', () => {
    expect(usesCodecAdapterReader('purejsimage/jpeg')).toBe(true)
    expect(usesCodecAdapterReader('purejsimage/gsf')).toBe(false)
  })

  it('serves interior JPEG tiles after an origin decode', async () => {
    const bytes = await encodedJpeg()
    const document = await new ScientificReaderRegistry([jpegReader]).open({
      primary: { id: 'jpeg', name: 'pattern.jpg', source: new MemorySource(bytes) },
    })
    const dataset = await document.openDataset(document.datasets[0]?.id ?? 'image')
    const cached = cacheCodecAdapterPlane(
      resolveNumericTileSource(dataset, { targetSampleType: 'float32' }),
    )
    const tiles = []
    for await (const tile of cached.readNumericTiles({
      displayAxes: ['x', 'y'],
      fixedIndices: [],
      x: 16,
      y: 16,
      width: 16,
      height: 16,
      targetSampleType: 'float32',
    })) {
      tiles.push(tile)
    }
    expect(tiles).toHaveLength(1)
    expect(tiles[0]).toMatchObject({ x: 16, y: 16, width: 16, height: 16 })
    expect(tiles[0]?.data.some((value) => value > 0)).toBe(true)
    tiles[0]?.release()
    await document.close?.()
  })

  it('serves interior JPEG plane reads for analysis through a wrapped dataset', async () => {
    const bytes = await encodedJpeg()
    const document = await new ScientificReaderRegistry([jpegReader]).open({
      primary: { id: 'jpeg', name: 'pattern.jpg', source: new MemorySource(bytes) },
    })
    const dataset = wrapCodecAdapterDataset(
      await document.openDataset(document.datasets[0]?.id ?? 'image'),
      'purejsimage/jpeg',
    )
    const blocks = []
    for await (const block of dataset.readPlane({
      displayAxes: ['x', 'y'],
      fixedIndices: [],
      x: 16,
      y: 16,
      width: 16,
      height: 16,
    })) {
      blocks.push(block)
    }
    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatchObject({ x: 16, y: 16, width: 16, height: 16 })
    expect(blocks[0]?.data.some((value) => value > 0)).toBe(true)
    await document.close?.()
  })

  it('reuses a shared numeric plane cache for analysis reads', async () => {
    const bytes = await encodedJpeg()
    const document = await new ScientificReaderRegistry([jpegReader]).open({
      primary: { id: 'jpeg', name: 'pattern.jpg', source: new MemorySource(bytes) },
    })
    const dataset = await document.openDataset(document.datasets[0]?.id ?? 'image')
    const numeric = cacheCodecAdapterPlane(
      resolveNumericTileSource(dataset, { targetSampleType: 'float32' }),
    )
    const wrapped = wrapCodecAdapterDataset(dataset, 'purejsimage/jpeg', numeric)
    const tiles = []
    for await (const tile of numeric.readNumericTiles({
      displayAxes: ['x', 'y'],
      fixedIndices: [],
      x: 0,
      y: 0,
      width: 8,
      height: 8,
      targetSampleType: 'float32',
    })) {
      tiles.push(tile)
    }
    const blocks = []
    for await (const block of wrapped.readPlane({
      displayAxes: ['x', 'y'],
      fixedIndices: [],
      x: 0,
      y: 0,
      width: 8,
      height: 8,
    })) {
      blocks.push(block)
    }
    expect(tiles).toHaveLength(1)
    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.data[0]).toBe(Math.round(tiles[0]?.data[0] ?? Number.NaN))
    tiles[0]?.release()
    await document.close?.()
  })

  it('lets other requests in during a long decode, and stops it when the file closes', async () => {
    const document = await new ScientificReaderRegistry([jpegReader]).open({
      primary: { id: 'jpeg', name: 'p.jpg', source: new MemorySource(await encodedJpeg()) },
    })
    const dataset = await document.openDataset(document.datasets[0]?.id ?? 'image')
    const { descriptor } = resolveNumericTileSource(dataset, { targetSampleType: 'float32' })
    const bands = 48
    let decoded = 0
    const closed = new AbortController()
    const cached = cacheCodecAdapterPlane(
      {
        descriptor,
        async *readNumericTiles() {
          for (let y = 0; y < bands; y += 1) {
            const end = performance.now() + 10
            while (performance.now() < end);
            decoded += 1
            yield {
              x: 0,
              y,
              width: 64,
              height: 1,
              sampleType: 'float32',
              componentCount: 3,
              layout: 'interleaved',
              rowStrideElements: 192,
              data: new Float32Array(192),
              release: () => undefined,
            }
          }
        },
      },
      closed.signal,
    )
    const read = Array.fromAsync(
      cached.readNumericTiles({
        displayAxes: ['x', 'y'],
        fixedIndices: [],
        targetSampleType: 'float32',
      }),
    )
    // The next message of the page closes the file.
    setTimeout(() => closed.abort(new DOMException('Source closed', 'AbortError')), 50)
    await expect(read).rejects.toThrow('Source closed')
    expect(decoded).toBeLessThan(bands / 2)
    await document.close?.()
  })

  it('keeps a shared plane decode alive when one tile consumer is cancelled', async () => {
    const bytes = await encodedJpeg()
    const document = await new ScientificReaderRegistry([jpegReader]).open({
      primary: { id: 'jpeg', name: 'pattern.jpg', source: new MemorySource(bytes) },
    })
    const dataset = await document.openDataset(document.datasets[0]?.id ?? 'image')
    const origin = resolveNumericTileSource(dataset, { targetSampleType: 'float32' })
    let releaseDecode = (): void => undefined
    const decodeGate = new Promise<void>((resolve) => {
      releaseDecode = resolve
    })
    let reads = 0
    const cached = cacheCodecAdapterPlane({
      descriptor: origin.descriptor,
      async *readNumericTiles(request) {
        reads += 1
        expect(request.signal).toBeUndefined()
        await decodeGate
        const width = request.width ?? 64
        const height = request.height ?? 48
        yield {
          x: request.x ?? 0,
          y: request.y ?? 0,
          width,
          height,
          sampleType: 'float32',
          componentCount: 3,
          layout: 'interleaved',
          rowStrideElements: width * 3,
          data: new Float32Array(width * height * 3),
          release: () => undefined,
        }
      },
    })
    const request = {
      displayAxes: ['x', 'y'] as const,
      fixedIndices: [],
      x: 8,
      y: 8,
      width: 8,
      height: 8,
      targetSampleType: 'float32' as const,
    }
    const controller = new AbortController()
    const cancelledRead = Array.fromAsync(
      cached.readNumericTiles({ ...request, signal: controller.signal }),
    )
    await Promise.resolve()
    controller.abort(new DOMException('Viewport tile changed', 'AbortError'))
    await expect(cancelledRead).rejects.toThrow('Viewport tile changed')

    releaseDecode()
    const completedRead = await Array.fromAsync(cached.readNumericTiles(request))
    expect(completedRead).toHaveLength(1)
    expect(reads).toBe(1)
    completedRead[0]?.release()
    await document.close?.()
  })
})
