import { describe, expect, it } from 'vitest'
import { limitTexts } from '../src/features/inspector/RangeInputs.js'

describe('the texts of the contrast limits', () => {
  it.each([
    [1.250928403117e-6, 1.567173519512e-6, '0.00000125093', '0.00000156717'],
    [0.1 + 0.2, 20.123456789, '0.3', '20.1235'],
    [-5, 255, '-5', '255'],
  ])('shows %d and %d with six digits', (minimum, maximum, low, high) => {
    const texts = limitTexts({ minimum, maximum })
    expect(Number(texts.minimum)).toBe(Number(low))
    expect(Number(texts.maximum)).toBe(Number(high))
  })

  it('keeps every digit before the point', () => {
    expect(limitTexts({ minimum: 12, maximum: 16_777_215 })).toEqual({
      minimum: '12',
      maximum: '16777215',
    })
  })

  it('shows more digits when six do not tell the limits apart', () => {
    expect(limitTexts({ minimum: 0.123456789, maximum: 0.123456999 })).toEqual({
      minimum: '0.1234568',
      maximum: '0.123457',
    })
  })
})
