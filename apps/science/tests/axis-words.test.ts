import type { AxisDescriptor, OpenedDatasetDescriptor } from '@pji-workbench/contracts'
import { expect, it } from 'vitest'
import { axisName, planeText } from '../src/features/source/axis-words.js'
import { axisPairOptions } from '../src/features/source/source-model.js'

const axis = (input: Partial<AxisDescriptor>): AxisDescriptor => ({
  id: 'z',
  kind: 'space',
  length: 26,
  coordinates: { type: 'index' },
  ...input,
})

it('names an axis by what it measures when the file only gives a code', () => {
  const spectral = { kind: 'spectral', id: 'axis-3' } as const
  expect(axisName(axis({ ...spectral, name: 'FREQ', unit: 'Hz' }))).toBe('Frequency')
  expect(axisName(axis({ ...spectral, name: 'VOPT', unit: 'm s-1' }))).toBe('Velocity')
  expect(axisName(axis({ ...spectral, name: 'FREQ' }))).toBe('Frequency')
  expect(axisName(axis({ ...spectral, name: 'VELO-LSR', unit: 'm/s' }))).toBe('Velocity')
  expect(axisName(axis({ id: 'x', name: 'LINEAR' }))).toBe('X')
  expect(axisName(axis({ ...spectral, name: 'Raman shift', unit: 'cm⁻¹' }))).toBe('Raman shift')
  expect(axisName(axis({ id: 'energy', kind: 'spectral', unit: 'keV' }))).toBe('Energy')
  expect(axisName(axis({ name: 'X offset' }))).toBe('X offset')
  expect(axisName(axis({ id: 'raman-shift', kind: 'spectral' }))).toBe('Raman shift')
  expect(axisName(axis({ id: 'axis1', kind: 'index' }))).toBe('Axis 1')
  expect(axisName(axis({ name: 'qx', kind: 'reciprocal-space' }))).toBe('qx')
})

it('counts planes from 1 and gives their place on the axis', () => {
  const frequency = axis({
    kind: 'spectral',
    name: 'FREQ',
    unit: 'Hz',
    length: 131,
    coordinates: { type: 'linear', origin: 349_455_874_000, step: -244_140.625 },
  })
  expect(planeText(frequency, 9)).toBe('10 of 131, 349.45368 GHz')
  expect(
    planeText(axis({ unit: 'µm', coordinates: { type: 'linear', origin: 0, step: 0.1445 } }), 14),
  ).toBe('15 of 26, 2.023 µm')
  expect(planeText(axis({}), 14)).toBe('15 of 26')
  expect(planeText(axis({ coordinates: { type: 'linear', origin: 0, step: 1 } }), 14)).toBe(
    '15 of 26',
  )
  expect(
    planeText(axis({ length: 2, coordinates: { type: 'labels', values: ['DAPI', ''] } }), 0),
  ).toBe('1 of 2, DAPI')
  expect(
    planeText(axis({ length: 2, coordinates: { type: 'labels', values: ['DAPI', ''] } }), 1),
  ).toBe('2 of 2')
  expect(
    planeText(
      axis({ unit: 'cm⁻¹', length: 3, coordinates: { type: 'lookup', values: [500, 503, 504] } }),
      1,
    ),
  ).toBe('2 of 3, 503.0 cm⁻¹')
})

it('offers the pairs of axes as they lie on the screen, with the one that is shown', () => {
  const pairs = (ids: readonly string[], shown: readonly [string, string]) =>
    axisPairOptions(
      {
        dataset: {
          axes: ids.map((id) => axis({ id })),
          capabilities: { planeReads: { kind: 'any-axis-pair' } },
        } as unknown as OpenedDatasetDescriptor['dataset'],
      },
      shown,
    ).map((pair) => pair.join('/'))
  expect(pairs(['z', 'y', 'x'], ['x', 'y'])).toEqual(['z/y', 'x/z', 'x/y'])
  // A saved project can show a pair in the other order.
  expect(pairs(['z', 'y', 'x'], ['y', 'x'])).toEqual(['z/y', 'x/z', 'y/x'])
  expect(pairs(['axis0', 'axis1'], ['axis0', 'axis1'])).toEqual(['axis0/axis1'])
})
