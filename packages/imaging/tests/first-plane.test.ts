import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type AxisDescriptor, type DatasetDescriptor, describeFile } from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'
import { defaultPlaneSelection } from '../src/descriptor.js'
import { ImagingWorkerClient, ImagingWorkerHost } from '../src/index.js'
import { HostWorker } from './open-files.js'

const first = (
  axes: readonly (readonly [id: string, name?: string, unit?: string])[],
  planeReads: DatasetDescriptor['capabilities']['planeReads'] = { kind: 'any-axis-pair' },
) => {
  const { displayAxes, fixedIndices } = defaultPlaneSelection({
    axes: axes.map(
      ([id, name, unit]): AxisDescriptor => ({
        id,
        kind: 'index',
        length: 9,
        coordinates: { type: 'index' },
        ...(name === undefined ? {} : { name }),
        ...(unit === undefined ? {} : { unit }),
      }),
    ),
    levels: [],
    capabilities: { regionReads: true, resolutionLevels: false, planeReads },
  } as unknown as DatasetDescriptor)
  return [...displayAxes, ...fixedIndices.map(({ axisId }) => axisId)]
}

describe('the first view of a file', () => {
  it('has longitude or x across, and latitude or y down', () => {
    expect(
      first([
        ['axis0', 'lat', 'degrees_north'],
        ['axis1', 'lon', 'degrees_east'],
      ]),
    ).toEqual(['axis1', 'axis0'])
    // A map for each hour is a stack of maps.
    expect(
      first([
        ['axis0', 'time', 'h'],
        ['axis1', 'latitude'],
        ['axis2', 'longitude'],
      ]),
    ).toEqual(['axis2', 'axis1', 'axis0'])
    expect(
      first([
        ['axis-0', 'y'],
        ['axis-1', 'x'],
        ['axis-2', 'Energy'],
      ]),
    ).toEqual(['axis-1', 'axis-0', 'axis-2'])
    expect(first([['z'], ['y'], ['x']])).toEqual(['x', 'y', 'z'])
  })

  it('shows a map with the coordinates of its file', async () => {
    const client = new ImagingWorkerClient(
      () => new HostWorker(new ImagingWorkerHost()) as unknown as Worker,
    )
    // Made for this test: 4 latitudes from 60 down, 6 longitudes from 10 up, 200 to 430 K.
    const bytes = readFileSync(join(import.meta.dirname, 'fixtures/lat-lon.nc'))
    const map = new File([new Uint8Array(bytes)], 'lat-lon.nc')
    const source = await client.openLocal([map], map, 1)
    const { dataset, selection } = await client.openDataset(source.documentId, '/temp', 1)
    expect(selection.displayAxes).toEqual(['axis1', 'axis0'])
    expect(dataset.axes).toMatchObject([
      { name: 'lat', unit: 'degrees_north', coordinates: { origin: 60, step: -0.5 } },
      { name: 'lon', unit: 'degrees_east', coordinates: { origin: 10, step: 0.25 } },
    ])
    // Degrees of latitude and of longitude make no common length.
    const description = describeFile(source, { dataset, selection })
    expect(description?.pixelSize).toEqual({ origin: 'file' })
    await client.closeSource(source.sourceId, 1)
  })

  it('keeps the order of the file when it does not name both', () => {
    expect(first([['axis0'], ['axis1']])).toEqual(['axis0', 'axis1'])
    expect(first([['axis0', 'y'], ['axis1']])).toEqual(['axis0', 'axis1'])
    expect(first([['y'], ['x']], { kind: 'ordered-axis-pairs', pairs: [['y', 'x']] })).toEqual([
      'y',
      'x',
    ])
  })
})
