import { scientificDatasetCharacteristics } from 'purejsimage/analysis'
import { normalizeRoi } from 'purejsimage/analysis/roi'
import type { OperationDefinition, OperationJsonObject } from 'purejsimage/operations'
import {
  normalizeScientificDatasetDescriptor,
  numericTileSampleOffset,
  resolveNumericTileSource,
  type ScientificDataset,
} from 'purejsimage/scientific'
import { describe, expect, it } from 'vitest'

import { advancedMaterialsOperationDefinitions } from '../src/advanced-definitions.js'
import { createAdvancedMaterialsProvider } from '../src/advanced-provider.js'
import { MATERIALS_OPERATION_IDS } from '../src/catalog.js'
import { materialsOperationDefinitions } from '../src/definitions.js'
import { createDenseScientificDataset } from '../src/dense-dataset.js'
import { createMaterialsAnalysisProvider } from '../src/provider.js'
import { segmentationOperationDefinitions } from '../src/segmentation-definitions.js'
import { createSegmentationAnalysisProvider } from '../src/segmentation-provider.js'

// A source can mark missing samples with one value, a list, a range to leave
// out, limits of the valid range and a marker in its map information.
const markers = {
  noDataValue: -1,
  otherNoDataValues: [7],
  noDataRange: [50, 60] as const,
  validRange: [0, 100] as const,
}
const source = normalizeScientificDatasetDescriptor({
  schemaVersion: 1,
  sampleType: 'float32',
  axes: [
    { id: 'x', kind: 'space', length: 4, coordinates: { type: 'index' } },
    { id: 'y', kind: 'space', length: 2, coordinates: { type: 'index' } },
  ],
  components: [{ id: 'value', kind: 'intensity' }],
  levels: [
    {
      level: 0,
      axisLengths: [
        { axisId: 'x', length: 4 },
        { axisId: 'y', length: 2 },
      ],
    },
  ],
  capabilities: {
    regionReads: true,
    resolutionLevels: false,
    planeReads: { kind: 'any-axis-pair' },
  },
  spatialReference: {
    crs: { kind: 'unknown' },
    pixelInterpretation: 'pixel-is-area',
    pixelToModel: [1, 0, 0, 0, 1, 0],
    bounds: { minX: 0, minY: 0, maxX: 4, maxY: 2 },
    noData: { kind: 'scalar', value: 0 },
  },
  ...markers,
})
// Valid: 1, 99 and 20. Missing: -1, 7, 55, 200 and 0.
const samples = Float32Array.of(1, -1, 7, 55, 200, 99, 0, 20)
const axes = { displayAxes: ['x', 'y'], fixedIndices: [] }

function definitionOf(id: string): OperationDefinition {
  const definition = [
    ...materialsOperationDefinitions,
    ...segmentationOperationDefinitions,
    ...advancedMaterialsOperationDefinitions,
  ].find(({ descriptor }) => descriptor.id === id)
  if (definition === undefined) throw new Error(`Unknown operation ${id}.`)
  return definition
}

function parametersOf(definition: OperationDefinition, values: object): OperationJsonObject {
  const normalized = definition.normalizeParameters?.({
    ...axes,
    ...values,
  } as OperationJsonObject)
  if (!normalized?.valid || normalized.value === undefined)
    throw new Error(JSON.stringify(normalized?.issues))
  return normalized.value as OperationJsonObject
}

function outputOf(id: string, values: object) {
  const definition = definitionOf(id)
  const inferred = definition.inferOutputShapes?.({
    parameters: parametersOf(definition, values),
    inputs: [scientificDatasetCharacteristics(source), {}],
  })
  if (!inferred?.valid) throw new Error(JSON.stringify(inferred?.issues))
  return (inferred.value as unknown as readonly [{ descriptor: typeof source }])[0].descriptor
}

async function run(id: string, values: object): Promise<number[]> {
  const definition = definitionOf(id)
  for (const provider of [
    createMaterialsAnalysisProvider(),
    createSegmentationAnalysisProvider(),
    createAdvancedMaterialsProvider(),
  ]) {
    const implementation = (await provider.prepare())?.implementations.find(
      ({ descriptor }) => descriptor.operationId === id,
    )
    if (implementation === undefined) continue
    const roi = normalizeRoi(
      {
        schemaVersion: 1,
        id: 'whole',
        axisIds: ['x', 'y'],
        fixedIndices: [],
        coordinateSpace: 'pixel',
        geometry: { kind: 'rectangle', x: 0, y: 0, width: 4, height: 2 },
      },
      source,
    )
    const owned = await implementation.execute({
      descriptor: definition.descriptor,
      parameters: parametersOf(definition, values),
      inputs: [createDenseScientificDataset(source, samples).dataset, roi],
      plannedInputCharacteristics: [scientificDatasetCharacteristics(source), {}],
      provider: { id: 'test', version: 1, kind: 'reference', buildFingerprint: 'test' },
      implementation: implementation.descriptor,
      signal: new AbortController().signal,
    })
    const output = owned[0]?.value as ScientificDataset
    const result: number[] = []
    for await (const tile of resolveNumericTileSource(output).readNumericTiles({
      displayAxes: ['x', 'y'],
      fixedIndices: [],
      resolutionLevel: 0,
      x: 0,
      y: 0,
      width: 4,
      height: 2,
    })) {
      for (let y = 0; y < tile.height; y += 1)
        for (let x = 0; x < tile.width; x += 1)
          result[(tile.y + y) * 4 + tile.x + x] = Number(
            tile.data[numericTileSampleOffset(tile, x, y, 0)],
          )
      tile.release()
    }
    for (const value of owned) await value.release()
    return result
  }
  throw new Error(`No provider for ${id}.`)
}

const nan = Number.NaN

describe('missing samples of the source', () => {
  it.each([
    ['threshold', MATERIALS_OPERATION_IDS.thresholdReference, axes],
    ['distance map', MATERIALS_OPERATION_IDS.distanceTransform, axes],
    ['labels', MATERIALS_OPERATION_IDS.watershed, axes],
    ['constant', MATERIALS_OPERATION_IDS.addConstant, { value: 1 }],
    ['filter', MATERIALS_OPERATION_IDS.median, { radius: 1 }],
  ])('leaves the markers out of a new %s', (_name, id, parameters) => {
    const output = outputOf(id, parameters)
    for (const field of Object.keys(markers)) expect(output).not.toHaveProperty(field)
    expect(output.spatialReference?.noData).toBeUndefined()
  })

  it('keeps the markers when samples only move', () => {
    const output = outputOf(MATERIALS_OPERATION_IDS.flip, { ...axes, direction: 'horizontal' })
    expect(output).toMatchObject(markers)
    expect(output.spatialReference?.noData).toEqual({ kind: 'scalar', value: 0 })
  })

  it('moves missing samples unchanged', async () => {
    expect(await run(MATERIALS_OPERATION_IDS.flip, { ...axes, direction: 'horizontal' })).toEqual([
      55, 7, -1, 1, 20, 0, 99, 200,
    ])
  })

  it('calculates no value for a missing sample', async () => {
    expect(await run(MATERIALS_OPERATION_IDS.addConstant, { value: 1 })).toEqual([
      2,
      nan,
      nan,
      nan,
      nan,
      100,
      nan,
      21,
    ])
  })

  it('leaves missing samples out of a filter', async () => {
    const values = await run(MATERIALS_OPERATION_IDS.maximum, {
      radius: 1,
      boundary: 'clamp',
      invalidPolicy: 'ignore',
    })
    expect(Math.max(...values.filter((value) => !Number.isNaN(value)))).toBe(99)
  })

  it('puts missing samples into the background of a threshold', async () => {
    expect(
      await run(MATERIALS_OPERATION_IDS.thresholdReference, {
        ...axes,
        component: 0,
        method: 'manual',
        lower: 0,
        upper: 1000,
        noDataPolicy: 'background',
      }),
    ).toEqual([1, 0, 0, 0, 0, 1, 0, 1])
  })

  it('leaves missing heights out of a surface correction', async () => {
    const parameters = { ...axes, component: 0, correction: 'subtract-mean' }
    expect(await run(MATERIALS_OPERATION_IDS.surfaceCorrect, parameters)).toEqual([
      -39,
      nan,
      nan,
      nan,
      nan,
      59,
      nan,
      -20,
    ])
  })

  it('converts missing samples to NaN and drops limits that no longer fit', async () => {
    const parameters = { sampleType: 'float32', mode: 'scale', inputMinimum: 0, inputMaximum: 100 }
    const output = outputOf(MATERIALS_OPERATION_IDS.convert, parameters)
    for (const field of ['otherNoDataValues', 'noDataRange', 'validRange'])
      expect(output).not.toHaveProperty(field)
    const values = await run(MATERIALS_OPERATION_IDS.convert, parameters)
    expect(values.map((value) => Number.isNaN(value))).toEqual(
      Array.from(samples, (value) => ![1, 99, 20].includes(value)),
    )
  })
})
