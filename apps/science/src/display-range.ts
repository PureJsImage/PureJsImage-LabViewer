import type { Region, RenderSamples } from '@pji-workbench/contracts'

export const TILE_SIZE = 256

/** Most tiles read to find the contrast of one plane: 1,048,576 pixels. */
const MAX_TILES = 16
const TILES_PER_SIDE = 4
/** Most values that are sorted to find the upper end. */
const MAX_SORTED_VALUES = 262_144

export interface DisplayRange {
  readonly minimum: number
  readonly maximum: number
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
 * From the smallest value to the value that one in a thousand exceeds. A single hot pixel or the
 * center of a Fourier transform then cannot turn the rest of the image black.
 */
export function displayRangeOf(tiles: readonly RenderSamples[]): DisplayRange {
  const total = tiles.reduce((sum, values) => sum + values.length, 0)
  // An odd step does not line up with the columns of a tile.
  const step = total <= MAX_SORTED_VALUES ? 1 : Math.ceil(total / MAX_SORTED_VALUES) | 1
  const sample = new Float64Array(Math.ceil(total / step))
  let minimum = Number.POSITIVE_INFINITY
  let largest = Number.NEGATIVE_INFINITY
  let position = 0
  let sampled = 0
  for (const values of tiles) {
    for (let index = 0; index < values.length; index += 1, position += 1) {
      const value = values[index] ?? Number.NaN
      if (!Number.isFinite(value)) continue
      if (value < minimum) minimum = value
      if (value > largest) largest = value
      if (position % step === 0) sample[sampled++] = value
    }
  }
  if (largest < minimum) return { minimum: 0, maximum: 1 }
  const sorted = sample.subarray(0, sampled).sort()
  const upper = sorted[Math.floor(0.999 * (sorted.length - 1))] ?? largest
  const maximum = upper > minimum ? upper : largest
  if (maximum > minimum) return { minimum, maximum }
  // One value only. Keep it at the low end of a nonempty range.
  // A unit step can round back to the same large floating-point value.
  const width = Math.max(1, Math.abs(minimum) * Number.EPSILON)
  return Number.isFinite(minimum + width)
    ? { minimum, maximum: minimum + width }
    : { minimum: minimum - width, maximum: minimum }
}

/** Read the sample tiles of a plane and find its contrast. */
export async function loadDisplayRange(
  width: number,
  height: number,
  readTile: (region: Region) => Promise<RenderSamples>,
): Promise<DisplayRange> {
  const results = await Promise.allSettled(
    displayRangeRegions(width, height).map((region) => readTile(region)),
  )
  const tiles = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
  // A damaged part must not hide the rest of the file.
  const failure = results.find((result) => result.status === 'rejected')
  if (tiles.length === 0 && failure !== undefined) throw failure.reason
  return displayRangeOf(tiles)
}
