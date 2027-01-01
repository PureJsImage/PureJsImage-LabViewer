import { formatArea, formatValue } from '@pji-workbench/contracts'

// Operations name their outputs and columns for programs: `heightHistogram`, `pixelArea`. Files that
// a person saves keep these names. The screen shows words.

const WORDS: Readonly<Record<string, string>> = {
  areaFraction: 'Covered area',
  azimuthalMeanMagnitude: 'Mean magnitude',
  binMinimum: 'Value',
  boundingBoxHeight: 'Box height',
  boundingBoxWidth: 'Box width',
  boundingBoxX: 'Box x',
  boundingBoxY: 'Box y',
  boundingHeight: 'Box height',
  boundingWidth: 'Box width',
  boundingX: 'Box x',
  boundingY: 'Box y',
  centroidX: 'Center x',
  centroidY: 'Center y',
  count: 'Samples',
  dSpacing: 'd-spacing',
  distribution: 'Size distribution',
  edge: 'Touches the edge',
  equivalentCircularDiameter: 'Equivalent diameter',
  finiteCount: 'Samples',
  frame: 'Plane',
  integratedIntensity: 'Sum of values',
  intensityMaximum: 'Maximum',
  intensityMean: 'Mean',
  intensityMinimum: 'Minimum',
  intensityStandardDeviation: 'Standard deviation',
  invalidCount: 'Missing or not finite',
  invalidInputSamples: 'Missing or not finite',
  label: 'Number',
  majorAxisLength: 'Major axis',
  minorAxisLength: 'Minor axis',
  offsetX: 'Moved right',
  offsetY: 'Moved down',
  orientationRadians: 'Orientation',
  physicalArea: 'Area',
  physicalAspectRatio: 'Aspect ratio in space',
  physicalCentroidX: 'Center x',
  physicalCentroidY: 'Center y',
  physicalEquivalentCircularDiameter: 'Equivalent diameter',
  physicalMajorAxisLength: 'Major axis',
  physicalMinorAxisLength: 'Minor axis',
  physicalOrientationRadians: 'Orientation in space',
  pixelArea: 'Area',
  pixelCount: 'Pixels',
  pixelEquivalentCircularDiameter: 'Equivalent diameter',
  pixelMajorAxis: 'Major axis',
  pixelMinorAxis: 'Minor axis',
  pixelOrientationRadians: 'Orientation',
  pixelPerimeter: 'Perimeter',
  populationStandardDeviation: 'Standard deviation (divided by the number of samples)',
  profile: 'Line profile',
  radialMeanMagnitude: 'Mean magnitude',
  x: 'x',
  y: 'y',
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
  if (unit === undefined || unit === 'dataset value') return undefined
  return unit === 'degrees' ? '°' : unit.replace(/^pixel/u, 'px')
}

/** "Area (px²)", for the head of a column and the axis of a plot. */
export function resultTitle(name: string, unit: string | undefined): string {
  const shown = resultUnit(unit)
  return shown === undefined ? resultWord(name) : `${resultWord(name)} (${shown})`
}

/** "6.23 nm", or "70.95 nm²" for an area in m². */
export function resultNumber(value: number, unit: string | undefined): string {
  const shown = resultUnit(unit)
  const side = /^([^\s·/]+)²$/u.exec(shown ?? '')?.[1]
  return side === undefined ? formatValue(value, shown) : formatArea(value, side)
}
