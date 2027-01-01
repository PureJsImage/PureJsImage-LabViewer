import type { NormalizedScientificDatasetDescriptor } from 'purejsimage/scientific'

/** Remove every marker for missing samples, for a result that has samples of its own. */
export function withoutMissingMarkers(
  descriptor: NormalizedScientificDatasetDescriptor,
): Omit<
  NormalizedScientificDatasetDescriptor,
  'noDataValue' | 'noDataRange' | 'otherNoDataValues' | 'validRange'
> {
  const {
    noDataValue: _value,
    noDataRange: _range,
    otherNoDataValues: _others,
    validRange: _valid,
    spatialReference,
    levels,
    ...rest
  } = descriptor
  const clear = (reference: NonNullable<typeof spatialReference>) => {
    const { noData: _noData, ...place } = reference
    return place
  }
  return {
    ...rest,
    levels: levels.map((level) =>
      level.spatialReference === undefined
        ? level
        : { ...level, spatialReference: clear(level.spatialReference) },
    ),
    ...(spatialReference === undefined ? {} : { spatialReference: clear(spatialReference) }),
  }
}

/** A test for the samples of one component that the source marks as missing. */
export function missingSample(
  descriptor: NormalizedScientificDatasetDescriptor,
  component: number,
): ((value: number) => boolean) | undefined {
  const { noDataValue, noDataRange, otherNoDataValues, validRange, sampleType } = descriptor
  const noData = descriptor.spatialReference?.noData
  const place = noData?.kind === 'components' ? noData.values[component] : noData?.value
  // A decimal marker compares at the precision of the stored samples.
  const stored = (marker: number | string): number =>
    sampleType === 'float32' ? Math.fround(Number(marker)) : Number(marker)
  const single = [noDataValue, place, ...(otherNoDataValues ?? [])]
    .filter((marker) => marker !== undefined && String(marker).trim() !== '')
    .map((marker) => stored(marker as number | string))
  if (!noDataRange && !validRange && single.length === 0) return undefined
  const markers = new Set(single)
  const [low, high] = validRange ? validRange.map(stored) : [-Infinity, Infinity]
  const [from, to] = noDataRange ? noDataRange.map(stored) : [Infinity, -Infinity]
  return (value) =>
    markers.has(value) ||
    value < (low ?? -Infinity) ||
    value > (high ?? Infinity) ||
    (value >= (from ?? Infinity) && value <= (to ?? -Infinity))
}
