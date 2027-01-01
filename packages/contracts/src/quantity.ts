/**
 * Numbers and units as the Lab shows them. No locale of the computer is used.
 * Exports keep full digits and do not use this module.
 */

/** Say this once where values have no unit. The functions then return the bare number. */
export const NO_UNIT_TEXT = 'no unit in the file'

const THIN_SPACE = '\u2009'
const MINUS = '\u2212'
const SIGNIFICANT_DIGITS = 4

const PREFIX_EXPONENTS: Readonly<Record<string, number>> = {
  f: -15,
  p: -12,
  n: -9,
  µ: -6,
  μ: -6,
  u: -6,
  m: -3,
  '': 0,
  k: 3,
  M: 6,
  G: 9,
  T: 12,
  P: 15,
}
const PREFIX_SYMBOLS: Readonly<Record<number, string>> = {
  [-15]: 'f',
  [-12]: 'p',
  [-9]: 'n',
  [-6]: 'µ',
  [-3]: 'm',
  0: '',
  3: 'k',
  6: 'M',
  9: 'G',
  12: 'T',
  15: 'P',
}
const PREFIXED_UNIT = /^([fpnµμumkMGTP]?)(m|Hz|V|A|s|eV|Pa|N)$/
/** Units of an angle, as degrees per unit. */
const ANGLE_UNITS: Readonly<Record<string, number>> = {
  deg: 1,
  degree: 1,
  degrees: 1,
  // The names of the CF conventions, which GRIB and netCDF files use.
  degrees_east: 1,
  degrees_north: 1,
  '°': 1,
  arcmin: 1 / 60,
  '′': 1 / 60,
  arcsec: 1 / 3600,
  '″': 1 / 3600,
}

interface PrefixedUnit {
  readonly base: string
  readonly exponent: number
}

/** How numbers of one unit are scaled, and what is written after them. */
interface Scale {
  apply(value: number): number
  readonly suffix: string
}

function parsePrefixed(unit: string): PrefixedUnit | undefined {
  // Centimetres are read, but never chosen for the screen.
  if (unit === 'cm') return { base: 'm', exponent: -2 }
  const match = PREFIXED_UNIT.exec(unit)
  const base = match?.[2]
  const exponent = PREFIX_EXPONENTS[match?.[1] ?? '']
  return base === undefined || exponent === undefined ? undefined : { base, exponent }
}

function shift(value: number, exponent: number): number {
  return exponent >= 0 ? value * 10 ** exponent : value / 10 ** -exponent
}

function decimalExponent(value: number, digits = SIGNIFICANT_DIGITS): number {
  return Number(value.toExponential(digits - 1).split('e')[1])
}

function suffixFor(unit: string): string {
  if (unit === '') return ''
  return unit === '°' || unit === '′' || unit === '″' ? unit : ` ${unit}`
}

/** Thin spaces from 10 000 on, and a true minus sign. Takes a plain decimal string. */
function typeset(plain: string): string {
  const negative = plain.startsWith('-')
  const [whole = '', fraction] = (negative ? plain.slice(1) : plain).split('.')
  const grouped = whole.length > 4 ? whole.replace(/\B(?=(\d{3})+$)/g, THIN_SPACE) : whole
  // A value that rounds to zero has no sign.
  const sign = negative && /[1-9]/.test(plain) ? MINUS : ''
  return `${sign}${grouped}${fraction === undefined ? '' : `.${fraction}`}`
}

/** "1.35e-7" becomes "1.35 × 10⁻⁷". */
function typesetPower(text: string): string {
  const [mantissa = '', exponent = ''] = text.split('e')
  const raised = String(Number(exponent)).replace(/[-\d]/g, (c) =>
    c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'.charAt(Number(c)),
  )
  return `${typeset(mantissa)} × 10${raised}`
}

function scientific(value: number, digits = SIGNIFICANT_DIGITS): string {
  return typesetPower(value.toExponential(digits - 1))
}

function nonFinite(value: number): string {
  if (Number.isNaN(value)) return 'not a number'
  return value > 0 ? 'infinity' : `${MINUS}infinity`
}

function isWhole(value: number): boolean {
  // The tolerance only covers the rounding of a change of prefix.
  return Math.abs(value - Math.round(value)) <= Math.abs(value) * 1e-12
}

/**
 * A finite or non-finite number without a unit, with 4 significant digits if nothing else is given.
 * Digits before the decimal point are never rounded away, so 65 535 stays 65 535.
 */
function plainNumber(value: number, digits = SIGNIFICANT_DIGITS): string {
  if (!Number.isFinite(value)) return nonFinite(value)
  if (value === 0) return '0'
  const exponent = decimalExponent(value, digits)
  if (exponent < -4 || exponent >= 7) return scientific(value, digits)
  if (isWhole(value) || exponent >= digits) return typeset(value.toFixed(0))
  const rounded = Number(value.toExponential(digits - 1))
  return typeset(rounded.toFixed(Math.max(0, digits - 1 - exponent)))
}

/** All digits of a number. Two numbers that differ never have the same text. */
export function formatExact(value: number): string {
  if (!Number.isFinite(value)) return nonFinite(value)
  const text = String(value)
  return text.includes('e') ? typesetPower(text) : typeset(text)
}

const MOST_DIGITS = 7

/** The digits that tell the two ends of a range apart: 4 if they are enough, and at most 7. */
export function rangeDigits(from: number, to: number): number {
  if (from === to) return SIGNIFICANT_DIGITS
  let digits = SIGNIFICANT_DIGITS
  while (digits < MOST_DIGITS && from.toPrecision(digits) === to.toPrecision(digits)) digits += 1
  return digits
}

/**
 * The prefix that puts `reference` from 1 to below 1000. `power` is 2 for areas.
 * Returns undefined when no prefix in `minimum`..15 fits, so the base unit is used.
 */
function prefixExponent(
  reference: number,
  input: number,
  power: 1 | 2,
  minimum: number,
): number | undefined {
  const step = 3 * power
  const magnitude = decimalExponent(reference) + input * power
  let exponent = Math.floor(magnitude / step) * 3
  const rounded = Number(
    shift(reference, (input - exponent) * power).toExponential(SIGNIFICANT_DIGITS - 1),
  )
  if (Math.abs(rounded) >= 10 ** step) exponent += 3
  // Areas keep the smallest prefix for values a little below it.
  if (power === 2 && exponent < minimum && magnitude >= minimum * 2 - 3) exponent = minimum
  return exponent < minimum || exponent > 15 ? undefined : exponent
}

/** One scale for all numbers of a line. `reference` picks the prefix. */
function scaleFor(unit: string, reference: number): Scale {
  const parsed = parsePrefixed(unit)
  if (parsed === undefined || !Number.isFinite(reference) || reference === 0) {
    return { apply: (value) => value, suffix: suffixFor(unit) }
  }
  const chosen = prefixExponent(reference, parsed.exponent, 1, -15)
  const exponent = chosen ?? 0
  const prefix = PREFIX_SYMBOLS[exponent] ?? ''
  return {
    apply: (value) => shift(value, parsed.exponent - exponent),
    suffix: ` ${prefix}${parsed.base}`,
  }
}

function largestMagnitude(values: readonly number[]): number {
  return values.reduce(
    (largest, value) => (Number.isFinite(value) ? Math.max(largest, Math.abs(value)) : largest),
    0,
  )
}

/** Trailing zeros are left out: "30′", "0.025″". */
function trimZeros(text: string): string {
  return text.replace(/(\.\d*?)0+(?=$| ×)/, '$1').replace(/\.(?=$| ×)/, '')
}

/** An angle given in degrees, arc minutes or arc seconds. */
export function formatAngle(value: number, unit = 'deg'): string {
  const factor = ANGLE_UNITS[unit]
  if (factor === undefined) return formatValue(value, unit)
  if (!Number.isFinite(value)) return nonFinite(value)
  const degrees = value * factor
  if (degrees === 0) return '0°'
  const seconds = Math.abs(degrees) * 3600
  const minutes = Math.abs(degrees) * 60
  const below = (amount: number) => Number(amount.toExponential(SIGNIFICANT_DIGITS - 1)) < 60
  if (below(seconds)) return `${trimZeros(plainNumber(degrees * 3600))}″`
  if (below(minutes)) return `${trimZeros(plainNumber(degrees * 60))}′`
  return `${trimZeros(plainNumber(degrees))}°`
}

/**
 * One value with its unit. Units that take a prefix get one, angles get ° ′ ″,
 * and every other unit stays as it is written in the file.
 * Values that stand together take the largest one as `reference`, for one prefix.
 */
export function formatValue(
  value: number,
  unit?: string,
  reference = value,
  digits = SIGNIFICANT_DIGITS,
): string {
  if (unit !== undefined && ANGLE_UNITS[unit] !== undefined) return formatAngle(value, unit)
  if (!Number.isFinite(value)) return nonFinite(value)
  const scale = scaleFor(unit ?? '', reference)
  return `${plainNumber(scale.apply(value), digits)}${scale.suffix}`
}

/** A length in a unit of the file or in `px`. */
export function formatLength(value: number, unit: string): string {
  return formatValue(value, unit)
}

function pair(
  first: number,
  second: number,
  unit: string,
  between: string,
  digits = SIGNIFICANT_DIGITS,
): string {
  if (ANGLE_UNITS[unit] !== undefined) {
    return `${formatAngle(first, unit)}${between}${formatAngle(second, unit)}`
  }
  const scale = scaleFor(unit, largestMagnitude([first, second]))
  const text = (value: number) => plainNumber(scale.apply(value), digits)
  return `${text(first)}${between}${text(second)}${scale.suffix}`
}

/** Both ends of a range, with one prefix: "0.9500 to 1.360 µm". */
export function formatRange(from: number, to: number, unit?: string): string {
  return pair(from, to, unit ?? '', ' to ', rangeDigits(from, to))
}

/** Width and height, with one prefix: "1.944 × 1.944 nm". */
export function formatSize(width: number, height: number, unit: string): string {
  return pair(width, height, unit, ' × ')
}

/** A part of the sky in the unit that `formatAngle` gives its sides. */
function angleArea(squareDegrees: number): string {
  const side = Math.sqrt(squareDegrees)
  const [factor, unit] =
    side * 3600 < 60 ? [3600, 'arcsec'] : side * 60 < 60 ? [60, 'arcmin'] : [1, 'deg']
  return `${plainNumber(squareDegrees * factor ** 2)} ${unit}²`
}

/** An area. `sideUnit` is the unit of one side, so "m" gives nm², µm² and so on. */
export function formatArea(value: number, sideUnit?: string): string {
  if (!Number.isFinite(value)) return nonFinite(value)
  const unit = sideUnit ?? ''
  if (unit === '') return plainNumber(value)
  const degrees = ANGLE_UNITS[unit]
  if (degrees !== undefined) return angleArea(value * degrees ** 2)
  const parsed = parsePrefixed(unit)
  if (parsed?.base !== 'm') {
    const side = /^[^/\s·*^]+$/.test(unit) ? unit : `(${unit})`
    return `${plainNumber(value)} ${side}²`
  }
  if (value === 0) return `0 ${unit}²`
  const chosen = prefixExponent(value, parsed.exponent, 2, -9)
  // Kilometres are the largest side that is used for an area.
  const exponent = chosen === undefined ? 0 : Math.min(chosen, 3)
  const scaled = shift(value, (parsed.exponent - exponent) * 2)
  return `${plainNumber(scaled)} ${PREFIX_SYMBOLS[exponent] ?? ''}m²`
}

/** An angle on an axis with small steps is given in seconds of arc, and in degrees otherwise. */
function angleScale(step: number, degreesPerUnit: number): Scale {
  const factor = degreesPerUnit * (step * degreesPerUnit < 1 / 60 ? 3600 : 1)
  return {
    apply: (value) => value * factor,
    suffix: step * degreesPerUnit < 1 / 60 ? '″' : '°',
  }
}

function fixedToStep(
  value: number,
  step: number,
  unit: string,
  extraDigits: number,
  reference: number,
  significant = 0,
): string {
  if (!Number.isFinite(value)) return nonFinite(value)
  const size = Math.abs(step)
  if (!Number.isFinite(size) || size === 0) return formatValue(value, unit)
  // What is left over from origin + index * step is zero.
  const snapped = Math.abs(value) <= size * 1e-6 ? 0 : value
  const basis = reference === value ? snapped : reference
  const angle = ANGLE_UNITS[unit]
  const scale =
    angle === undefined
      ? scaleFor(unit, largestMagnitude([basis]) || size)
      : angleScale(size, angle)
  const scaled = scale.apply(snapped)
  const stepPlace = Math.floor(Math.log10(Math.abs(scale.apply(size))))
  const largest = Math.abs(scale.apply(basis))
  const significantDecimals =
    significant > 0 && largest > 0 ? significant - 1 - decimalExponent(largest) : 0
  const decimals = Math.max(0, extraDigits - stepPlace, significantDecimals)
  const magnitude = Math.abs(scaled)
  if (decimals > 12 || magnitude >= 1e15) {
    const digits =
      magnitude === 0 ? 1 : Math.floor(Math.log10(magnitude)) - stepPlace + 1 + extraDigits
    return `${scientific(scaled, Math.min(17, Math.max(SIGNIFICANT_DIGITS, digits)))}${scale.suffix}`
  }
  return `${typeset(scaled.toFixed(decimals))}${scale.suffix}`
}

/**
 * A value on an axis, with at least 4 significant digits and enough digits to tell
 * two steps apart. `value` and `step` have the same unit. A descending axis has a negative step.
 * Give the largest value of the axis as `reference` so that all its values use one prefix.
 */
export function formatAxisValue(
  value: number,
  step: number,
  unit?: string,
  reference = value,
): string {
  return fixedToStep(value, step, unit ?? '', 1, reference, SIGNIFICANT_DIGITS)
}

/** Numbers beside an axis that lie `step` apart: one prefix for all, and the unit by itself. */
export function formatTicks(
  values: readonly number[],
  step: number,
  unit = '',
): Readonly<{ texts: readonly string[]; suffix: string }> {
  const size = Math.abs(step)
  const angle = ANGLE_UNITS[unit]
  const scale =
    angle === undefined ? scaleFor(unit, largestMagnitude(values)) : angleScale(size, angle)
  const scaled = Math.abs(scale.apply(size))
  const place = Math.floor(Math.log10(scaled) + 1e-9)
  // Steps such as 0.2 or 50 need no digit more than their own.
  const round = [1, 2, 5].some((digit) => Math.abs(scaled / 10 ** place - digit) < 1e-6)
  const decimals = Math.max(0, (round ? 0 : 1) - place)
  return {
    texts: values.map((value) => {
      const number = Math.abs(value) <= size * 1e-6 ? 0 : scale.apply(value)
      if (number === 0) return '0'
      return !Number.isFinite(place) || decimals > 6 || Math.abs(number) >= 1e7
        ? plainNumber(number)
        : typeset(number.toFixed(decimals))
    }),
    suffix: scale.suffix,
  }
}

/** A place, exact to a tenth of a pixel. `pixelStep` is the size of one pixel. */
export function formatPosition(
  value: number,
  pixelStep: number,
  unit: string,
  reference = value,
): string {
  return fixedToStep(value, pixelStep, unit, 1, reference)
}

/** One unit for many numbers, such as a column of a table or an axis. Multiply by `factor`. */
export interface DisplayScale {
  readonly factor: number
  readonly unit: string
}

/**
 * The unit that makes the largest of many numbers easy to read: metres become "nm" or "µm",
 * and "m²" becomes "nm²" or "µm²". Every other unit stays as it is written in the file.
 */
export function displayScale(unit: string, largest: number): DisplayScale {
  const same: DisplayScale = { factor: 1, unit }
  const power = unit.endsWith('²') ? 2 : 1
  const parsed = parsePrefixed(power === 2 ? unit.slice(0, -1) : unit)
  if (parsed === undefined || (power === 2 && parsed.base !== 'm')) return same
  if (!Number.isFinite(largest) || largest === 0) return same
  const fitting = prefixExponent(Math.abs(largest), parsed.exponent, power, power === 2 ? -9 : -15)
  if (fitting === undefined) return same
  const exponent = power === 2 ? Math.min(fitting, 3) : fitting
  return {
    factor: shift(1, (parsed.exponent - exponent) * power),
    unit: `${PREFIX_SYMBOLS[exponent] ?? ''}${parsed.base}${power === 2 ? '²' : ''}`,
  }
}

/** A number without its unit, for a cell of a table whose head names the unit. */
export function formatNumber(value: number): string {
  return plainNumber(value)
}

/** A number beside a mark of an axis, with the digits that tell two marks apart. */
export function formatTick(value: number, step: number): string {
  if (Math.abs(value) >= 1e6 || (step !== 0 && Math.abs(step) < 1e-4))
    return value === 0 ? '0' : trimZeros(scientific(value))
  const leading = Number(Math.abs(step).toExponential(3).split('e')[0])
  return fixedToStep(value, step, '', Number.isInteger(leading) ? 0 : 1, value)
}

/** An exact number of things. All digits are kept. */
export function formatCount(count: number | bigint): string {
  if (typeof count === 'bigint') return typeset(count.toString())
  if (!Number.isFinite(count)) return nonFinite(count)
  return Number.isSafeInteger(count) ? typeset(String(count)) : scientific(count)
}

/** A file size in steps of 1000: "512 bytes", "2.4 MB", "145 MB". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes)) return nonFinite(bytes)
  if (Math.abs(bytes) < 1000) return `${formatCount(bytes)} ${bytes === 1 ? 'byte' : 'bytes'}`
  const units = ['kB', 'MB', 'GB', 'TB'] as const
  const digits = (amount: number) => amount.toFixed(Math.abs(amount) < 9.95 ? 1 : 0)
  let amount = bytes / 1000
  let index = 0
  while (index < units.length - 1 && Math.abs(Number(digits(amount))) >= 1000) {
    amount /= 1000
    index += 1
  }
  return `${typeset(digits(amount))} ${units[index] ?? 'TB'}`
}
