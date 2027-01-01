import type { AxisDescriptor } from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'

import { imagePlaces } from '../src/features/measure/image-places.js'
import { pixelSize, shapeFacts } from '../src/features/measure/region-shape.js'

const shown = ['x', 'y'] as const
const axis = (
  id: string,
  origin: number,
  step: number,
  unit: string | undefined,
  length = 512,
  formula?: string,
): AxisDescriptor => ({
  id,
  kind: 'space',
  length,
  coordinates: { type: 'linear', origin, step },
  ...(unit === undefined ? {} : { unit }),
  ...(formula === undefined
    ? {}
    : { calibration: { origin: 'file', confidence: 'explicit', locator: 'CRPIX1', formula } }),
})
const fits = (id: string, origin: number, step: number, length: number) =>
  axis(id, origin, step, 'deg', length, 'fits-pixel-scale-v1')

describe('the place of a pixel', () => {
  // The axes that the readers give for real files of the corpus.
  const second = 1 / 3600
  it.each([
    {
      file: 'the Titan cube, which counts from its reference pixel',
      axes: [
        fits('x', -25 * 0.025 * second, 0.025 * second, 51),
        fits('y', -27 * 0.025 * second, 0.025 * second, 51),
      ],
      pixel: { x: 24, y: 38 },
      text: ['−0.025″', '0.275″'],
      from: 'from the reference pixel, positive to the right and down',
    },
    {
      file: 'the gold crop, whose first pixel starts at zero',
      axes: [
        axis('x', 1.0122757405045572e-11, 2.0245514810091145e-11, 'm', 1024),
        axis('y', 1.0122757405045572e-11, 2.0245514810091145e-11, 'm', 1024),
      ],
      pixel: { x: 340, y: 560 },
      text: ['6.894 nm', '11.348 nm'],
      from: 'from the image corner',
    },
    {
      file: 'a picture whose reader gives only the step',
      axes: [axis('x', 0, 2, 'nm'), axis('y', 0, 2, 'nm')],
      pixel: { x: 10, y: 0 },
      text: ['21.0 nm', '1.0 nm'],
      from: 'from the image corner',
    },
    {
      file: 'a NanoScope scan, whose rows start at the top of the stage',
      axes: [axis('x', 0, 0.9765625, 'nm'), axis('y', 499.0234375, -0.9765625, 'nm')],
      pixel: { x: 0, y: 0 },
      text: ['0.49 nm', '499.51 nm'],
      from: 'from the bottom left corner',
    },
    {
      file: 'an SXM scan with an offset of the stage',
      axes: [
        axis('x', 1.480740125e-7, 1.5625e-11, 'm'),
        axis('y', -1.551163125e-7, -1.5625e-11, 'm'),
      ],
      pixel: { x: 100, y: 100 },
      text: ['149.637 nm', '−156.679 nm'],
      from: 'from the zero point of the file',
    },
  ])('is told in the units of $file', ({ axes, from, pixel, text }) => {
    const places = imagePlaces(axes, shown)
    expect(places?.from).toBe(from)
    expect(places?.texts({ x: pixel.x + 0.5, y: pixel.y + 0.5 })).toEqual(text)
  })

  it('says nothing without a unit or with uneven steps', () => {
    expect(imagePlaces([axis('x', 0, 1, undefined), axis('y', 0, 1, undefined)], shown)).toBe(
      undefined,
    )
    const uneven: AxisDescriptor = {
      ...axis('x', 0, 1, 'nm', 2),
      coordinates: { type: 'lookup', values: [0, 3] },
    }
    expect(imagePlaces([uneven, axis('y', 0, 1, 'nm')], shown)).toBe(undefined)
  })

  it('counts from the image corner when a person set the pixel size', () => {
    const axes = [axis('x', 1.48e-7, 2, 'nm'), axis('y', -1.55e-7, -2, 'nm')]
    const places = imagePlaces(axes, shown, 'person')
    expect(places?.from).toBe('from the image corner')
    expect(places?.texts({ x: 10, y: 5 })).toEqual(['20.0 nm', '10.0 nm'])
  })

  it('gives the distance of planes only for a file that names its center', () => {
    const transform = [axis('x', -256, 1, '1/nm'), axis('y', -256, 1, '1/nm')]
    expect(imagePlaces(transform, shown)?.period({ x: 260.5, y: 256.5 })).toBe('250 pm')
    const cornered = [axis('x', 0, 1, '1/nm'), axis('y', 0, 1, '1/nm')]
    expect(imagePlaces(cornered, shown)?.period({ x: 260.5, y: 256.5 })).toBeUndefined()
  })

  it('stands in the Measure tab with the same numbers', () => {
    const axes = [
      fits('x', -25 * 0.025 * second, 0.025 * second, 51),
      fits('y', -27 * 0.025 * second, 0.025 * second, 51),
    ]
    const facts = shapeFacts({ kind: 'point', point: { x: 24.5, y: 38.5 } }, pixelSize(axes, shown))
    expect(facts).toContainEqual({
      label: 'Position',
      value: '−0.025″, 0.275″',
      detail: 'from the reference pixel, positive to the right and down',
    })
  })
})
