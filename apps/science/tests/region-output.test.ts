import type { AxisDescriptor } from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'
import { type MeasuredPlace, regionsCsv } from '../src/features/measure/region-output.js'
import { pixelSize } from '../src/features/measure/region-shape.js'
import type { RegionValue } from '../src/features/measure/region-values.js'
import type { ViewportRoi } from '../src/ScientificViewport.js'

const axis = (id: string, step: number, unit: string): AxisDescriptor =>
  ({
    id,
    kind: 'space',
    length: 1_000,
    coordinates: { type: 'linear', origin: 0, step },
    unit,
  }) as AxisDescriptor

const region = (name: string, geometry: ViewportRoi['geometry']): ViewportRoi =>
  ({ id: name, name, coordinateSpace: 'pixel', geometry }) as unknown as ViewportRoi

const place: MeasuredPlace = {
  file: 'cells, old.tif',
  plane: 'Z 3 of 26',
  channel: 'DAPI',
  unit: 'nA',
  size: pixelSize([axis('x', 1, 'nm'), axis('y', 3, 'nm')], ['x', 'y']),
}

/** The lines as records. Only the name of the file has a comma, so only it stands in quotes. */
const rowsOf = (
  given: readonly (readonly [ViewportRoi, RegionValue | undefined])[],
  where = place,
) => {
  const csv = regionsCsv(
    given.map(([shape, value]) => ({ region: shape, value })),
    where,
  )
  const [names = [], ...rows] = csv
    .trim()
    .split('\n')
    .map((line) => line.replace('"cells, old.tif"', 'cells; old.tif').split(','))
  return rows.map((row) => Object.fromEntries(names.map((name, index) => [name, row[index]])))
}

describe('the numbers of regions as CSV', () => {
  it('keeps the columns that scripts read', () => {
    expect(regionsCsv([], place)).toMatch(
      /^Region,Shape,Mean or value,Minimum,Maximum,Standard deviation,Samples,Missing,Unit,Length \(px\),x \(px\),y \(px\),Width \(px\),Height \(px\),/u,
    )
  })

  it('says where each number comes from, and gives sizes in the unit of the image', () => {
    const line = region('Line 1', {
      kind: 'line-segment',
      start: { x: 0, y: 0 },
      end: { x: 100, y: 200 },
    })
    const box = region('Box', { kind: 'rectangle', x: 4, y: 8, width: 10, height: 8 })
    const value = { samples: 79, missing: 1, value: 2, minimum: 1, maximum: 3, deviation: 0.5 }
    const [length, area] = rowsOf([
      [line, undefined],
      [box, value],
    ])
    const where = {
      File: 'cells; old.tif',
      Plane: 'Z 3 of 26',
      Channel: 'DAPI',
      'Pixel size x': '1',
      'Unit x': 'nm',
      'Pixel size y': '3',
      'Unit y': 'nm',
    }
    expect(length).toMatchObject({
      ...where,
      'Length (px)': String(Math.hypot(100, 200)),
      Length: String(Math.hypot(100, 600)),
      'Length unit': 'nm',
      Area: '',
      'Area (px²)': '',
    })
    expect(area).toMatchObject({
      ...where,
      'Standard deviation': '0.5',
      'Standard deviation divided by': 'number of samples',
      Width: '10',
      Height: '24',
      'Area (px²)': '80',
      'Area from': 'outline',
      Area: '240',
      'Area unit': 'nm²',
      Length: '',
      'Length unit': '',
    })
  })

  it('counts the pixels of an outline that crosses itself', () => {
    const points = [
      [10, 10],
      [30, 30],
      [30, 10],
      [10, 30],
    ].map(([x = 0, y = 0]) => ({ x, y }))
    const [row] = rowsOf([
      [region('Bow tie', { kind: 'polygon', points }), { samples: 190, missing: 10, value: 1 }],
    ])
    expect(row).toMatchObject({ 'Area (px²)': '200', 'Area from': 'counted pixels', Area: '600' })
  })

  it('gives no common length for two units, and none without a pixel size', () => {
    const line = region('Line 1', {
      kind: 'line-segment',
      start: { x: 0, y: 0 },
      end: { x: 3, y: 4 },
    })
    const box = region('Box', { kind: 'rectangle', x: 0, y: 0, width: 2, height: 2 })
    const map = pixelSize([axis('x', 0.5, 'eV'), axis('y', 2, 'nm')], ['x', 'y'])
    for (const size of [map, undefined]) {
      const [length, area] = rowsOf(
        [
          [line, undefined],
          [box, undefined],
        ],
        { ...place, size },
      )
      expect(length).toMatchObject({ 'Length (px)': '5', Length: '', 'Length unit': '' })
      expect(area).toMatchObject({ 'Area (px²)': '4', Area: '', 'Area unit': '' })
      expect(area?.['Width']).toBe(size === undefined ? '' : '1')
    }
  })
})
