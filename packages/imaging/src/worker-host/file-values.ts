import {
  type NormalizedScientificDatasetDescriptor,
  type NumericTile,
  type NumericTileSource,
  normalizeScientificDatasetDescriptor,
  normalizeScientificPlaneReadRequest,
  numericTileSampleOffset,
  rasterBlockToNumericTile,
  rasterSampleBytes,
  readRasterSample,
  resolveScientificPlaneComponents,
  type ScientificDataset,
  writeRasterSample,
} from 'purejsimage/scientific'

import { missingSamples, missingTest } from './missing-samples.js'

// Some files store counts with a scale, an offset and a unit, and mark missing samples with a number.
// The image, the measurements and the spectra read through this module. So one place has one value
// everywhere, and it is the value of a citation.

type Descriptor = NormalizedScientificDatasetDescriptor
type Place = Parameters<typeof resolveScientificPlaneComponents>[1]

/** What the stored samples of one component stand for. */
type Meaning = (sample: number) => number

export function hasScale({ axes, components }: Descriptor): boolean {
  return (
    components.some(({ conversion }) => conversion !== undefined) ||
    axes.some(({ entries }) => entries?.some(({ conversion }) => conversion !== undefined))
  )
}

function meanings(descriptor: Descriptor, place: Place): readonly Meaning[] {
  return resolveScientificPlaneComponents(descriptor, place).map(({ conversion }, component) => {
    const { scale, offset } = conversion ?? { scale: 1, offset: 0 }
    const isMissing = missingTest(descriptor, component)
    return (sample) => (isMissing(sample) ? Number.NaN : sample * scale + offset)
  })
}

/** The unit of the values, which is often not the unit of the counts. */
export function valueUnit({ axes, components }: Descriptor, component: number): string | undefined {
  const { conversion, unit } = components[component] ?? {}
  if (conversion !== undefined) return conversion.unit
  const units = new Set(
    axes.flatMap(({ entries }) => entries?.map((entry) => entry.conversion?.unit) ?? []),
  )
  units.delete(undefined)
  const [only] = units
  return units.size === 1 ? only : unit
}

function valuesDescriptor(descriptor: Descriptor): Descriptor {
  const {
    noDataValue: _value,
    otherNoDataValues: _others,
    noDataRange: _range,
    validRange: _valid,
    spatialReference,
    ...rest
  } = descriptor
  const { noData: _place, ...grid } = spatialReference ?? {}
  return normalizeScientificDatasetDescriptor({
    ...rest,
    ...(spatialReference === undefined ? {} : { spatialReference: grid }),
    sampleType: 'float64',
    axes: descriptor.axes.map((axis) =>
      axis.entries === undefined
        ? axis
        : { ...axis, entries: axis.entries.map(({ conversion: _rule, ...entry }) => entry) },
    ),
    components: descriptor.components.map(
      ({ conversion: _rule, unit: _unit, ...component }, index) => {
        const unit = valueUnit(descriptor, index)
        return { ...component, ...(unit === undefined ? {} : { unit }) }
      },
    ),
  })
}

/** The same dataset with values in place of counts. Missing samples are NaN. */
export function datasetWithValues(dataset: ScientificDataset): ScientificDataset {
  const stored = dataset.descriptor
  if (!hasScale(stored)) return dataset
  const { readSeries } = dataset
  return {
    descriptor: valuesDescriptor(stored),
    async *readPlane(request) {
      const { fixedIndices } = normalizeScientificPlaneReadRequest(stored, request)
      const rules = meanings(stored, fixedIndices)
      for await (const block of dataset.readPlane(request)) {
        const tile = rasterBlockToNumericTile(block, { targetSampleType: 'float64' })
        try {
          yield valuesBlock(tile, rules)
        } finally {
          tile.release()
        }
      }
    },
    ...(readSeries === undefined
      ? {}
      : {
          async *readSeries(request) {
            for await (const block of readSeries.call(dataset, request)) {
              const { start, length, format } = block
              const { channels, planar, sampleType } = format
              const bytes = rasterSampleBytes(sampleType)
              const data = new Uint8Array(length * channels * 8)
              try {
                const source = new DataView(
                  block.data.buffer,
                  block.data.byteOffset,
                  block.data.byteLength,
                )
                const target = new DataView(data.buffer)
                for (let index = 0; index < length; index += 1) {
                  const place = [
                    ...request.fixedIndices,
                    { axisId: request.axisId, index: start + index },
                  ]
                  const rules = meanings(stored, place)
                  for (let channel = 0; channel < channels; channel += 1) {
                    const at =
                      (planar ? channel * length + index : index * channels + channel) * bytes
                    const sample = readRasterSample(block.data, source, at, sampleType)
                    const value = rules[channel]?.(sample) ?? sample
                    writeRasterSample(target, (index * channels + channel) * 8, 'float64', value)
                  }
                }
              } finally {
                block.release?.()
              }
              yield {
                start,
                length,
                format: { sampleType: 'float64', channels, planar: false },
                data,
              }
            }
          },
        }),
  }
}

function valuesBlock(tile: NumericTile, rules: readonly Meaning[]) {
  const { x, y, width, height, componentCount: channels } = tile
  const stride = width * channels * 8
  const data = new Uint8Array(height * stride)
  const target = new DataView(data.buffer)
  for (let row = 0; row < height; row += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      const rule = rules[channel]
      for (let column = 0; column < width; column += 1) {
        const sample = Number(tile.data[numericTileSampleOffset(tile, column, row, channel)])
        const at = row * stride + (column * channels + channel) * 8
        writeRasterSample(target, at, 'float64', rule?.(sample) ?? sample)
      }
    }
  }
  return {
    x,
    y,
    width,
    height,
    stride,
    format: { sampleType: 'float64' as const, channels, planar: false },
    data,
  }
}

/** The same for the tiles of the image. */
export function tilesWithValues(source: NumericTileSource): NumericTileSource {
  const { descriptor } = source
  const scaled = hasScale(descriptor)
  if (!scaled && missingSamples(descriptor) === undefined) return source
  return {
    descriptor,
    async *readNumericTiles(request) {
      const rules = meanings(descriptor, request.fixedIndices)
      for await (const tile of source.readNumericTiles(request)) {
        const { x, y, width, height, componentCount } = tile
        // A count times a scale needs all digits. A count alone keeps its type.
        const sampleType = scaled || tile.sampleType !== 'float32' ? 'float64' : 'float32'
        const length = width * height * componentCount
        const data = sampleType === 'float32' ? new Float32Array(length) : new Float64Array(length)
        try {
          for (let component = 0; component < componentCount; component += 1) {
            const rule = rules[component]
            for (let row = 0; row < height; row += 1)
              for (let column = 0; column < width; column += 1) {
                const at = numericTileSampleOffset(tile, column, row, component)
                const sample = Number(tile.data[at])
                data[(row * width + column) * componentCount + component] = rule?.(sample) ?? sample
              }
          }
        } finally {
          tile.release()
        }
        yield {
          x,
          y,
          width,
          height,
          sampleType,
          componentCount,
          layout: 'interleaved',
          rowStrideElements: width * componentCount,
          data,
          release: () => undefined,
        }
      }
    },
  }
}
