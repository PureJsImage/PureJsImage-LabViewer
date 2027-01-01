// Reads every enabled corpus example through the real Worker host, from the served bytes.
import { readFile } from 'node:fs/promises'
import { type OpenedDatasetDescriptor, rpcRequest } from '@pji-workbench/contracts'
import { ImagingWorkerHost, PUREJSIMAGE_PACKAGE_VERSION } from '@pji-workbench/imaging'
import { resolveExampleFixture } from '@pji-workbench/test-corpus'
import { describe, expect, it } from 'vitest'

import fixture from '../../../packages/test-corpus/tests/fixtures/corpus-examples.json' with {
  type: 'json',
}

interface Opened {
  readonly dataset: OpenedDatasetDescriptor
  read(
    x: number,
    y: number,
    width: number,
    height: number,
    plane?: number,
  ): Promise<readonly number[]>
}

// purejsimage before 0.34.0 refuses the scan direction of the MI height map.
const [, minor = 0] = PUREJSIMAGE_PACKAGE_VERSION.split('.').map(Number)
const readsHeightMap = minor >= 34

async function withExample(id: string, check: (opened: Opened) => Promise<void>): Promise<void> {
  const { locator } = resolveExampleFixture(id)
  if (locator.kind !== 'bundled') throw new Error(`${id} is not a file example.`)
  const bytes = await readFile(new URL(`../public/${locator.path}`, import.meta.url))
  const host = new ImagingWorkerHost({
    baseUrl: 'https://lab.invalid/',
    fetch: async () => new Response(bytes),
  })
  try {
    const { response } = await host.handle(
      rpcRequest('open', 'source.open-bundled', {
        generation: 1,
        path: locator.path,
        name: locator.name,
        size: locator.size,
        sha256: locator.sha256,
        mediaType: locator.mediaType,
      }),
    )
    if (!response.ok) throw new Error(response.error.message)
    if (response.kind !== 'source-bundled.opened') throw new Error(response.kind)
    const { dataset } = response.payload
    await check({
      dataset,
      read: async (x, y, width, height, plane) => {
        const third = dataset.dataset.axes[2]
        const { response: tile } = await host.handle(
          rpcRequest(`tile-${x}-${y}-${plane}`, 'tile.request', {
            datasetHandleId: dataset.handleId,
            generation: 1,
            tileId: 'check',
            displayAxes: dataset.selection.displayAxes,
            fixedIndices: third === undefined ? [] : [{ axisId: third.id, index: plane ?? 0 }],
            resolutionLevel: 0,
            component: 0,
            mapping: { mode: 'linear', range: 'manual', minimum: 0, maximum: 1 },
            region: { x, y, width, height },
            priority: 'visible',
          }),
        )
        if (!tile.ok) throw new Error(tile.error.message)
        if (tile.kind !== 'tile.ready') throw new Error(tile.kind)
        return Array.from(tile.payload.values)
      },
    })
  } finally {
    await host.dispose()
  }
}

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length

/** Every region that the corpus case measured, read from the file that the Lab serves. */
async function expectCorpusRegions(id: keyof typeof fixture.cases, opened: Opened): Promise<void> {
  const entry = fixture.cases[id]
  const regions = 'regions' in entry ? entry.regions : []
  expect(regions.length).toBeGreaterThan(0)
  for (const region of regions) {
    const plane = (region.fixedIndices as readonly Readonly<{ index: number }>[])[0]?.index
    const values = await opened.read(region.x, region.y, region.width, region.height, plane)
    expect(values).toHaveLength(region.values.length)
    // The height map is float64. A tile may carry float32.
    for (const [index, expected] of region.values.entries())
      expect(values[index]).toBeCloseTo(expected, 6)
  }
}

const lengths = (dataset: OpenedDatasetDescriptor) =>
  dataset.dataset.axes.map(({ length }) => length)

describe('corpus examples in the imaging Worker', () => {
  it('reads the gold crop with its pixel size and the mean of the example rectangle', async () => {
    await withExample('sytwu.gold-hrtem', async (opened) => {
      expect(lengths(opened.dataset)).toEqual([768, 768])
      expect(opened.dataset.dataset.axes[0]).toMatchObject({
        unit: 'm',
        coordinates: { step: 2.0245514810091145e-11 },
      })
      await expectCorpusRegions('sytwu.gold-hrtem', opened)
      expect(mean(await opened.read(340, 560, 96, 96))).toBeCloseTo(663.1775114999878, 6)
    })
  })

  it.runIf(readsHeightMap)('reads heights of the grid in µm without a pixel size', async () => {
    await withExample('rankl.keysight-grid', async (opened) => {
      expect(lengths(opened.dataset)).toEqual([256, 256])
      expect(opened.dataset.dataset.axes[0]?.unit).toBeUndefined()
      expect(opened.dataset.dataset.components[0]?.unit).toBe('µm')
      await expectCorpusRegions('rankl.keysight-grid', opened)
      expect(mean(await opened.read(110, 80, 20, 20))).toBeCloseTo(0.9651, 4)
    })
  })

  it.runIf(!readsHeightMap)('says that this purejsimage version cannot open the grid', async () => {
    await expect(withExample('rankl.keysight-grid', async () => {})).rejects.toThrow(
      'scan-up MI topography',
    )
  })

  it('reads the Titan cube with its peak at frequency 9, pixel 24, 38', async () => {
    await withExample('cordiner.titan-ch3cn', async (opened) => {
      expect(lengths(opened.dataset)).toEqual([51, 51, 131])
      expect(opened.dataset.dataset.components[0]?.unit).toBe('Jy/beam')
      await expectCorpusRegions('cordiner.titan-ch3cn', opened)
      expect((await opened.read(24, 38, 1, 1, 9))[0]).toBeCloseTo(0.45714855194091797, 7)
      expect(Math.max(...(await opened.read(0, 0, 51, 51, 9)))).toBeCloseTo(0.457149, 6)
    })
  })

  it('reads the stack with its plane distance and brightest plane', async () => {
    await withExample('morone.tubulin', async (opened) => {
      expect(lengths(opened.dataset)).toEqual([256, 256, 26])
      expect(opened.dataset.dataset.axes[2]).toMatchObject({
        unit: 'µm',
        coordinates: { step: 0.1444818 },
      })
      await expectCorpusRegions('morone.tubulin', opened)
      const means: number[] = []
      for (let plane = 0; plane < 26; plane += 1)
        means.push(mean(await opened.read(0, 0, 256, 256, plane)))
      expect(means.indexOf(Math.max(...means))).toBe(15)
      expect(means[15]).toBeCloseTo(13.104843139648438, 9)
      expect(mean(means)).toBeCloseTo(10.376797602726864, 9)
    })
  })
})
