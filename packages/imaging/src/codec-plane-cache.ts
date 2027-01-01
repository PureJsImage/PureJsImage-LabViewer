import {
  type NumericTile,
  type NumericTileReadRequest,
  type NumericTileSource,
  rasterSampleBytes,
  resolveNumericTileSource,
  type ScientificDataset,
  type ScientificPlaneReadRequest,
  writeRasterSample,
} from 'purejsimage/scientific'

const CODEC_ADAPTER_READER_IDS = new Set([
  'purejsimage/jpeg',
  'purejsimage/png',
  'purejsimage/webp',
  'purejsimage/bmp',
  'purejsimage/jp2',
])

export function usesCodecAdapterReader(readerId: string): boolean {
  return CODEC_ADAPTER_READER_IDS.has(readerId)
}

/**
 * JPEG and the other codec adapters can decode from the origin as 16-row bands
 * but reject many interior tiled requests. Cache one origin-decoded plane and
 * crop viewport tiles and analysis plane reads from it.
 */
export function wrapCodecAdapterDataset(
  dataset: ScientificDataset,
  readerId: string,
  cachedNumeric?: NumericTileSource,
): ScientificDataset {
  if (!usesCodecAdapterReader(readerId)) return dataset
  const cached =
    cachedNumeric ??
    cacheCodecAdapterPlane(resolveNumericTileSource(dataset, { targetSampleType: 'float32' }))
  const { sampleType } = dataset.descriptor
  return {
    descriptor: dataset.descriptor,
    async *readPlane(request: Readonly<ScientificPlaneReadRequest>) {
      for await (const tile of cached.readNumericTiles(request)) {
        try {
          yield numericTileToRasterBlock(tile, sampleType)
        } finally {
          tile.release()
        }
      }
    },
    ...(dataset.readSeries === undefined
      ? {}
      : {
          readSeries: (request) => {
            const readSeries = dataset.readSeries
            if (readSeries === undefined) throw new Error('Codec adapter lost its series reader')
            return readSeries.call(dataset, request)
          },
        }),
  }
}

/** So long the Worker can work without a look at its messages. */
const TURN_MILLISECONDS = 30

const nextTurn = (): Promise<void> =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(null)
  })

/** `closed` ends a decode that goes on for the next reader although the first one was cancelled. */
export function cacheCodecAdapterPlane(
  source: NumericTileSource,
  closed?: AbortSignal,
): NumericTileSource {
  // JPEG 2000 has smaller levels of the same picture. Each one is decoded once.
  const planes = new Map<number, Promise<CachedPlane>>()

  const load = (request: Readonly<NumericTileReadRequest>): Promise<CachedPlane> => {
    const level = request.resolutionLevel ?? 0
    let plane = planes.get(level)
    if (plane === undefined) {
      const { signal: _consumerSignal, ...sharedRequest } = request
      plane = materializePlane(source, sharedRequest, closed).catch((error: unknown) => {
        planes.delete(level)
        throw error
      })
      planes.set(level, plane)
    }
    return waitForSharedPlane(plane, request.signal)
  }

  return {
    descriptor: source.descriptor,
    ...(source.directSemantics === undefined ? {} : { directSemantics: source.directSemantics }),
    async *readNumericTiles(request) {
      const cached = await load(request)
      yield cropPlane(cached, request)
    },
  }
}

function waitForSharedPlane<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) return promise
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const cleanup = (): void => signal.removeEventListener('abort', onAbort)
    const onAbort = (): void => {
      cleanup()
      reject(signal.reason)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        cleanup()
        resolve(value)
      },
      (error: unknown) => {
        cleanup()
        reject(error)
      },
    )
  })
}

interface CachedPlane {
  readonly width: number
  readonly height: number
  readonly componentCount: number
  readonly data: Float32Array
}

async function materializePlane(
  source: NumericTileSource,
  request: Readonly<NumericTileReadRequest>,
  closed: AbortSignal | undefined,
): Promise<CachedPlane> {
  closed?.throwIfAborted()
  const width = axisLength(source, request.displayAxes[0], request.resolutionLevel)
  const height = axisLength(source, request.displayAxes[1], request.resolutionLevel)
  const componentCount = source.descriptor.components.length
  const data = new Float32Array(width * height * componentCount)
  let turned = performance.now()
  for await (const tile of source.readNumericTiles({
    ...request,
    x: 0,
    y: 0,
    width,
    height,
    targetSampleType: 'float32',
  })) {
    copyBand(data, width, tile)
    tile.release()
    // A large JPEG takes seconds. Another file, a cancel and a close do not wait for its end.
    if (performance.now() - turned < TURN_MILLISECONDS) continue
    await nextTurn()
    closed?.throwIfAborted()
    turned = performance.now()
  }
  return { width, height, componentCount, data }
}

function axisLength({ descriptor }: NumericTileSource, axisId: string, level = 0): number {
  const axis = descriptor.levels
    .find((candidate) => candidate.level === level)
    ?.axisLengths.find((candidate) => candidate.axisId === axisId)
  if (axis === undefined) throw new Error(`Missing axis ${axisId}`)
  return axis.length
}

function copyBand(plane: Float32Array, planeWidth: number, tile: NumericTile): void {
  if (!(tile.data instanceof Float32Array)) {
    throw new Error('Codec plane cache expected float32 tiles')
  }
  const components = tile.componentCount
  const rowElements = tile.width * components
  for (let row = 0; row < tile.height; row += 1) {
    const sourceStart = tile.rowStrideElements * row
    const destination = ((tile.y + row) * planeWidth + tile.x) * components
    plane.set(tile.data.subarray(sourceStart, sourceStart + rowElements), destination)
  }
}

function cropPlane(plane: CachedPlane, request: Readonly<NumericTileReadRequest>): NumericTile {
  const x = request.x ?? 0
  const y = request.y ?? 0
  const width = request.width ?? plane.width - x
  const height = request.height ?? plane.height - y
  const components = plane.componentCount
  const data = new Float32Array(width * height * components)
  for (let row = 0; row < height; row += 1) {
    const sourceStart = ((y + row) * plane.width + x) * components
    data.set(
      plane.data.subarray(sourceStart, sourceStart + width * components),
      row * width * components,
    )
  }
  return {
    x,
    y,
    width,
    height,
    sampleType: 'float32',
    componentCount: components,
    layout: 'interleaved',
    rowStrideElements: width * components,
    data,
    release: () => undefined,
  }
}

/** The samples with the type of the file. No picture has more than 16 bits, so float32 holds each one. */
function numericTileToRasterBlock(
  tile: NumericTile,
  sampleType: ScientificDataset['descriptor']['sampleType'],
) {
  if (!(tile.data instanceof Float32Array)) {
    throw new Error('Codec plane cache expected float32 tiles')
  }
  const channels = tile.componentCount
  const rowSamples = tile.width * channels
  const bytes = rasterSampleBytes(sampleType)
  const stride = rowSamples * bytes
  const data = new Uint8Array(tile.height * stride)
  const target = new DataView(data.buffer)
  for (let row = 0; row < tile.height; row += 1) {
    const sourceStart = tile.rowStrideElements * row
    const samples = tile.data.subarray(sourceStart, sourceStart + rowSamples)
    if (sampleType === 'uint8') data.set(samples, row * stride)
    else
      for (let index = 0; index < rowSamples; index += 1)
        writeRasterSample(target, row * stride + index * bytes, sampleType, samples[index] ?? 0)
  }
  return {
    x: tile.x,
    y: tile.y,
    width: tile.width,
    height: tile.height,
    stride,
    format: { sampleType, channels, planar: false },
    data,
  }
}
