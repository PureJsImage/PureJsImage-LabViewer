import type { AxisDescriptor } from '@pji-workbench/contracts'
import { expect, it } from 'vitest'
import { displayCalibration } from '../src/calibration.js'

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
  const size = displayCalibration(axis('x', 9e-6, -2e-6), axis('y', -1e-6, 1e-6))
  expect(size).toMatchObject({ unit: 'µm', stepX: 2, stepY: 1 })
  expect(size?.position({ x: 2.5, y: 4 }).label).toBe('5.00, 2.50 µm')
})
