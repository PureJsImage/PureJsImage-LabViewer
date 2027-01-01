import { describe, expect, it } from 'vitest'
import { pixelMark, zeroFrequency } from '../src/image-marks.js'

describe('marks on a Fourier transform', () => {
  it('have the middle of their pixel in the center', () => {
    for (const [size, pixel] of [
      [
        { width: 8, height: 6 },
        { x: 4, y: 3 },
      ],
      [
        { width: 9, height: 7 },
        { x: 4, y: 3 },
      ],
    ] as const) {
      expect(zeroFrequency(size)).toEqual(pixel)
      const { points } = pixelMark({ ...zeroFrequency(size), label: 'Beam center' }, 0)
      const middle = (side: 'x' | 'y') =>
        points.reduce((sum, point) => sum + point[side], 0) / points.length
      expect([middle('x'), middle('y')]).toEqual([pixel.x + 0.5, pixel.y + 0.5])
    }
  })
})
