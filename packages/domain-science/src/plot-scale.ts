import { type DisplayScale, displayScale } from '@pji-workbench/contracts'

/** One point of a line. */
export interface PlotPoint {
  readonly x: number
  readonly y: number
}

/** Parts of a line between missing samples. A line never crosses a gap. */
export function unbroken(points: readonly PlotPoint[]): readonly (readonly PlotPoint[])[] {
  const parts: PlotPoint[][] = []
  let open = false
  for (const point of points) {
    if (!Number.isFinite(point.y)) open = false
    else if (open) parts.at(-1)?.push(point)
    else {
      parts.push([point])
      open = true
    }
  }
  return parts
}

/** One bar of a histogram, from the lower to the upper end of its values. */
export interface PlotBar {
  readonly from: number
  readonly to: number
  readonly count: number
}

export interface PlotTicks {
  readonly step: number
  readonly values: readonly number[]
}

/**
 * Round numbers inside of a range, such as 0, 20, 40. At most about `count` of them. An axis that
 * counts things has whole numbers only.
 */
export function niceTicks(
  minimum: number,
  maximum: number,
  count: number,
  whole = false,
): PlotTicks {
  const span = maximum - minimum
  if (!(span > 0) || count < 1) return { step: 0, values: [minimum] }
  const rough = span / count
  const power = 10 ** Math.floor(Math.log10(rough))
  const nice = ([1, 2, 5, 10].find((factor) => factor * power >= rough * 0.999) ?? 10) * power
  const step = whole ? Math.max(1, nice) : nice
  const first = Math.ceil(minimum / step - 1e-9)
  const last = Math.floor(maximum / step + 1e-9)
  // One number alone does not say how long an axis is.
  if (last - first < 1 && count < 64) return niceTicks(minimum, maximum, count * 2, whole)
  return {
    step,
    values: Array.from({ length: Math.max(0, last - first + 1) }, (_value, index) => {
      const value = (first + index) * step
      return value === 0 ? 0 : value
    }),
  }
}

/** 1, 10, 100 and so on, for an axis of logarithms. The values are the exponents. */
export function decadeTicks(minimum: number, maximum: number, count: number): PlotTicks {
  const step = Math.max(1, Math.ceil((maximum - minimum) / Math.max(1, count)))
  const first = Math.ceil(minimum / step)
  const last = Math.floor(maximum / step)
  return {
    step,
    values: Array.from(
      { length: Math.max(0, last - first + 1) },
      (_value, index) => (first + index) * step || 0,
    ),
  }
}

/** The ends of some numbers. A single number gets some room at both sides. */
export function extent(values: Iterable<number>): readonly [minimum: number, maximum: number] {
  let minimum = Number.POSITIVE_INFINITY
  let maximum = Number.NEGATIVE_INFINITY
  for (const value of values) {
    // A missing sample has no place.
    if (value < minimum) minimum = value
    if (value > maximum) maximum = value
  }
  if (minimum > maximum) return [0, 1]
  if (minimum < maximum) return [minimum, maximum]
  const room = minimum === 0 ? 1 : Math.abs(minimum) * 0.05
  return [minimum - room, maximum + room]
}

/**
 * At most four points for each column of the screen: the first, the lowest, the highest and the
 * last one. A narrow peak of a long line stays visible. The points must go from left to right.
 */
export function drawnPoints(points: readonly PlotPoint[], columns: number): readonly PlotPoint[] {
  const first = points[0]
  const last = points.at(-1)
  if (first === undefined || last === undefined || points.length <= columns * 4) return points
  const span = last.x - first.x
  const drawn: PlotPoint[] = []
  let column = -1
  let group: PlotPoint[] = []
  const close = (): void => {
    const [start] = group
    const end = group.at(-1)
    if (start === undefined || end === undefined) return
    let low = start
    let high = start
    for (const point of group) {
      if (point.y < low.y) low = point
      if (point.y > high.y) high = point
    }
    drawn.push(...[...new Set([start, low, high, end])].toSorted((a, b) => a.x - b.x))
  }
  for (const point of points) {
    const at = span === 0 ? 0 : Math.floor(((point.x - first.x) / span) * columns)
    if (at !== column) {
      close()
      group = []
      column = at
    }
    group.push(point)
  }
  close()
  return drawn
}

/**
 * The unit below a histogram. It is that of the mean, as in the Measure tab, and not of the largest
 * value: 437 to 1020 nm stays in nm. Numbers with more than four digits take the next unit.
 */
export function barScale(bars: readonly PlotBar[], unit: string): DisplayScale {
  let largest = 0
  let sum = 0
  let total = 0
  for (const { count, from, to } of bars) {
    largest = Math.max(largest, Math.abs(from), Math.abs(to))
    sum += ((from + to) / 2) * count
    total += count
  }
  const scale = displayScale(unit, total === 0 ? 0 : sum / total)
  const highest = largest * scale.factor
  // The mean of a leveled surface is about zero and says nothing about a unit.
  return highest >= 1 && highest < 10_000 ? scale : displayScale(unit, largest)
}

/** Joins neighbors until there are at most `maximum` bars. No count is lost. */
export function joinBars(bars: readonly PlotBar[], maximum: number): readonly PlotBar[] {
  const size = Math.ceil(bars.length / Math.max(1, maximum))
  if (size <= 1) return bars
  return Array.from({ length: Math.ceil(bars.length / size) }, (_value, index) => {
    const group = bars.slice(index * size, (index + 1) * size)
    return {
      from: group[0]?.from ?? 0,
      to: group.at(-1)?.to ?? 0,
      count: group.reduce((total, { count }) => total + count, 0),
    }
  })
}

/** A histogram of some numbers in bars of the same width. */
export function barsOf(values: readonly number[], bars: number): readonly PlotBar[] {
  const [minimum, maximum] = extent(values)
  const width = (maximum - minimum) / bars
  const counts = new Array<number>(bars).fill(0)
  for (const value of values) {
    const index = Math.min(bars - 1, Math.floor((value - minimum) / width))
    counts[index] = (counts[index] ?? 0) + 1
  }
  return counts.map((count, index) => ({
    from: minimum + index * width,
    to: minimum + (index + 1) * width,
    count,
  }))
}

/**
 * The value below which a part of some sorted numbers lies, by linear interpolation between two
 * neighbors. The median of an even count is the mean of the two in the middle.
 */
export function quantile(sorted: readonly number[], fraction: number): number {
  const place = (sorted.length - 1) * fraction
  const below = sorted[Math.floor(place)] ?? Number.NaN
  const above = sorted[Math.ceil(place)] ?? Number.NaN
  return below + (above - below) * (place - Math.floor(place))
}
