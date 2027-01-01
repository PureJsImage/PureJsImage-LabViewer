import type { AxisDescriptor } from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'

import {
  nextRegionName,
  pixelSize,
  regionInPixels,
  shapeFacts,
} from '../src/features/measure/region-shape.js'
import {
  noNumberText,
  samplesText,
  storedCountFact,
  valueFacts,
} from '../src/features/measure/region-values.js'

const axis = (id: string, step: number, unit?: string): AxisDescriptor =>
  ({
    id,
    kind: 'spatial',
    length: 1_000,
    coordinates: { type: 'linear', origin: 0, step },
    ...(unit === undefined ? {} : { unit }),
  }) as AxisDescriptor
const shown = ['x', 'y'] as const

const gold = pixelSize([axis('x', 2.0245e-11, 'm'), axis('y', 2.0245e-11, 'm')], shown)
const facts = (...given: Parameters<typeof shapeFacts>) =>
  Object.fromEntries(
    shapeFacts(...given).map(({ label, value, detail }) => [
      label,
      detail === undefined ? value : `${value} / ${detail}`,
    ]),
  )

describe('regions in the words of the screen', () => {
  it('names a region after its shape with the next free number', () => {
    expect(nextRegionName('rectangle', [])).toBe('Rectangle 1')
    expect(nextRegionName('line-segment', ['Line 1', undefined, 'Rectangle 2'])).toBe('Line 2')
    expect(nextRegionName('point', ['Point 1', 'Point 3'])).toBe('Point 2')
  })

  it('gives size, area and place with the unit, and the pixels below', () => {
    expect(facts({ kind: 'rectangle', x: 340, y: 560, width: 96, height: 96 }, gold)).toEqual({
      Size: '1.944 × 1.944 nm / 96 × 96 px',
      Area: '3.777 nm²',
      'Top left corner': '6.883, 11.337 nm / from the image corner',
    })
    expect(
      facts(
        { kind: 'line-segment', start: { x: 0, y: 0 }, end: { x: 30, y: 40 } },
        pixelSize([axis('x', 2, 'um'), axis('y', 1, 'um')], shown),
      )['Length'],
    ).toBe('72.11 µm / 50 px')
  })

  it('stays in pixels without a pixel size, and gives no length for two units', () => {
    const line = { kind: 'line-segment', start: { x: 0, y: 0 }, end: { x: 30, y: 40 } } as const
    expect(facts(line, undefined)).toEqual({
      Length: '50 px',
      Start: '0, 0 px / from the image corner',
      End: '30, 40 px / from the image corner',
    })
    const map = pixelSize([axis('x', 0.5, 'eV'), axis('y', 2, 'nm')], shown)
    expect(facts(line, map)['Length']).toBe('50 px')
    expect(facts({ kind: 'rectangle', x: 0, y: 0, width: 10, height: 20 }, map)).toMatchObject({
      Size: '5 eV × 40 nm / 10 × 20 px',
      Area: '200 px²',
    })
  })

  it('measures an ellipse and a polygon', () => {
    const size = pixelSize([axis('x', 1, 'nm'), axis('y', 1, 'nm')], shown)
    expect(
      facts({ kind: 'ellipse', center: { x: 50, y: 40 }, radiusX: 10, radiusY: 10 }, size),
    ).toMatchObject({ Size: '20 × 20 nm / 20 × 20 px', Area: '314.2 nm²' })
    expect(
      facts(
        {
          kind: 'polygon',
          points: [
            { x: 0, y: 0 },
            { x: 30, y: 0 },
            { x: 30, y: 40 },
          ],
        },
        size,
      ),
    ).toEqual({
      Area: '600 nm²',
      Perimeter: '120 nm / 120 px',
      Center: '20.0, 13.3 nm / from the image corner',
    })
  })

  it('counts the pixels of an outline that crosses itself', () => {
    const size = pixelSize([axis('x', 2, 'nm'), axis('y', 3, 'nm')], shown)
    const outline = (...corners: readonly (readonly [number, number])[]) =>
      ({ kind: 'polygon', points: corners.map(([x, y]) => ({ x, y })) }) as const
    const bowTie = outline([10, 10], [30, 30], [30, 10], [10, 30])
    const counted = 'from the counted pixels, as the outline crosses itself'
    expect(facts(bowTie, undefined, 200)).toEqual({
      Area: `200 px² / ${counted}`,
      Perimeter: '96.6 px',
    })
    expect(facts(bowTie, size, 200)['Area']).toBe(`1200 nm² / ${counted}`)
    // The pixels are not counted yet, so nobody knows the area.
    expect(facts(bowTie, size)).not.toHaveProperty('Area')
    // A loop on a larger shape takes away what its own pixels add.
    const loop = outline(
      [100, 100],
      [300, 100],
      [300, 300],
      [200, 300],
      [200, 50],
      [150, 50],
      [150, 300],
      [100, 300],
    )
    expect(facts(loop, undefined, 32_500)['Area']).toBe(`32\u2009500 px² / ${counted}`)

    // A corner that was clicked twice, and a notch, cross nothing.
    const twice = outline([0, 0], [30, 0], [30, 40], [30, 40], [0, 0])
    expect(facts(twice, undefined, 1)['Area']).toBe('600 px²')
    const notch = outline([0, 0], [30, 0], [30, 30], [15, 10], [0, 30])
    expect(facts(notch, undefined, 1)['Area']).toBe('600 px²')
  })

  it('gives a length in pixels without zeros that nobody measured', () => {
    const line = (x: number, y: number) =>
      facts({ kind: 'line-segment', start: { x: 0, y: 0 }, end: { x, y } }, undefined)['Length']
    expect([line(8.793, 0), line(20, 30), line(20.0003, 0)]).toEqual([
      '8.8 px',
      '36.1 px',
      '20 px',
    ])
  })

  it('uses positive lengths on a reflected grid, and finds the pixels of an imported region', () => {
    const grid = (id: string, origin: number, step: number): AxisDescriptor => ({
      ...axis(id, step, 'm'),
      coordinates: { type: 'linear', origin, step },
    })
    const axes = [grid('x', 9e-6, -2e-6), grid('y', -1e-6, 1e-6)]
    const geometry = { kind: 'rectangle', x: 1, y: 2, width: 3, height: 4 } as const
    expect(facts(geometry, pixelSize(axes, shown))).toMatchObject({
      Size: '6 × 4 µm / 3 × 4 px',
      Area: '24 µm²',
    })
    const region = {
      schemaVersion: 1,
      id: 'r',
      axisIds: shown,
      fixedIndices: [],
      coordinateSpace: 'physical',
      units: ['m', 'm'],
      geometry: { kind: 'point', point: { x: 5e-6, y: 2.5e-6 } },
    } as const
    expect(regionInPixels(region, axes)).toMatchObject({
      coordinateSpace: 'pixel',
      geometry: { point: { x: 2.5, y: 4 } },
    })
    expect(regionInPixels({ ...region, units: ['nm', 'nm'] }, axes)).toBeUndefined()
  })

  it('counts samples and says when none is valid', () => {
    expect(samplesText({ samples: 9_216, missing: 0 })).toBe('9216, none missing')
    expect(samplesText({ samples: 12_000, missing: 400 })).toBe(
      '12\u2009000, 400 missing or not finite',
    )
    expect(noNumberText({ samples: 0, missing: 400 })).toBe(
      'No valid number here. All 400 samples are missing or not finite.',
    )
    expect(
      valueFacts({ samples: 2, missing: 0, value: 2, minimum: 1, maximum: 3, deviation: 1 }, 'nm'),
    ).toEqual([
      { label: 'Minimum to maximum', value: '1 to 3 nm' },
      {
        label: 'Standard deviation',
        value: '1 nm',
        detail: 'divided by the number of samples',
      },
      { label: 'Samples', value: '2, none missing' },
    ])
  })

  it('gives the count that the file stores, without the error of a division', () => {
    const counts = { scale: 0.00092496, offset: 0 }
    expect(storedCountFact(-20_452 * counts.scale, counts, 'Value')).toEqual({
      label: 'Stored count',
      value: '\u221220\u2009452',
    })
    expect(storedCountFact(5, undefined, 'Value')).toBeUndefined()
  })
})
