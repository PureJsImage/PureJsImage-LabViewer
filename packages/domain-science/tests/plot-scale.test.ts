import { describe, expect, it } from 'vitest'
import {
  barScale,
  barsOf,
  decadeTicks,
  drawnPoints,
  extent,
  joinBars,
  niceTicks,
  quantile,
  unbroken,
} from '../src/plot-scale.js'

describe('the axes of a plot', () => {
  it('marks round numbers inside of the range', () => {
    expect(niceTicks(0, 100, 5).values).toEqual([0, 20, 40, 60, 80, 100])
    expect(niceTicks(-0.3, 0.3, 3).values).toEqual([-0.2, 0, 0.2])
  })

  it('never marks one number alone, because that says nothing about the length', () => {
    for (const [from, to] of [
      [23.47, 58.76],
      [801, 1099],
      [0.9, 1.1],
    ] as const)
      expect(niceTicks(from, to, 1).values.length, `${from} to ${to}`).toBeGreaterThan(1)
  })

  it('marks no half objects when the axis counts things', () => {
    expect(niceTicks(0, 2.08, 7, true).values).toEqual([0, 1, 2])
    expect(niceTicks(0, 30, 4, true).values).toEqual([0, 10, 20, 30])
  })

  it('ends for a range without a length, or without an end', () => {
    expect(niceTicks(5, 5, 4)).toEqual({ step: 0, values: [5] })
    expect(niceTicks(0, Number.POSITIVE_INFINITY, 4).values.length).toBeLessThan(2)
  })

  it('marks powers of ten on an axis of logarithms', () => {
    expect(decadeTicks(-0.5, 6.2, 4)).toEqual({ step: 2, values: [0, 2, 4, 6] })
  })

  it('gives a single number some room, and looks past missing samples', () => {
    expect(extent([20])).toEqual([19, 21])
    expect(extent([0])).toEqual([-1, 1])
    expect(extent([Number.NaN, 2, 1])).toEqual([1, 2])
    expect(extent([])).toEqual([0, 1])
  })
})

describe('the unit below a histogram', () => {
  const bars = (...values: readonly (readonly [from: number, to: number, count: number])[]) =>
    values.map(([from, to, count]) => ({ from, to, count }))

  it('is that of most values, as in the numbers of the region', () => {
    // Heights from 437 to 1020 nm with a mean near 800 nm.
    const heights = bars([437e-9, 728e-9, 40], [728e-9, 1020e-9, 60])
    expect(barScale(heights, 'm').unit).toBe('nm')
    expect(barScale(bars([0.9e-6, 1.4e-6, 10]), 'm').unit).toBe('µm')
    expect(barScale(bars([0, 1, 5], [1, 2, 3]), 'a.u.')).toEqual({ factor: 1, unit: 'a.u.' })
  })

  it('has no numbers with more than four digits', () => {
    // Most values are small, and a few are far away.
    expect(barScale(bars([0, 1e-7, 10_000], [1e-7, 4e-5, 2]), 'm').unit).toBe('µm')
    // The mean of a leveled surface is zero, or what is left of it.
    expect(barScale(bars([-3e-9, 0, 50], [0, 3e-9, 50]), 'm').unit).toBe('nm')
    expect(barScale(bars([-3e-9, 1e-24, 50], [0, 3e-9, 50]), 'm').unit).toBe('nm')
    expect(barScale([], 'm')).toEqual({ factor: 1, unit: 'm' })
  })
})

describe('the marks of a plot', () => {
  const at = (x: number, y: number) => ({ x, y })

  it('breaks a line at missing samples', () => {
    expect(unbroken([at(0, 1), at(1, Number.NaN), at(2, 3), at(3, 4)])).toEqual([
      [at(0, 1)],
      [at(2, 3), at(3, 4)],
    ])
  })

  it('keeps a narrow peak of a long line', () => {
    const points = Array.from({ length: 10_000 }, (_, x) => at(x, x === 4321 ? 99 : 0))
    const drawn = drawnPoints(points, 100)
    expect(drawn.length).toBeLessThanOrEqual(404)
    expect(drawn).toContainEqual(at(4321, 99))
    expect(drawn[0]).toEqual(at(0, 0))
    expect(drawn.at(-1)).toEqual(at(9999, 0))
  })

  it('joins bars and loses no count', () => {
    const bars = Array.from({ length: 256 }, (_, from) => ({ from, to: from + 1, count: from }))
    const joined = joinBars(bars, 60)
    expect(joined.length).toBeLessThanOrEqual(60)
    expect(joined.reduce((sum, { count }) => sum + count, 0)).toBe((255 * 256) / 2)
    expect(joined.at(-1)?.to).toBe(256)
  })

  it('counts each number once, the largest one in the last bar', () => {
    const bars = barsOf([1, 2, 3, 4, 5], 2)
    expect(bars.map(({ count }) => count)).toEqual([2, 3])
    expect([bars[0]?.from, bars[1]?.to]).toEqual([1, 5])
  })
})

describe('the middle of some numbers', () => {
  // The expected numbers are those of numpy.quantile.
  it('lies between two neighbors when no number stands there', () => {
    expect(quantile([105, 233.2], 0.5)).toBeCloseTo(169.1, 12)
    const sizes = [1, 2, 4, 8, 16, 32]
    expect([0, 0.25, 0.5, 0.75, 1].map((part) => quantile(sizes, part))).toEqual([
      1, 2.5, 6, 14, 32,
    ])
  })

  it('is a number of the list for an odd count', () => {
    expect([0.25, 0.5, 0.75].map((part) => quantile([3, 5, 9, 20, 21], part))).toEqual([5, 9, 20])
    expect(quantile([7], 0.5)).toBe(7)
    expect(quantile([], 0.5)).toBeNaN()
  })
})
