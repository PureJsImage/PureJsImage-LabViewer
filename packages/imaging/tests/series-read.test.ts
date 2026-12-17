import {
  normalizeScientificDatasetDescriptor,
  type ScientificDocument,
} from 'purejsimage/scientific'
import { describe, expect, it, vi } from 'vitest'
import { readDatasetSeries } from '../src/worker-host/series-preview.js'

function cube(planar: boolean, truncate = false) {
  const descriptor = normalizeScientificDatasetDescriptor({
    schemaVersion: 1,
    sampleType: 'uint8',
    axes: [
      { id: 'x', kind: 'space', length: 5, coordinates: { type: 'index' } },
      { id: 'y', kind: 'space', length: 3, coordinates: { type: 'index' } },
      {
        id: 'energy',
        kind: 'spectral',
        length: 5,
        unit: 'eV',
        coordinates: { type: 'linear', origin: 12, step: -0.5 },
      },
    ],
    components: [
      { id: 'first', kind: 'scalar' },
      { id: 'second', kind: 'scalar', unit: 'counts' },
    ],
    noDataValue: 255,
    capabilities: {
      regionReads: true,
      resolutionLevels: false,
      planeReads: { kind: 'any-axis-pair' },
      seriesReads: { kind: 'axes', axes: ['energy'] },
    },
  })
  const release = vi.fn()
  const reader = { id: 'fixture', version: '1' }
  const document: ScientificDocument = {
    reader,
    format: 'test',
    metadata: {},
    datasets: [
      {
        id: 'map',
        descriptor,
        identity: { kind: 'scientific-dataset', reader, datasetId: 'map', resources: [] },
      },
    ],
    async openDataset() {
      return {
        descriptor,
        readPlane() {
          throw Error('Unexpected plane read')
        },
        async *readSeries({ fixedIndices, start, length }) {
          expect(fixedIndices).toEqual([
            { axisId: 'x', index: 4 },
            { axisId: 'y', index: 1 },
          ])
          expect([start, length]).toEqual([2, 3])
          const format = { sampleType: 'uint8', channels: 2, planar } as const
          const bytes = planar ? [1, 2, 42, 255] : [1, 42, 2, 255]
          yield {
            start: 2,
            length: 2,
            format,
            data: Uint8Array.from(truncate ? [1] : bytes),
            release,
          }
          yield { start: 4, length: 1, format, data: Uint8Array.of(3, 43), release }
        },
      }
    },
  }
  return { document, release }
}
const request = {
  datasetId: 'map',
  component: 1,
  axisId: 'energy',
  start: 2,
  fixedIndices: [
    { axisId: 'x', index: 4 },
    { axisId: 'y', index: 1 },
  ],
}
describe('bounded spectrum reads', () => {
  it.each([true, false])(
    'reads the selected component, no-data and calibrated offsets (planar %s)',
    async (planar) => {
      const { document, release } = cube(planar)
      const page = await readDatasetSeries(document, request, new AbortController().signal)
      expect([...page.x]).toEqual([11, 10.5, 10])
      expect([...page.y]).toEqual([42, Number.NaN, 43])
      expect(page).toMatchObject({ length: 5, xUnit: 'eV', yName: 'second', yUnit: 'counts' })
      expect(release).toHaveBeenCalledTimes(2)
    },
  )
  it('rejects malformed, unsupported or cancelled requests before reading samples', async () => {
    const { document, release } = cube(true)
    for (const invalid of [
      { component: 2 },
      { axisId: 'y' },
      { start: 5 },
      { fixedIndices: [] },
      {
        fixedIndices: [
          { axisId: 'x', index: 5 },
          { axisId: 'y', index: 0 },
        ],
      },
      {
        fixedIndices: [
          { axisId: 'x', index: 0 },
          { axisId: 'x', index: 1 },
        ],
      },
    ]) {
      await expect(
        readDatasetSeries(document, { ...request, ...invalid }, new AbortController().signal),
      ).rejects.toThrow()
    }
    await expect(readDatasetSeries(document, request, AbortSignal.abort())).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(release).not.toHaveBeenCalled()
  })
  it('releases incomplete data on a failed read', async () => {
    const { document, release } = cube(false, true)
    await expect(
      readDatasetSeries(document, request, new AbortController().signal),
    ).rejects.toThrow(/block format/)
    expect(release).toHaveBeenCalledOnce()
  })
})
