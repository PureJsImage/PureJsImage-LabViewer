import { describe, expect, it } from 'vitest'

import {
  displayScale,
  formatAngle,
  formatArea,
  formatAxisValue,
  formatBytes,
  formatCount,
  formatExact,
  formatLength,
  formatNumber,
  formatPosition,
  formatRange,
  formatSize,
  formatTicks,
  formatValue,
  NO_UNIT_TEXT,
  rangeDigits,
} from '../src/index.js'

// U+2009 between thousands.
const thin = '\u2009'

describe('formatValue', () => {
  it.each<[number, string | undefined, string]>([
    // 4 significant digits, integers below 10 000 whole.
    [663.1775114999878, undefined, '663.2'],
    [0.457149, 'Jy/beam', '0.4571 Jy/beam'],
    [512, undefined, '512'],
    [9999, undefined, '9999'],
    [9999.6, undefined, `10${thin}000`],
    [65535, undefined, `65${thin}535`],
    [1234567, undefined, `1${thin}234${thin}567`],
    // Prefixes.
    [9.65058e-7, 'm', '965.1 nm'],
    [1.35962e-6, 'm', '1.360 µm'],
    [2.02455e-11, 'm', '20.25 pm'],
    [349.45368e9, 'Hz', '349.5 GHz'],
    [5000, 'nm', '5 µm'],
    [20000, 'nm', '20 µm'],
    [5e-6, 'm', '5 µm'],
    [0.5, 'm', '500 mm'],
    [1500, 'eV', '1.500 keV'],
    [0.002, 'V', '2 mV'],
    [3e-9, 'A', '3 nA'],
    [2.5e-12, 's', '2.500 ps'],
    [101325, 'Pa', '101.3 kPa'],
    [4e-10, 'N', '400 pN'],
    [2500, 'um', '2.500 mm'],
    [2500, 'μm', '2.500 mm'],
    [3, 'cm', '30 mm'],
    // Rounding up to the next prefix.
    [999.95, 'nm', '1.000 µm'],
    [999.94, 'nm', '999.9 nm'],
    [999.95, undefined, '1000'],
    [-999.95, 'nm', '−1.000 µm'],
    // Zero, signs, very small, very large.
    [0, 'nm', '0 nm'],
    [-0, undefined, '0'],
    [-0, 'm', '0 m'],
    [-3.5, 'V', '−3.500 V'],
    [1e-30, 'm', '1.000 × 10⁻³⁰ m'],
    [1e-30, undefined, '1.000 × 10⁻³⁰'],
    [-1.36e-6, undefined, '−1.360 × 10⁻⁶'],
    [1.359e-6, 'Jy/beam', '1.359 × 10⁻⁶ Jy/beam'],
    [0.0001234, undefined, '0.0001234'],
    [2 ** 53 + 2, undefined, '9.007 × 10¹⁵'],
    [1e30, 'm', '1.000 × 10³⁰ m'],
    [Number.NaN, 'm', 'not a number'],
    [Number.POSITIVE_INFINITY, 'm', 'infinity'],
    [Number.NEGATIVE_INFINITY, undefined, '−infinity'],
    // Units that take no prefix stay as written.
    [0.000002, '1/nm', '2.000 × 10⁻⁶ 1/nm'],
    [5000, 'counts', '5000 counts'],
    [5000, 'metre', '5000 metre'],
    [5000, 'min', '5000 min'],
    [5000, 'm/s', '5000 m/s'],
    [5000, 'Å', '5000 Å'],
    [96, 'px', '96 px'],
    [7, '', '7'],
  ])('%s %s', (value, unit, text) => {
    expect(formatValue(value, unit)).toBe(text)
  })

  it('leaves the words for a missing unit to the caller', () => {
    expect(NO_UNIT_TEXT).toBe('no unit in the file')
    expect(formatValue(663.1775114999878)).toBe('663.2')
  })

  it('formats lengths with the same rules', () => {
    expect(formatLength(5.4866e-9, 'm')).toBe('5.487 nm')
    expect(formatLength(96, 'px')).toBe('96 px')
  })
})

describe('ranges and sizes', () => {
  it('uses one prefix for both ends', () => {
    expect(formatRange(950e-9, 1.36e-6, 'm')).toBe('0.9500 to 1.360 µm')
    expect(formatRange(-2e-9, 1e-9, 'm')).toBe('−2 to 1 nm')
    expect(formatRange(0, 5000, 'nm')).toBe('0 to 5 µm')
    expect(formatRange(Number.NaN, 2, 'V')).toBe('not a number to 2 V')
    expect(formatRange(612, 701.25)).toBe('612 to 701.3')
    expect(formatRange(0.25, 0.5, 'deg')).toBe('15′ to 30′')
    expect(formatSize(1.944e-9, 1.944e-9, 'm')).toBe('1.944 × 1.944 nm')
    expect(formatSize(96, 96, 'px')).toBe('96 × 96 px')
  })
})

describe('a number that must not be rounded away', () => {
  it('has all its digits as a limit or a marker', () => {
    const limits = [0.3, 0.1 * 3, -9999.9, 46_260, 1.35e-7, -3.4028234663852886e38, 0]
    expect(limits.map(formatExact)).toEqual([
      '0.3',
      '0.30000000000000004',
      '−9999.9',
      `46${thin}260`,
      '1.35 × 10⁻⁷',
      '−3.4028234663852886 × 10³⁸',
      '0',
    ])
  })

  it('has the digits that tell both ends of a range apart, and at most 7', () => {
    // Heights of the Moon.
    expect(formatRange(1_737_280.5, 1_737_491, 'm')).toBe('1.7373 to 1.7375 Mm')
    expect(formatValue(1_737_380, 'm', undefined, rangeDigits(1_737_280.5, 1_737_491))).toBe(
      '1.7374 Mm',
    )
    expect(formatRange(0.95e-6, 1.36e-6, 'm')).toBe('0.9500 to 1.360 µm')
    expect(formatRange(2.5, 2.5, 'nm')).toBe('2.500 to 2.500 nm')
    expect(rangeDigits(1, 1 + 1e-9)).toBe(7)
  })
})

describe('formatArea', () => {
  it.each<[number, string | undefined, string]>([
    [3.777e-18, 'm', '3.777 nm²'],
    [3.777, 'nm', '3.777 nm²'],
    [0.5, 'nm', '0.5000 nm²'],
    [999999, 'nm', '1.000 µm²'],
    [2.5e-12, 'm', '2.500 µm²'],
    [12342e-12, 'm', `12${thin}342 µm²`],
    [4e-6, 'm', '4 mm²'],
    [2, 'm', '2 m²'],
    [3e6, 'm', '3 km²'],
    [1e-30, 'm', '1.000 × 10⁻³⁰ m²'],
    [0, 'nm', '0 nm²'],
    [-0, undefined, '0'],
    [9216, 'px', '9216 px²'],
    [2, '1/nm', '2 (1/nm)²'],
    [2, undefined, '2'],
    // Sides of 1.275 seconds of arc.
    [(1.275 / 3600) ** 2, 'deg', '1.626 arcsec²'],
    [0.25, 'deg', '900 arcmin²'],
    [6, '°', '6 deg²'],
    [Number.NaN, 'm', 'not a number'],
  ])('%s %s', (value, unit, text) => {
    expect(formatArea(value, unit)).toBe(text)
  })
})

describe('formatAngle', () => {
  it.each<[number, string, string]>([
    [6.944e-6, 'deg', '0.025″'],
    [-6.944e-6, 'deg', '−0.025″'],
    [0.5, 'degree', '30′'],
    [0.01, '°', '36″'],
    [1, 'deg', '1°'],
    [12.5, 'degrees', '12.5°'],
    [10, 'degrees_east', '10°'],
    [90, 'deg', '90°'],
    [59.9999999 / 3600, 'deg', '1′'],
    [0.99999999, 'deg', '1°'],
    [90, 'arcsec', '1.5′'],
    [0.25, '″', '0.25″'],
    [2, 'arcmin', '2′'],
    [120, '′', '2°'],
    [0, 'arcsec', '0°'],
    [-0, 'deg', '0°'],
    [1e-30, 'deg', '3.6 × 10⁻²⁷″'],
    [Number.NaN, 'deg', 'not a number'],
    [2, 'rad', '2 rad'],
  ])('%s %s', (value, unit, text) => {
    expect(formatAngle(value, unit)).toBe(text)
  })

  it('is what formatValue does for angle units', () => {
    expect(formatValue(6.944e-6, 'deg')).toBe('0.025″')
  })
})

describe('formatAxisValue', () => {
  it('tells two steps apart', () => {
    expect(formatAxisValue(349.45368e9, 244.1e3, 'Hz')).toBe('349.45368 GHz')
    expect(formatAxisValue(349.45368, 244.1e-6, 'GHz')).toBe('349.45368 GHz')
    expect(formatAxisValue(2.023e-6, 0.139e-6, 'm')).toBe('2.023 µm')
    expect(formatAxisValue(-1.5, 0.1, 'V')).toBe('−1.500 V')
    expect(formatAxisValue(12345.5, 1)).toBe(`12${thin}345.5`)
  })

  it('accepts a descending axis', () => {
    expect(formatAxisValue(349.45368e9, -244.1e3, 'Hz')).toBe('349.45368 GHz')
  })

  it('keeps one prefix along the axis', () => {
    expect(formatAxisValue(0, 244.1e3, 'Hz', 349.45368e9)).toBe('0.00000 GHz')
    expect(formatAxisValue(5e-10, 1e-10, 'm', 2e-6)).toBe('0.00050 µm')
    expect(formatAxisValue(0, 2, 'nm')).toBe('0.0 nm')
  })

  it('handles edges', () => {
    expect(formatAxisValue(-1e-12, 0.1, 'counts')).toBe('0.00 counts')
    expect(formatAxisValue(1.5e-20, 1e-22, '1/nm')).toBe('1.500 × 10⁻²⁰ 1/nm')
    expect(formatAxisValue(5, 0, 'V')).toBe('5 V')
    expect(formatAxisValue(5, Number.NaN, 'V')).toBe('5 V')
    expect(formatAxisValue(Number.NaN, 1, 'V')).toBe('not a number')
  })
})

describe('formatTicks', () => {
  it('writes round steps without more digits than they need', () => {
    expect(formatTicks([0, 0.2, 0.4], 0.2, 'Jy/beam')).toEqual({
      texts: ['0', '0.2', '0.4'],
      suffix: ' Jy/beam',
    })
    expect(formatTicks([-50, 0, 50], 50).texts).toEqual(['−50', '0', '50'])
    expect(formatTicks([0, 20_000, 40_000], 20_000).texts).toEqual([
      '0',
      `20${thin}000`,
      `40${thin}000`,
    ])
    expect(formatTicks([0, 0.25, 0.5], 0.25).texts).toEqual(['0', '0.25', '0.50'])
    expect(formatTicks([-0.05, 0], 0.05).texts).toEqual(['−0.05', '0'])
  })

  it('gives all numbers one prefix and tells steps apart that are not round', () => {
    expect(formatTicks([0, 1e-10, 2e-10], 1e-10, 'A')).toEqual({
      texts: ['0', '100', '200'],
      suffix: ' pA',
    })
    expect(formatTicks([349.4559e9, 349.448e9, 349.4401e9], 7.9e6, 'Hz')).toEqual({
      texts: ['349.4559', '349.4480', '349.4401'],
      suffix: ' GHz',
    })
  })

  it('keeps numbers short that are very small, very large or without a step', () => {
    expect(formatTicks([0, 2e-9], 2e-9).texts).toEqual(['0', '2 × 10⁻⁹'])
    expect(formatTicks([0, 5e9], 5e9).texts).toEqual(['0', '5 × 10⁹'])
    expect(formatTicks([1e6, 1.5e6], 5e5).texts).toEqual(['1 × 10⁶', '1.5 × 10⁶'])
    expect(formatTicks([7], 0, 'eV')).toEqual({ texts: ['7'], suffix: ' eV' })
  })

  it('never gives two marks the same text', () => {
    expect(formatTicks([2_000_000, 2_000_050], 50).texts).toEqual([
      `2${thin}000${thin}000`,
      `2${thin}000${thin}050`,
    ])
    expect(formatTicks([0.5, 0.500_000_02], 2e-8).texts).toEqual(['5 × 10⁻¹', '5.0000002 × 10⁻¹'])
    for (const [first, step] of [
      [65_535, 0.25],
      [1e9, 1],
      [-3e-7, 1e-12],
    ] as const)
      expect(
        new Set(
          formatTicks(
            [0, 1, 2].map((index) => first + index * step),
            step,
          ).texts,
        ).size,
      ).toBe(3)
  })
})

describe('formatPosition', () => {
  it('is exact to a tenth of a pixel', () => {
    expect(formatPosition(12, 1, 'px')).toBe('12.0 px')
    expect(formatPosition(1.944e-9, 20.25e-12, 'm')).toBe('1.944 nm')
    expect(formatPosition(-3.5e-6, -1e-6, 'm')).toBe('−3.5 µm')
  })

  it('gives small angles in seconds of arc, and all places of an image in one unit', () => {
    expect(formatPosition(-0.0000139, 0.025 / 3600, 'deg')).toBe('−0.050″')
    expect(formatPosition(0.5, 5 / 3600, 'degree')).toBe(`1800.0″`)
    expect(formatPosition(12.5, 0.5, 'deg')).toBe('12.50°')
  })
})

describe('one unit for a column or an axis', () => {
  it('follows the largest number', () => {
    expect(displayScale('m', 3.5e-5)).toEqual({ factor: 1e6, unit: 'µm' })
    expect(displayScale('nm', 58.76)).toEqual({ factor: 1, unit: 'nm' })
    expect(displayScale('m', -1.4e-9)).toEqual({ factor: 1e9, unit: 'nm' })
    const area = displayScale('m²', 2.7e-15)
    expect(area.unit).toBe('nm²')
    expect(formatNumber(2.7e-15 * area.factor)).toBe('2700')
  })

  it('keeps a unit that has no prefix, and a column of zeros', () => {
    expect(displayScale('px²', 20_000)).toEqual({ factor: 1, unit: 'px²' })
    expect(displayScale('1/nm', 0.25)).toEqual({ factor: 1, unit: '1/nm' })
    expect(displayScale('m', 0)).toEqual({ factor: 1, unit: 'm' })
    expect(displayScale('m', Number.NaN)).toEqual({ factor: 1, unit: 'm' })
  })
})

describe('counts and bytes', () => {
  it('keeps every digit of a count', () => {
    expect(formatCount(0)).toBe('0')
    expect(formatCount(-0)).toBe('0')
    expect(formatCount(9216)).toBe('9216')
    expect(formatCount(2359492)).toBe(`2${thin}359${thin}492`)
    expect(formatCount(2n ** 53n + 1n)).toBe(`9${thin}007${thin}199${thin}254${thin}740${thin}993`)
    expect(formatCount(2 ** 60)).toBe('1.153 × 10¹⁸')
    expect(formatCount(Number.NaN)).toBe('not a number')
  })

  it('writes file sizes in steps of 1000', () => {
    expect(formatBytes(0)).toBe('0 bytes')
    expect(formatBytes(1)).toBe('1 byte')
    expect(formatBytes(999)).toBe('999 bytes')
    expect(formatBytes(60_000)).toBe('60 kB')
    expect(formatBytes(999_999)).toBe('1.0 MB')
    expect(formatBytes(2_097_902)).toBe('2.1 MB')
    expect(formatBytes(2_359_492)).toBe('2.4 MB')
    expect(formatBytes(145_000_000)).toBe('145 MB')
    expect(formatBytes(3_000_000_000)).toBe('3.0 GB')
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe('infinity')
  })
})
