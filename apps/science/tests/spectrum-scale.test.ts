import type { SeriesPreview } from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'
import { spectrumScale } from '../src/features/source/spectrum-scale.js'

function series(x: readonly number[], y: readonly number[], units = ['', '']): SeriesPreview {
  return {
    name: 'test',
    length: x.length,
    xName: 'x',
    xUnit: units[0] ?? '',
    yName: 'y',
    yUnit: units[1] ?? '',
    x: Float64Array.from(x),
    y: Float64Array.from(y),
  }
}
const texts = (ticks: readonly { readonly text: string }[]) => ticks.map(({ text }) => text)

describe('the scale of a spectrum', () => {
  it('keeps the order of the planes when their frequency falls', () => {
    const planes = Array.from({ length: 131 }, (_, i) => 349_455_870_000 - i * 244_140)
    const scale = spectrumScale(
      series(
        planes,
        planes.map((_, i) => (i === 9 ? 0.4571 : 0.08)),
        ['Hz', 'Jy/beam'],
      ),
      undefined,
      0,
    )
    expect(scale.places[0]).toBe(0)
    expect(scale.places[130]).toBe(1)
    expect(texts(scale.across)).toEqual([
      '349.4559',
      '349.4479',
      '349.4400',
      '349.4321',
      '349.4241 GHz',
    ])
    expect(texts(scale.up)).toEqual(['0', '0.2', '0.4'])
    expect(scale.unit).toBe('Jy/beam')
    expect(scale.valueText(0.4571)).toBe('0.4571 Jy/beam')
    expect(scale.placeText(9)).toBe('349.45367 GHz')
    expect(scale.height(0)).toBe(0)
    expect(scale.height(0.4571)).toBeGreaterThan(0.9)
  })

  it('gives all values the prefix of the axis', () => {
    const scale = spectrumScale(series([0, 1, 2], [0, 4e-12, 210e-12], ['V', 'A']), undefined, 0)
    expect(scale.unit).toBe('pA')
    expect(texts(scale.up)).toEqual(['0', '100', '200'])
    expect(scale.valueText(4e-12)).toBe('4 pA')
    expect(scale.valueText(Number.NaN)).toBe('No data')
  })

  it('leaves out zero when the values are far from it, and covers a kept spectrum', () => {
    const near = series([1, 2, 3], [1000, 1002, 1001])
    const scale = spectrumScale(near, undefined, 0)
    expect(scale.height(1000)).toBeGreaterThan(0)
    expect(scale.height(0)).toBeLessThan(0)
    const both = spectrumScale(near, series([1, 2, 3], [900, 1200, 1000]), 0)
    expect(both.height(1200)).toBeLessThan(1)
    expect(both.height(900)).toBeGreaterThan(0)
  })

  it('puts uneven samples at their coordinates and counted samples from 1', () => {
    const uneven = spectrumScale(
      series([500, 503, 504, 507], [1, 2, 3, 4], ['cm⁻¹', '']),
      undefined,
      0,
    )
    expect([...uneven.places]).toEqual([0, 3 / 7, 4 / 7, 1])
    expect(texts(uneven.across)).toEqual(['500.0', '501.8', '503.5', '505.3', '507.0 cm⁻¹'])
    expect(uneven.placeText(1)).toBe('503.0 cm⁻¹')
    const counted = spectrumScale(series([4096, 4097, 4098], [1, 2, 3]), undefined, 4096)
    expect(texts(counted.across)).toEqual(['4097', '4098', '4099'])
    expect(counted.placeText(1)).toBeUndefined()
  })

  it('copes with a flat spectrum, one sample and no numbers at all', () => {
    expect(texts(spectrumScale(series([0, 1], [0, 0]), undefined, 0).up)).toEqual([
      '0',
      '0.5',
      '1.0',
    ])
    expect(spectrumScale(series([0, 1], [-5, -5]), undefined, 0).height(-5)).toBeGreaterThan(0)
    expect([...spectrumScale(series([7], [3], ['eV', '']), undefined, 0).places]).toEqual([0.5])
    const empty = spectrumScale(series([Number.NaN], [Number.NaN]), undefined, 0)
    expect(empty.across).toEqual([])
  })
})
