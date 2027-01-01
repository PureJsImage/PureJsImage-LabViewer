import type { DatasetDescriptor, PlaneSelection } from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'
import { pixelSpectrum, spectralAxes } from '../src/features/source/spectrum.js'

const plane: PlaneSelection = {
  displayAxes: ['x', 'y'],
  fixedIndices: [{ axisId: 'energy', index: 6 }],
  resolutionLevel: 0,
}
const image: DatasetDescriptor = {
  id: 'map',
  identity: {},
  sampleType: 'float32',
  levels: [],
  components: [{ id: 'counts', kind: 'intensity' }],
  axes: [
    {
      id: 'energy',
      kind: 'spectral',
      coordinates: { type: 'linear', origin: -100, step: 0.5 },
      length: 256,
      unit: 'eV',
    },
    { id: 'x', kind: 'space', coordinates: { type: 'index' }, length: 16 },
    { id: 'y', kind: 'space', coordinates: { type: 'index' }, length: 12 },
  ],
  capabilities: {
    regionReads: true,
    resolutionLevels: false,
    planeReads: { kind: 'any-axis-pair' },
    seriesReads: { kind: 'axes', axes: ['energy'] },
  },
}

describe('pixel spectrum positions', () => {
  it('uses the band for a map and the clicked coordinate for a spectral row or column', () => {
    expect(pixelSpectrum(plane, 'energy', 4, 3).sample).toBe(6)
    const horizontal: PlaneSelection = {
      ...plane,
      displayAxes: ['energy', 'x'],
      fixedIndices: [{ axisId: 'y', index: 6 }],
    }
    const vertical: PlaneSelection = { ...horizontal, displayAxes: ['x', 'energy'] }
    expect(pixelSpectrum(horizontal, 'energy', 4, 3).sample).toBe(4)
    expect(pixelSpectrum(vertical, 'energy', 4, 3).sample).toBe(3)
    expect(spectralAxes(image, horizontal).map((axis) => axis.id)).toEqual(['energy'])
    expect(spectralAxes(image, vertical).map((axis) => axis.id)).toEqual(['energy'])
  })
  it('offers a probe only for advertised axes at full resolution', () => {
    expect(spectralAxes(image, plane)).toHaveLength(1)
    expect(spectralAxes(image, { ...plane, resolutionLevel: 1 })).toHaveLength(0)
    expect(
      spectralAxes(
        {
          ...image,
          capabilities: {
            ...image.capabilities,
            regionReads: false,
            seriesReads: { kind: 'axes', axes: ['x'] },
          },
        },
        plane,
      ),
    ).toHaveLength(0)
  })
})
