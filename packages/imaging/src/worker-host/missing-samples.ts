import type { MissingSamples } from '@pji-workbench/contracts'
import type { NormalizedScientificDatasetDescriptor } from 'purejsimage/scientific'

type Marker = number | string

// A marker that is not finite travels as text, because the contracts are JSON.
const portable = (marker: Marker): Marker =>
  typeof marker === 'number' && !Number.isFinite(marker) ? String(marker) : marker
const portablePair = ([low, high]: readonly [Marker, Marker]): readonly [Marker, Marker] => [
  portable(low),
  portable(high),
]

/** Every rule of a descriptor for missing samples, or nothing when it has none. */
export function missingSamples(
  descriptor: NormalizedScientificDatasetDescriptor,
): MissingSamples | undefined {
  const { noDataValue, otherNoDataValues = [], noDataRange, validRange } = descriptor
  const place = descriptor.spatialReference?.noData
  const values = [noDataValue, place?.kind === 'scalar' ? place.value : undefined]
    .concat(otherNoDataValues)
    .filter((marker) => marker !== undefined && String(marker).trim() !== '')
    .map((marker) => portable(marker as Marker))
  const missing: MissingSamples = {
    ...(values.length === 0 ? {} : { values: [...new Set(values)] }),
    ...(place?.kind === 'components' ? { componentValues: place.values.map(portable) } : {}),
    ...(noDataRange === undefined ? {} : { range: portablePair(noDataRange) }),
    ...(validRange === undefined ? {} : { validRange: portablePair(validRange) }),
  }
  return Object.keys(missing).length === 0 ? undefined : missing
}

/** A test for the stored samples of one component. */
export function missingTest(
  descriptor: NormalizedScientificDatasetDescriptor,
  component: number,
): (value: number) => boolean {
  const missing = missingSamples(descriptor)
  if (missing === undefined) return Number.isNaN
  // A decimal marker compares at the precision of the stored samples.
  const stored = (marker: Marker): number =>
    descriptor.sampleType === 'float32' ? Math.fround(Number(marker)) : Number(marker)
  const own = missing.componentValues?.[component]
  const markers = new Set(
    [...(missing.values ?? []), ...(own === undefined ? [] : [own])].map(stored),
  )
  const [low, high] = (missing.range ?? [Infinity, -Infinity]).map(stored) as [number, number]
  const [minimum, maximum] = (missing.validRange ?? [-Infinity, Infinity]).map(stored) as [
    number,
    number,
  ]
  return (value) =>
    Number.isNaN(value) ||
    markers.has(value) ||
    (value >= low && value <= high) ||
    value < minimum ||
    value > maximum
}
