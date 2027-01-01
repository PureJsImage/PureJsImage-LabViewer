import type { Region } from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'
import { displayRangeOf, displayRangeRegions, loadDisplayRange } from '../src/display-range.js'

const overlap = (a: Region, b: Region): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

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
      return loadDisplayRange(5000, 5000, async ({ x, y, width, height }) => {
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
      loadDisplayRange(1000, 200, async () => {
        request += 1
        if (request === 2) throw new Error('damaged')
        return values
      }),
    ).resolves.toEqual({ minimum: 3, maximum: 5 })
    await expect(
      loadDisplayRange(1000, 200, async () => {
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

  it('finds the extremes of a full sample of 16 tiles', () => {
    const tiles = Array.from({ length: 16 }, (_, tile) =>
      Float32Array.from({ length: 65_536 }, (_value, index) => 100 + tile + (index % 256)),
    )
    const [first] = tiles
    if (first === undefined) throw new Error('No tile')
    first[1] = -5
    const { minimum, maximum } = displayRangeOf(tiles)
    expect(minimum).toBe(-5)
    expect(maximum).toBeGreaterThan(360)
    expect(maximum).toBeLessThanOrEqual(370)
  })
})
