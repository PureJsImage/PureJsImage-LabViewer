import type { AnalysisExecutionResponse } from '@pji-workbench/contracts'
import { formatCount, formatRange, formatValue, isRecord } from '@pji-workbench/contracts'
import type { ShapeFact } from './region-shape.js'

/** What the samples of a region say, with all digits. A point is one sample. */
export interface RegionValue {
  readonly samples: number
  readonly missing: number
  /** The mean, or the one sample of a point. Nothing when every sample is missing. */
  readonly value?: number
  readonly minimum?: number
  readonly maximum?: number
  readonly deviation?: number
}

export type RegionReading =
  | Readonly<{ state: 'reading' }>
  /** Waits for a person, because the region is very large. */
  | Readonly<{ state: 'large'; pixels: number }>
  | Readonly<{ state: 'cancelled' }>
  | Readonly<{ state: 'failed'; message: string }>
  | Readonly<{ state: 'ready'; value: RegionValue }>

/** Above this a region is measured only when a person says so. */
export const LARGE_REGION_PIXELS = 16_000_000

function scalar(results: Readonly<Record<string, unknown>>, name: string): number | undefined {
  const entry = results[name]
  const value = isRecord(entry) ? entry['preview'] : undefined
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** Reads the answer of the statistics operation. */
export function regionValue({ outputs }: AnalysisExecutionResponse): RegionValue {
  const output = outputs.find(({ name }) => name === 'statistics')
  const results = output?.kind === 'result' ? output.summary['preview'] : undefined
  if (!isRecord(results)) throw new Error('The Worker gave no numbers for this region.')
  const samples = scalar(results, 'finiteCount')
  const missing = scalar(results, 'invalidCount')
  if (samples === undefined || missing === undefined)
    throw new Error('The Worker gave no numbers for this region.')
  if (samples === 0) return { samples, missing }
  const value = scalar(results, 'mean')
  const minimum = scalar(results, 'minimum')
  const maximum = scalar(results, 'maximum')
  const deviation = scalar(results, 'populationStandardDeviation')
  return {
    samples,
    missing,
    ...(value === undefined ? {} : { value }),
    ...(minimum === undefined ? {} : { minimum }),
    ...(maximum === undefined ? {} : { maximum }),
    ...(deviation === undefined ? {} : { deviation }),
  }
}

/** The Worker counts the samples that a file marks as missing together with infinite ones. */
export const NO_NUMBER = 'missing or not finite'

/** All pixels inside of a region, with and without a number. */
export function countedPixels({ samples, missing }: RegionValue): number {
  return samples + missing
}

export function samplesText({ samples, missing }: RegionValue): string {
  return missing === 0
    ? `${formatCount(samples)}, none missing`
    : `${formatCount(samples)}, ${formatCount(missing)} ${NO_NUMBER}`
}

export function noNumberText({ missing }: RegionValue): string {
  return missing === 1
    ? `No valid number here. The sample is ${NO_NUMBER}.`
    : `No valid number here. All ${formatCount(missing)} samples are ${NO_NUMBER}.`
}

/** The lines below the main number of an area. */
export function valueFacts(value: RegionValue, unit: string | undefined): readonly ShapeFact[] {
  const { minimum, maximum, deviation } = value
  return [
    ...(minimum === undefined || maximum === undefined
      ? []
      : [{ label: 'Minimum to maximum', value: formatRange(minimum, maximum, unit) }]),
    ...(deviation === undefined
      ? []
      : [
          {
            label: 'Standard deviation',
            value: formatValue(deviation, unit),
            detail: 'divided by the number of samples',
          },
        ]),
    { label: 'Samples', value: samplesText(value) },
  ]
}

/** The count in the file behind a value, when the file stores counts with a scale. */
export function storedCountFact(
  value: number | undefined,
  counts: Readonly<{ scale: number; offset: number }> | undefined,
  name: 'Mean' | 'Value',
): ShapeFact | undefined {
  if (value === undefined || counts === undefined) return undefined
  const { scale, offset } = counts
  const stored = (value - offset) / scale
  const whole = Math.round(stored)
  const isWhole = Math.abs(stored - whole) <= 1e-6 * Math.max(1, Math.abs(whole))
  return {
    label: name === 'Mean' ? 'Mean of the stored counts' : 'Stored count',
    value: isWhole ? formatCount(whole) : formatValue(stored),
  }
}
