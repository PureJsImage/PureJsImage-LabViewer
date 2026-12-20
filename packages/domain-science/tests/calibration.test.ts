import type { AxisDescriptor } from '@pji-workbench/contracts'
import { expect, it } from 'vitest'
import { displayCalibration } from '../src/calibration.js'
import { roiMeasurement } from '../src/MaterialsPanels.js'

function axis(id: string, origin: number, step: number, formula?: string): AxisDescriptor {
  return {
    id,
    kind: 'space',
    length: 10,
    unit: 'm',
    coordinates: { type: 'linear', origin, step },
    ...(formula
      ? { calibration: { kind: 'derived', resourceId: 'image', locator: 'gsf:header', formula } }
      : {}),
  }
}

it('displays GSF offsets and normalized centers at the same position without guessing missing axes', () => {
  const old = axis('x', 5e-7, 1e-6, 'gsf-extent-per-sample-v1')
  const current = axis('x', 1e-6, 1e-6, 'gsf-pixel-center-v2')
  const y = axis('y', 1e-6, 1e-6)
  for (const x of [old, current]) {
    expect(displayCalibration(x, y)?.position({ x: 5, y: 4 }).label).toBe('5.50, 4.50 µm')
  }
  expect(displayCalibration({ ...old, coordinates: { type: 'index' } }, y)).toBeUndefined()
  expect(
    displayCalibration({ id: 'x', kind: 'space', length: 10, coordinates: current.coordinates }, y),
  ).toBeUndefined()
})

it('uses signed steps for positions and positive lengths on a reflected non-square grid', () => {
  const axes = [axis('x', 9e-6, -2e-6), axis('y', -1e-6, 1e-6)]
  const roi = {
    schemaVersion: 1,
    id: 'r',
    coordinateSpace: 'pixel',
    axisIds: ['x', 'y'],
    fixedIndices: [],
  } as const
  const rect = { kind: 'rectangle', x: 1, y: 2, width: 3, height: 4 } as const
  const point = { kind: 'point', point: { x: 2.5, y: 4 } } as const
  expect(roiMeasurement({ ...roi, geometry: rect }, axes).map((m) => m.physical)).toEqual([
    '24.00 µm²',
    '20.00 µm',
    '5.00, 2.50 µm',
  ])
  expect(roiMeasurement({ ...roi, geometry: point }, axes)[0]?.physical).toBe('5.00, 2.50 µm')
  const physical = {
    ...roi,
    coordinateSpace: 'physical',
    units: ['m', 'm'],
    geometry: { kind: 'point', point: { x: 5e-6, y: 2.5e-6 } },
  } as const
  expect(roiMeasurement(physical, axes)).toEqual([{ label: 'Point', native: '5.00e-6, 2.50e-6 m' }])
})
