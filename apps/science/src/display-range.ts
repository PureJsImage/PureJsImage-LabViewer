import type { Region, RenderSamples } from '@pji-workbench/contracts'

export const TILE_SIZE = 256

/** Most tiles read to find the contrast of one plane: 1,048,576 pixels. */
const MAX_TILES = 16
const TILES_PER_SIDE = 4
/** Most values that are sorted to find both ends. */
const MAX_SORTED_VALUES = 262_144
/** One value in this many may be darker than black, and one may be brighter than white. */
const LEFT_OUT = 1000

const MAX_BINS = 64

export interface DisplayRange {
  readonly minimum: number
  readonly maximum: number
}

/** How often each value occurs among the values that were read from a plane. */
export interface SampleHistogram {
  /** The lower edge of the first bar. Whole numbers stand in the middle of their bar. */
  readonly start: number
  readonly width: number
  readonly counts: readonly number[]
  /** Every value is a whole number, so a bar holds `width` of them. */
  readonly whole: boolean
  readonly smallest: number
  readonly largest: number
  /** Values that were read. Missing ones are not counted. */
  readonly total: number
  /** Values before the first bar and after the last one. They would squeeze all others together. */
  readonly below: number
  readonly above: number
}

export interface PlaneSample {
  readonly range: DisplayRange
  /** Left out when the plane has no value at all. */
  readonly histogram?: SampleHistogram
  /** Only a part of the plane was read. */
  readonly partial: boolean
}

/** Centered indices that spread `count` tiles over `length` of them. */
function spread(length: number, count: number): readonly number[] {
  return Array.from({ length: count }, (_, index) => Math.floor(((index + 0.5) * length) / count))
}

/**
 * The tiles that decide the contrast of a plane. They depend only on the size of the plane, never
 * on the view or on the order in which tiles arrive. Planes of up to 16 tiles are read completely.
 * They are tiles of the viewport grid, so the Worker can use them again for the picture.
 */
export function displayRangeRegions(width: number, height: number): readonly Region[] {
  const columns = Math.ceil(width / TILE_SIZE)
  const rows = Math.ceil(height / TILE_SIZE)
  const whole = columns * rows <= MAX_TILES
  const across = whole
    ? columns
    : Math.min(columns, Math.max(TILES_PER_SIDE, Math.floor(MAX_TILES / rows)))
  const down = whole ? rows : Math.min(rows, Math.floor(MAX_TILES / across))
  return spread(rows, down).flatMap((row) =>
    spread(columns, across).map((column) => ({
      x: column * TILE_SIZE,
      y: row * TILE_SIZE,
      width: Math.min(TILE_SIZE, width - column * TILE_SIZE),
      height: Math.min(TILE_SIZE, height - row * TILE_SIZE),
    })),
  )
}

/**
 * One value in a thousand may lie below the range, and one above it. A dead pixel, a hot pixel or
 * the center of a Fourier transform then cannot take the contrast away from the rest of the image.
 */
export function sampleOf(tiles: readonly RenderSamples[], partial = false): PlaneSample {
  const total = tiles.reduce((sum, values) => sum + values.length, 0)
  // An odd step does not line up with the columns of a tile.
  const step = total <= MAX_SORTED_VALUES ? 1 : Math.ceil(total / MAX_SORTED_VALUES) | 1
  const sample = new Float64Array(Math.ceil(total / step))
  let smallest = Number.POSITIVE_INFINITY
  let largest = Number.NEGATIVE_INFINITY
  let position = 0
  let sampled = 0
  let finite = 0
  let whole = true
  for (const values of tiles) {
    const fractions = values instanceof Float32Array || values instanceof Float64Array
    for (let index = 0; index < values.length; index += 1, position += 1) {
      const value = values[index] ?? Number.NaN
      if (!Number.isFinite(value)) continue
      finite += 1
      if (fractions && whole && !Number.isInteger(value)) whole = false
      if (value < smallest) smallest = value
      if (value > largest) largest = value
      if (position % step === 0) sample[sampled++] = value
    }
  }
  if (finite === 0) return { range: { minimum: 0, maximum: 1 }, partial }
  const sorted = sample.subarray(0, sampled).sort()
  const leftOut = Math.floor(sampled / LEFT_OUT)
  const lower = sorted[leftOut] ?? smallest
  const upper = sorted[sampled - 1 - leftOut] ?? largest
  // Almost all pixels have one value: show the few that differ.
  const [minimum, maximum] = lower < upper ? [lower, upper] : [smallest, largest]
  const histogram = histogramOf(
    tiles,
    { minimum, maximum },
    { minimum: smallest, maximum: largest },
    finite,
    whole,
  )
  if (maximum > minimum) return { range: { minimum, maximum }, histogram, partial }
  // One value only. Keep it at the low end of a nonempty range.
  // A unit step can round back to the same large floating-point value.
  const width = Math.max(1, Math.abs(minimum) * Number.EPSILON)
  const range = Number.isFinite(minimum + width)
    ? { minimum, maximum: minimum + width }
    : { minimum: minimum - width, maximum: minimum }
  return { range, histogram, partial }
}

/** Everything, unless a few values far from all others would take more than half of the width. */
function drawnRange(range: DisplayRange, all: DisplayRange): DisplayRange {
  const core = range.maximum - range.minimum
  const below = range.minimum - all.minimum
  const above = all.maximum - range.maximum
  if (below + above <= core) return all
  if (below > above)
    return { minimum: range.minimum, maximum: above > core ? range.maximum : all.maximum }
  return { minimum: below > core ? range.minimum : all.minimum, maximum: range.maximum }
}

function histogramOf(
  tiles: readonly RenderSamples[],
  range: DisplayRange,
  all: DisplayRange,
  total: number,
  whole: boolean,
): SampleHistogram {
  const { minimum: smallest, maximum: largest } = all
  const { minimum: first, maximum: end } = drawnRange(range, all)
  const wholeWidth = Math.max(1, Math.ceil((end - first + 1) / MAX_BINS))
  const width = whole ? wholeWidth : (end - first) / MAX_BINS
  const start = whole ? first - 0.5 : first
  // One single value, or values that are too close together to be told apart.
  if (!(width > 0) || !Number.isFinite(width) || start + width === start)
    return { start, width: 0, counts: [total], whole, smallest, largest, total, below: 0, above: 0 }
  const length = whole ? Math.ceil((end - first + 1) / width) : MAX_BINS
  const counts = new Uint32Array(length)
  const last = length - 1
  const edge = whole ? start + length * width : end
  const barsPerUnit = 1 / width
  let below = 0
  let above = 0
  for (const values of tiles) {
    for (let index = 0; index < values.length; index += 1) {
      const value = values[index] ?? Number.NaN
      // Infinity is a missing value.
      if (value > edge) {
        if (value <= largest) above += 1
      } else if (value >= first) {
        const bar = Math.min(last, ((value - start) * barsPerUnit) | 0)
        counts[bar] = (counts[bar] ?? 0) + 1
      } else if (value >= smallest) below += 1
    }
  }
  return { start, width, counts: [...counts], whole, smallest, largest, total, below, above }
}

/** Read the sample tiles of a plane. They give its contrast and its histogram. */
export async function loadPlaneSample(
  width: number,
  height: number,
  readTile: (region: Region) => Promise<RenderSamples>,
): Promise<PlaneSample> {
  const regions = displayRangeRegions(width, height)
  const results = await Promise.allSettled(regions.map((region) => readTile(region)))
  const tiles = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
  // A damaged part must not hide the rest of the file.
  const failure = results.find((result) => result.status === 'rejected')
  if (tiles.length === 0 && failure !== undefined) throw failure.reason
  const read = regions.reduce((sum, region) => sum + region.width * region.height, 0)
  return sampleOf(tiles, tiles.length < regions.length || read < width * height)
}
