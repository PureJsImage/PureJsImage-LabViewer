import { formatValue } from '@pji-workbench/contracts'

// Operations name their outputs and columns for programs: `heightHistogram`, `pixelArea`. Files that
// a person saves keep these names. The screen shows words.

const WORDS: Readonly<Record<string, string>> = {
  binMinimum: 'Value',
  dSpacing: 'd-spacing',
  distribution: 'Size distribution',
  equivalentCircularDiameter: 'Equivalent diameter',
  finiteCount: 'Samples',
  invalidCount: 'Missing samples',
  invalidInputSamples: 'Missing samples',
  orientationRadians: 'Orientation',
  physicalArea: 'Area',
  physicalAspectRatio: 'Aspect ratio in space',
  physicalCentroidX: 'Centroid x',
  physicalCentroidY: 'Centroid y',
  physicalEquivalentCircularDiameter: 'Equivalent diameter',
  physicalMajorAxisLength: 'Major axis length',
  physicalMinorAxisLength: 'Minor axis length',
  physicalOrientationRadians: 'Orientation in space',
  pixelArea: 'Area',
  pixelCount: 'Pixels',
  populationStandardDeviation: 'Standard deviation',
  profile: 'Line profile',
}
// Names of the field that are right as they are.
const SYMBOLS = new Set(['Ra', 'Rq', 'Rz'])

/** `boundingBoxWidth` becomes "Bounding box width". */
export function resultWord(name: string): string {
  if (SYMBOLS.has(name)) return name
  const known = WORDS[name]
  if (known !== undefined) return known
  const words = name.replace(/([a-z0-9])([A-Z])/gu, '$1 $2').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Operations write "pixel²" and say "dataset value" when the file gives no unit. */
export function resultUnit(unit: string | undefined): string | undefined {
  return unit === undefined || unit === 'dataset value' ? undefined : unit.replace(/^pixel/u, 'px')
}

/** "Area (px²)", for the head of a column and the axis of a plot. */
export function resultTitle(name: string, unit: string | undefined): string {
  const shown = resultUnit(unit)
  return shown === undefined ? resultWord(name) : `${resultWord(name)} (${shown})`
}

/** "6.23 nm" */
export function resultNumber(value: number, unit: string | undefined): string {
  return formatValue(value, resultUnit(unit))
}
