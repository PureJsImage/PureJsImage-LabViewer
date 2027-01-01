import type { Region, RenderSamples } from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'
import { displayRangeRegions, loadPlaneSample, sampleOf } from '../src/display-range.js'
import { barText, contrastText, sampleText } from '../src/features/inspector/ValueHistogram.js'

const overlap = (a: Region, b: Region): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

const displayRangeOf = (tiles: readonly RenderSamples[]) => sampleOf(tiles).range

describe('display range', () => {
  it('reads each pixel of a small plane once', () => {
    for (const [width, height] of [
      [1, 1],
      [300, 300],
      [700, 475],
      [1024, 1024],
      [4096, 200],
    ] as const) {
      const regions = displayRangeRegions(width, height)
      expect(regions.reduce((sum, region) => sum + region.width * region.height, 0)).toBe(
        width * height,
      )
    }
  })

  it('reads at most 16 separate tiles in both directions of a large plane', () => {
    for (const [width, height] of [
      [1536, 2048],
      [4097, 4096],
      [100_000, 80_000],
      [1_000_000, 256],
      [300, 1_000_000],
      [600, 50_000],
    ] as const) {
      const regions = displayRangeRegions(width, height)
      expect(regions.length).toBeLessThanOrEqual(16)
      expect(regions.length).toBeGreaterThanOrEqual(12)
      for (const [index, region] of regions.entries()) {
        expect(region.x % 256).toBe(0)
        expect(region.y % 256).toBe(0)
        expect(region.width).toBeGreaterThan(0)
        expect(region.height).toBeGreaterThan(0)
        expect(region.x + region.width).toBeLessThanOrEqual(width)
        expect(region.y + region.height).toBeLessThanOrEqual(height)
        expect(regions.slice(index + 1).some((other) => overlap(region, other))).toBe(false)
      }
      // The sample reaches both halves of the plane in each direction.
      if (width > 256) expect(regions.some(({ x }) => x + 256 > width / 2)).toBe(true)
      if (height > 256) expect(regions.some(({ y }) => y + 256 > height / 2)).toBe(true)
    }
  })

  it('does not depend on the order in which tiles arrive', async () => {
    const read = (order: 'first' | 'last') => {
      let request = 0
      return loadPlaneSample(5000, 5000, async ({ x, y, width, height }) => {
        request += 1
        await new Promise((resolve) =>
          setTimeout(resolve, order === 'first' ? request : 20 - request),
        )
        return Float32Array.from(
          { length: width * height },
          (_, index) => x + y + (index % width) + Math.floor(index / width),
        )
      })
    }
    expect(await read('first')).toEqual(await read('last'))
  })

  it('goes on without a damaged tile and fails when no tile can be read', async () => {
    const values = Float32Array.of(3, 5)
    let request = 0
    await expect(
      loadPlaneSample(1000, 200, async () => {
        request += 1
        if (request === 2) throw new Error('damaged')
        return values
      }),
    ).resolves.toMatchObject({ range: { minimum: 3, maximum: 5 }, partial: true })
    await expect(
      loadPlaneSample(1000, 200, async () => {
        throw new Error('damaged')
      }),
    ).rejects.toThrow('damaged')
  })

  it('keeps a finite window around a single value', () => {
    for (const value of [0, 11, -6, 1e25, Number.MAX_VALUE, -Number.MAX_VALUE]) {
      const { minimum, maximum } = displayRangeOf([Float64Array.of(value, value)])
      expect(Number.isFinite(minimum) && Number.isFinite(maximum)).toBe(true)
      expect(minimum).toBeLessThanOrEqual(value)
      expect(maximum).toBeGreaterThanOrEqual(value)
      expect(maximum).toBeGreaterThan(minimum)
    }
  })

  it('leaves out a hot pixel but not a small bright object', () => {
    const plane = Float32Array.from({ length: 10_000 }, (_, index) => index % 100)
    plane[4321] = 60_000
    expect(displayRangeOf([plane])).toEqual({ minimum: 0, maximum: 99 })
    plane.fill(500, 2000, 2020)
    expect(displayRangeOf([plane])).toEqual({ minimum: 0, maximum: 500 })
    // Only one pixel differs: show it.
    const flat = new Float32Array(10_000).fill(7)
    flat[3] = 8
    expect(displayRangeOf([flat])).toEqual({ minimum: 7, maximum: 8 })
  })

  it('leaves out a dead pixel in the same way', () => {
    const plane = Float32Array.from({ length: 10_000 }, (_, index) => 550 + (index % 101))
    plane[4321] = 0
    expect(displayRangeOf([plane])).toEqual({ minimum: 550, maximum: 650 })
    // Ten of ten thousand may lie below the range, and not one more.
    plane.fill(0, 0, 10)
    plane[4321] = 600
    expect(displayRangeOf([plane]).minimum).toBe(550)
    plane[4321] = 0
    expect(displayRangeOf([plane]).minimum).toBe(0)
  })

  it('keeps a real background, and both values of a mask', () => {
    const plane = Float32Array.from({ length: 10_000 }, (_, index) =>
      index % 50 === 0 ? 0 : 400 + (index % 7),
    )
    expect(displayRangeOf([plane])).toEqual({ minimum: 0, maximum: 406 })
    for (const marked of [5000, 50, 3]) {
      const mask = new Uint8Array(10_000).fill(255, 0, marked)
      expect(displayRangeOf([mask])).toEqual({ minimum: 0, maximum: 255 })
      expect(displayRangeOf([mask.map((value) => 255 - value)])).toEqual({
        minimum: 0,
        maximum: 255,
      })
    }
  })

  it('ignores missing values', () => {
    expect(
      displayRangeOf([
        Float32Array.of(Number.NaN, 2, Number.POSITIVE_INFINITY),
        Float32Array.of(Number.NEGATIVE_INFINITY, 4),
      ]),
    ).toEqual({ minimum: 2, maximum: 4 })
    expect(displayRangeOf([Float32Array.of(Number.NaN)])).toEqual({ minimum: 0, maximum: 1 })
    expect(displayRangeOf([])).toEqual({ minimum: 0, maximum: 1 })
  })

  it('finds both ends of a full sample of 16 tiles', () => {
    const tiles = Array.from({ length: 16 }, (_, tile) =>
      Float32Array.from({ length: 65_536 }, (_value, index) => 100 + tile + (index % 256)),
    )
    const [first] = tiles
    if (first === undefined) throw new Error('No tile')
    first[1] = -5
    const { minimum, maximum } = displayRangeOf(tiles)
    expect(minimum).toBeGreaterThanOrEqual(100)
    expect(minimum).toBeLessThan(110)
    expect(maximum).toBeGreaterThan(360)
    expect(maximum).toBeLessThanOrEqual(370)
  })
})

describe('histogram of a plane', () => {
  const histogramOf = (values: RenderSamples) => {
    const { histogram } = sampleOf([values])
    if (histogram === undefined) throw new Error('No histogram')
    expect(histogram.counts.length).toBeLessThanOrEqual(64)
    const drawn = histogram.counts.reduce((sum, count) => sum + count, 0)
    expect(histogram.below + drawn + histogram.above).toBe(histogram.total)
    return histogram
  }

  it('gives each bar the same number of whole values', () => {
    const bytes = histogramOf(Uint8Array.from({ length: 2560 }, (_, index) => index % 256))
    expect(bytes).toMatchObject({ start: -0.5, width: 4, smallest: 0, largest: 255 })
    expect(new Set(bytes.counts)).toEqual(new Set([40]))
    const few = histogramOf(Uint8Array.of(10, 12, 12, 13))
    expect(few).toMatchObject({ start: 9.5, width: 1, counts: [1, 0, 2, 1] })
  })

  it('counts both ends of a range with fractions', () => {
    const plane = histogramOf(Float32Array.from({ length: 641 }, (_, index) => index / 640))
    expect(plane.counts).toHaveLength(64)
    expect(plane).toMatchObject({ start: 0, width: 1 / 64, above: 0, total: 641 })
    expect(plane.counts.at(-1)).toBe(11)
  })

  it('does not let a hot pixel squeeze all other values into one bar', () => {
    const plane = Float32Array.from({ length: 10_000 }, (_, index) => index % 100)
    plane[4321] = 60_000
    const histogram = histogramOf(plane)
    expect(histogram).toMatchObject({ width: 2, largest: 60_000, below: 0, above: 1 })
    expect(histogram.counts).toHaveLength(50)
    plane[1234] = -9000
    expect(histogramOf(plane)).toMatchObject({ start: -0.5, width: 2, below: 1, above: 1 })
    plane[4321] = 120
    expect(histogramOf(plane)).toMatchObject({ start: -0.5, width: 2, below: 1, above: 0 })
  })

  it('shows one bar for one value', () => {
    for (const value of [7, 0.1, 1e25, -Number.MAX_VALUE])
      expect(histogramOf(Float64Array.of(value, value)).counts).toEqual([2])
  })

  it('counts no missing value, and has nothing to show without a value', () => {
    expect(histogramOf(Float32Array.of(Number.NaN, 2, Number.POSITIVE_INFINITY, 4)).total).toBe(2)
    expect(sampleOf([Float32Array.of(Number.NaN)]).histogram).toBeUndefined()
  })

  it('knows when only a part of the plane was read', async () => {
    const read = async ({ width, height }: Region) => new Float32Array(width * height)
    expect(await loadPlaneSample(1024, 1024, read)).toMatchObject({ partial: false })
    expect(await loadPlaneSample(2048, 1024, read)).toMatchObject({
      partial: true,
      histogram: { total: 16 * 65_536 },
    })
  })
})

describe('text of the histogram', () => {
  const sample = (values: RenderSamples, partial = false) => sampleOf([values], partial)

  it('names the values of a bar with their unit', () => {
    const { histogram: bytes } = sample(Uint8Array.from({ length: 256 }, (_, index) => index))
    const { histogram: heights } = sample(Float32Array.of(0.5e-6, 1e-6))
    if (!bytes || !heights) throw new Error('No histogram')
    expect(barText(bytes, 0)).toBe('0 to 3')
    expect(barText(bytes, 63, 'nA')).toBe('252 to 255 nA')
    expect(barText(heights, 0, 'm')).toBe('500.0 to 507.8 nm')
  })

  it('says which values the contrast leaves out', () => {
    const plane = Float32Array.from({ length: 10_000 }, (_, index) => 361 + (index % 632))
    expect(contrastText(sample(plane))).toBe('Black to white: 361 to 992')
    plane[7] = 0
    expect(contrastText(sample(plane))).toBe(
      'Black to white: 361 to 992, leaves out 1 in 1000 values at the dark end',
    )
    plane[8] = 2000
    expect(contrastText(sample(plane), 'nA')).toBe(
      'Black to white: 361 to 992 nA, leaves out 1 in 1000 values at each end',
    )
  })

  it('says how many values were read, and which are not drawn', () => {
    const plane = Float32Array.from({ length: 10_000 }, (_, index) => index % 100)
    plane[4321] = 60_000
    expect(sampleText(sample(plane, true), 'nA')).toBe(
      'From 10\u2009000 samples. 1 larger value up to 60 µA is not drawn',
    )
    plane[4321] = 0
    plane.fill(-9000, 0, 2)
    expect(sampleText(sample(plane), 'V')).toBe('2 smaller values down to −9 kV are not drawn')
    expect(sampleText(sample(plane.subarray(0, 100), false), 'nA')).toBe('')
    expect(sampleText(sample(plane.subarray(0, 100), false))).toBe('No unit in the file')
  })
})
