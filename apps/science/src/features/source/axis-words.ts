import {
  type AxisDescriptor,
  formatAxisValue,
  formatCount,
  quantityOf,
  type SpectralQuantity,
} from '@pji-workbench/contracts'

/** One and many of what a spectral axis measures. */
export const QUANTITY_WORDS: Readonly<
  Record<SpectralQuantity, readonly [one: string, many: string]>
> = {
  frequency: ['frequency', 'frequencies'],
  wavelength: ['wavelength', 'wavelengths'],
  wavenumber: ['wavenumber', 'wavenumbers'],
  energy: ['energy', 'energies'],
  velocity: ['velocity', 'velocities'],
  voltage: ['voltage', 'voltages'],
  channel: ['channel', 'channels'],
}

/** What the codes of FITS files stand for. They say it also when the file gives no unit. */
const FITS_CODES: Readonly<Record<string, string>> = {
  AWAV: 'Wavelength',
  ENER: 'Energy',
  FREQ: 'Frequency',
  VELO: 'Velocity',
  VOPT: 'Velocity',
  VRAD: 'Velocity',
  WAVE: 'Wavelength',
  WAVN: 'Wavenumber',
}

const capital = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`

/** The name of an axis for a person. */
export function axisName({ id, name: given }: Pick<AxisDescriptor, 'id' | 'name'>): string {
  const name = given?.trim() || id
  const code = /^([A-Z]{4})(?![A-Za-z])/u.exec(name)?.[1]
  const known = code === undefined ? undefined : FITS_CODES[code]
  if (known !== undefined) return known
  // FITS says LINEAR for an axis that it does not name.
  if (name === 'LINEAR') return capital(id)
  // Short names of a direction, such as qx, are written as the file writes them.
  if (/^[a-z]_?[xyz]$/iu.test(name)) return name
  return capital(name.replace(/[-_]+/gu, ' ').replace(/([a-z])(\d+)$/u, '$1 $2'))
}

/** What the buttons beside a plane are called: "Frequency before" and "Next frequency". */
export function stepNames(axis: AxisDescriptor): Readonly<{ before: string; next: string }> {
  if (quantityOf(axis) === undefined) return { before: 'Plane before', next: 'Next plane' }
  const name = axisName(axis)
  const inside = /^[A-Z][a-z]+$/u.test(name) ? name.toLowerCase() : name
  return { before: `${name} before`, next: `Next ${inside}` }
}

/** Where a sample lies on its axis. */
interface AxisPlace {
  readonly value: number
  /** The distance to the next sample, for the number of digits. */
  readonly step: number
  readonly unit: string
  /** The largest coordinate of the axis. It gives all of them one prefix. */
  readonly largest: number
}

/** "349.45368 GHz" */
export function axisPlaceText({ largest, step, unit, value }: AxisPlace): string {
  return formatAxisValue(value, step, unit, largest)
}

function axisPlace(axis: AxisDescriptor, index: number): AxisPlace | undefined {
  const { coordinates, length, unit = '' } = axis
  if (coordinates.type === 'linear') {
    const { origin, step } = coordinates
    const largest = Math.max(Math.abs(origin), Math.abs(origin + (length - 1) * step))
    // Steps of one from zero without a unit only count the planes.
    if (unit === '' && step === 1 && origin === 0) return undefined
    return { value: origin + index * step, step, unit, largest }
  }
  return coordinates.type === 'lookup' ? placeInList(coordinates.values, index, unit) : undefined
}

/** A place in a list of coordinates. The steps can be uneven. */
export function placeInList(
  values: ArrayLike<number>,
  index: number,
  unit: string,
): AxisPlace | undefined {
  const value = values[index]
  if (value === undefined || !Number.isFinite(value)) return undefined
  const distances = [values[index - 1], values[index + 1]].flatMap((other) =>
    other === undefined || !Number.isFinite(other) || other === value
      ? []
      : [Math.abs(other - value)],
  )
  let largest = 0
  for (let at = 0; at < values.length; at += 1) {
    const size = Math.abs(values[at] ?? 0)
    if (Number.isFinite(size) && size > largest) largest = size
  }
  return { value, step: distances.length === 0 ? 0 : Math.min(...distances), unit, largest }
}

/** The coordinate or the label of a plane, or nothing when the planes are only counted. */
function planePlace(axis: AxisDescriptor, index: number): string | undefined {
  if (axis.coordinates.type === 'labels') return axis.coordinates.values[index]
  const place = axisPlace(axis, index)
  return place && axisPlaceText(place)
}

/**
 * "10 of 131, 349.45368 GHz". Planes count from 1. `place` stands in for an axis that is too long
 * for its description to have all coordinates.
 */
export function planeText(
  axis: AxisDescriptor,
  index: number,
  count = axis.length,
  place?: string,
): string {
  const number = `${formatCount(index + 1)} of ${formatCount(count)}`
  const at = planePlace(axis, index) ?? place
  return at ? `${number}, ${at}` : number
}
