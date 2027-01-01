import { formatTicks, formatValue, type SeriesPreview } from '@pji-workbench/contracts'
import { axisPlaceText, placeInList } from './axis-words.js'

interface Tick {
  /** 0 at the left or the bottom, 1 at the right or the top. */
  readonly at: number
  readonly text: string
}

/** Where a page of a spectrum is drawn, and the numbers beside it. */
export interface SpectrumScale {
  /** From 0 at the left to 1 at the right, in the order of the samples where that is possible. */
  readonly places: Float64Array
  readonly across: readonly Tick[]
  readonly up: readonly Tick[]
  /** The unit of the numbers in `up`, with its prefix. */
  readonly unit: string
  /** The height of a value, from 0 at the bottom to 1 at the top. */
  readonly height: (value: number) => number
  /** A value with the prefix of the axis. */
  readonly valueText: (value: number | undefined) => string
  /** The coordinate of a sample of this page, or nothing when the samples are only counted. */
  readonly placeText: (index: number) => string | undefined
}

const ACROSS = [0, 0.25, 0.5, 0.75, 1] as const

function ends(...lists: readonly (Float64Array | undefined)[]): readonly [number, number] {
  let low = Infinity
  let high = -Infinity
  for (const list of lists)
    for (const value of list ?? [])
      if (Number.isFinite(value)) {
        if (value < low) low = value
        if (value > high) high = value
      }
  return [low, high]
}

/** The ends of the axis of values. Zero is on it when the values fill at least half of the way. */
function valueEnds(low: number, high: number): readonly [number, number] {
  if (low > high) return [0, 1]
  if (low === 0 && high === 0) return [0, 1]
  const flat = low === high
  if (low >= 0 && (flat || high - low >= high / 2)) return [0, high * 1.08]
  if (high <= 0 && (flat || high - low >= -low / 2)) return [low * 1.08, 0]
  const space = (high - low) * 0.08
  return [low - space, high + space]
}

/** 1, 2 or 5 times a power of ten, at least as large as `size`. */
function roundStep(size: number): number {
  const power = 10 ** Math.floor(Math.log10(size))
  return power * ([1, 2, 5].find((digit) => digit * power >= size * 0.999) ?? 10)
}

/** Samples without coordinates have their own number as coordinate. */
function onlyCounted({ x, xUnit }: SeriesPreview, start: number): boolean {
  return xUnit === '' && x[0] === start && x[x.length - 1] === start + x.length - 1
}

export function spectrumScale(
  preview: SeriesPreview,
  kept: SeriesPreview | undefined,
  start: number,
): SpectrumScale {
  const { x, xUnit, yUnit } = preview
  const counted = onlyCounted(preview, start)
  const [least, most] = ends(x)
  const first = x[0] ?? Number.NaN
  const last = x[x.length - 1] ?? Number.NaN
  // Planes stay in their order, also when their coordinates fall.
  const falling = first > last && first === most && last === least
  const left = falling ? most : least
  const right = falling ? least : most
  const width = most - least
  const places = x.map((value) => (width === 0 ? 0.5 : Math.abs(value - left) / width))

  const [low, high] = ends(preview.y, kept?.y)
  const [bottom, top] = valueEnds(low, high)
  const step = roundStep((top - bottom) / 3)
  const marks: number[] = []
  for (let number = Math.ceil(bottom / step - 1e-9); number * step <= top; number += 1)
    marks.push(number * step)
  const up = formatTicks(marks, step, yUnit)
  const largest = Math.max(...marks.map(Math.abs))

  const placeText = (index: number): string | undefined => {
    if (counted) return undefined
    const place = placeInList(x, index, xUnit)
    return place === undefined ? undefined : axisPlaceText(place)
  }
  return {
    places,
    across: counted ? countedTicks(start, x.length) : ticksAcross(left, right, xUnit),
    up: marks.map((value, index) => ({
      at: (value - bottom) / (top - bottom),
      text: up.texts[index] ?? '',
    })),
    unit: up.suffix.trim(),
    height: (value) => (value - bottom) / (top - bottom),
    valueText: (value) =>
      value === undefined || !Number.isFinite(value)
        ? 'No data'
        : formatValue(value, yUnit, largest),
    placeText,
  }
}

function ticksAcross(left: number, right: number, unit: string): readonly Tick[] {
  if (!Number.isFinite(left)) return []
  if (left === right) {
    const { suffix, texts } = formatTicks([left], left, unit)
    return [{ at: 0.5, text: `${texts[0]}${suffix}` }]
  }
  const values = ACROSS.map((at) => left + at * (right - left))
  const { suffix, texts } = formatTicks(values, (right - left) / 4, unit)
  return ACROSS.map((at, index) => ({
    at,
    text: `${texts[index]}${index === ACROSS.length - 1 ? suffix : ''}`,
  }))
}

/** Samples count from 1, as planes do. */
function countedTicks(start: number, count: number): readonly Tick[] {
  if (count === 0) return []
  if (count === 1) return [{ at: 0.5, text: String(start + 1) }]
  const samples = new Set(ACROSS.map((at) => Math.round(at * (count - 1))))
  const { texts } = formatTicks(
    [...samples].map((sample) => start + sample + 1),
    1,
  )
  return [...samples].map((sample, index) => ({
    at: sample / (count - 1),
    text: texts[index] ?? '',
  }))
}
