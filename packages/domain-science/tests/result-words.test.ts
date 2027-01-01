import { describe, expect, it } from 'vitest'
import { resultNumber, resultTitle, resultWord } from '../src/result-words.js'

describe('words of results', () => {
  it('puts words in place of the names that programs use', () => {
    expect(
      ['heightHistogram', 'surfaceProfile', 'boundingBoxWidth', 'invalidCount', 'Rq'].map(
        resultWord,
      ),
    ).toEqual([
      'Height histogram',
      'Surface profile',
      'Bounding box width',
      'Missing samples',
      'Rq',
    ])
  })

  it('shows a number with a unit that a person can read', () => {
    expect(resultTitle('pixelArea', 'pixel²')).toBe('Area (px²)')
    expect(resultTitle('aspectRatio', undefined)).toBe('Aspect ratio')
    expect(resultNumber(6.23e-9, 'm')).toBe('6.230 nm')
    expect(resultNumber(12, 'dataset value')).toBe('12')
  })
})
