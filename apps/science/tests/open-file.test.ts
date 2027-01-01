import type { OpenedDatasetDescriptor } from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'
import { mapText, pixelSizeText, printResolutionText, scaleText } from '../src/app/open-file.js'

type Axes = OpenedDatasetDescriptor['dataset']['axes']

const axes = (x: readonly [number, string?], y: readonly [number, string?]): Axes =>
  (
    [
      ['x', x],
      ['y', y],
    ] as const
  ).map(([id, [step, unit]]) => ({
    id,
    length: 10,
    coordinates: { type: 'linear' as const, origin: 0, step },
    ...(unit === undefined ? {} : { unit }),
  }))
const size = (x: readonly [number, string?], y: readonly [number, string?]) =>
  pixelSizeText(axes(x, y), ['x', 'y'])

describe('pixel size in the status bar', () => {
  it('names one size when both directions read the same', () => {
    expect(size([2.02455148101e-11, 'm'], [2.02455148101e-11, 'm'])).toBe('20.25 pm per pixel')
    expect(size([0.42, 'nm'], [0.420001, 'nm'])).toBe('420 pm per pixel')
  })

  it('reads the size of an axis that runs backwards', () => {
    expect(size([-0.025 / 3600, 'deg'], [0.025 / 3600, 'deg'])).toBe('0.025″ per pixel')
  })

  it('names both sizes when they differ', () => {
    expect(size([1, 'nm'], [2.5, 'nm'])).toBe('1 × 2.500 nm per pixel')
    expect(size([1, 'nm'], [2, 's'])).toBe('One pixel: 1 nm across, 2 s down')
    expect(size([1, 'nm'], [1])).toBe('One pixel: 1 nm across, no size down')
  })

  it('gives the coordinates of a map, which are no size of the object', () => {
    const map = (kind: 'geographic' | 'projected', step: number, metadata = {}) =>
      mapText({
        spatialReference: {
          crs: { kind },
          pixelInterpretation: 'pixel-is-area',
          pixelToModel: [step, 0, -180, 0, -step, 90],
          metadata,
        },
      })
    expect(map('geographic', 1 / 6)).toBe('One pixel: 10′ × 10′ on the map')
    expect(map('projected', 30)).toBe('One pixel: 30 × 30 map units on the map')
    const inMetres = { 'purejsimage:geotiff': { keys: [{ id: 3076, value: 9001 }] } }
    expect(map('projected', 30, inMetres)).toBe('One pixel: 30 × 30 m on the map')
    expect(mapText({})).toBeUndefined()
    const text = map('geographic', 1 / 6)
    expect(scaleText(undefined, 'file', undefined, text)).toBe(text)
    expect(scaleText('1 nm per pixel', 'file', undefined, text)).toBe(
      '1 nm per pixel, from the file',
    )
  })

  it('says where the size comes from, or that there is none', () => {
    expect(size([1], [1])).toBeUndefined()
    expect(scaleText(undefined, 'file', undefined)).toBe('No pixel size found')
    expect(scaleText('1 nm per pixel', 'file', undefined)).toBe('1 nm per pixel, from the file')
    expect(scaleText('1 nm per pixel', 'result', undefined)).toBe('1 nm per pixel')
    expect(printResolutionText([271.0001, 271])).toBe('Print resolution 271 dpi')
    expect(printResolutionText([300, 72])).toBe('Print resolution 300 × 72 dpi')
  })
})
