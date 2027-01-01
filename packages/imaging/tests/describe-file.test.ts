import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describeFile, type FileDescription } from '@pji-workbench/contracts'
import { afterEach, describe, expect, it } from 'vitest'

import { ImagingWorkerClient, ImagingWorkerHost } from '../src/index.js'
import { enviFiles, HostWorker } from './open-files.js'

const client = new ImagingWorkerClient(
  () => new HostWorker(new ImagingWorkerHost()) as unknown as Worker,
)
const root = join(import.meta.dirname, '../../..')
const fileAt = (path: string, name: string) =>
  new File([new Uint8Array(readFileSync(join(root, path)))], name)

const opened: { sourceId: Parameters<typeof client.closeSource>[0] }[] = []
afterEach(async () => {
  for (const { sourceId } of opened.splice(0)) await client.closeSource(sourceId, 1)
})

async function open(...files: [File, ...File[]]) {
  const source = await client.openLocal(files, files[0], 1)
  opened.push(source)
  const { dataset, selection } = await client.openDataset(
    source.documentId,
    source.datasets[0]?.id ?? '',
    1,
  )
  const description = describeFile(source, { dataset, selection }) as FileDescription
  return { source, dataset, description }
}

/** A gray TIFF of 2 by 2 pixels with resolution tags, such as 271 per inch (2) or centimeter (3). */
function tiff(perUnit: number, unit: 2 | 3): File {
  const entries = [
    [256, 3, 2],
    [257, 3, 2],
    [258, 3, 8],
    [259, 3, 1],
    [262, 3, 1],
    [273, 4, 160],
    [277, 3, 1],
    [278, 3, 2],
    [279, 4, 4],
    [282, 5, 164],
    [283, 5, 164],
    [296, 3, unit],
  ] as const
  const view = new DataView(new ArrayBuffer(172))
  view.setUint16(0, 0x4949)
  view.setUint16(2, 42, true)
  view.setUint32(4, 8, true)
  view.setUint16(8, entries.length, true)
  entries.forEach(([tag, type, value], index) => {
    const at = 10 + 12 * index
    view.setUint16(at, tag, true)
    view.setUint16(at + 2, type, true)
    view.setUint32(at + 4, 1, true)
    view.setUint32(at + 8, value, true)
  })
  view.setUint32(164, perUnit, true)
  view.setUint32(168, 1, true)
  return new File([view.buffer], `gray-${perUnit}-${unit}.tif`)
}

describe('the description of a real file', () => {
  it('tells a resolution for printing from the pixel size of a detector', async () => {
    const print = (await open(tiff(271, 2))).description
    expect(print.pixelSize).toEqual({ origin: 'print-resolution', dpi: [271, 271] })
    expect(print.next).toEqual(['set-pixel-size', 'measure-region'])
    const detector = (await open(tiff(100, 3))).description
    expect(detector.pixelSize).toEqual({ origin: 'file', x: 100, y: 100, unit: 'µm' })
  })

  it('keeps the scale that microscope programs write beside the resolution tags', async () => {
    const tubulin = await open(
      fileAt('apps/science/public/examples/corpus/tubulin.tif', 'tubulin.tif'),
    )
    expect(tubulin.description).toMatchObject({
      content: { kind: 'stack', planes: 26 },
      pixelSize: { origin: 'file', unit: 'µm' },
      next: ['measure-region'],
    })
    expect(tubulin.description.pixelSize?.x).toBeCloseTo(1 / 29.215541, 9)
  })

  it('describes the Titan cube and finds its three lines in one pixel', async () => {
    const { source, dataset, description } = await open(
      fileAt('apps/science/public/examples/corpus/titan-ch3cn.fits', 'titan-ch3cn.fits'),
    )
    expect(description).toMatchObject({
      content: { kind: 'spectral-cube', length: 131, quantity: 'frequency' },
      axes: [
        { role: 'horizontal', unit: 'deg', offsetFrom: 'reference-pixel' },
        { role: 'vertical', unit: 'deg', offsetFrom: 'reference-pixel' },
        { role: 'spectral', unit: 'Hz', step: -244_140.625, direction: 'decreasing' },
      ],
      values: { units: ['Jy/beam'] },
      firstRow: 'top-as-in-file',
      next: ['read-spectrum', 'measure-region'],
    })
    const spectrum = await client.readSeries({
      sourceId: source.sourceId,
      documentId: source.documentId,
      generation: 1,
      datasetId: dataset.id,
      axisId: description.axes[2]?.id ?? '',
      component: 0,
      start: 0,
      fixedIndices: [
        { axisId: 'x', index: 24 },
        { axisId: 'y', index: 38 },
      ],
    })
    const y = [...spectrum.y]
    expect(y).toHaveLength(131)
    expect(Math.max(...y)).toBeCloseTo(0.457149, 6)
    const lines = y
      .map((value, plane) => ({ value, plane }))
      .filter(
        ({ value, plane }) => value >= Math.max(...y.slice(Math.max(0, plane - 4), plane + 5)),
      )
      .sort((a, b) => b.value - a.value)
      .slice(0, 3)
    expect(lines.map(({ plane }) => plane)).toEqual([9, 36, 119])
  })

  it('passes on the missing samples and the channels of an ENVI file', async () => {
    const [header, data] = enviFiles({ width: 3, height: 2, bands: 5 })
    const text = `${await header.text()}data ignore value = -1\n`
    const { description } = await open(new File([text], header.name), data)
    expect(description.values.missing).toEqual({ values: [-1] })
    expect(description.content).toMatchObject({ kind: 'spectral-cube', quantity: 'wavelength' })
  })
})
