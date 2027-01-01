import type { DisplayMapping, Region } from '@pji-workbench/contracts'
import { formatOpenSourceError } from '@pji-workbench/workbench-core'

import { loadPlaneSample } from '../../display-range.js'
import { createScienceImagingWorkerClient } from '../../imaging-client.js'

export interface SecondImage {
  readonly name: string
  readonly width: number
  readonly height: number
  readonly picture: HTMLCanvasElement
}

/** 64 MB of pixels. A larger image belongs into the image view, which reads only what it shows. */
const LARGEST_IMAGE = 4_096 * 4_096
const TILE = 512
const AT_THE_SAME_TIME = 4

const TOO_LARGE = 'This image is too large to compare here. Open it on its own.'

/**
 * Reads the first plane of a file as a picture. It has a Worker of its own that stops afterwards,
 * so the image behind the paper stays open as it was.
 */
export async function readSecondImage(file: File, signal: AbortSignal): Promise<SecondImage> {
  const client = createScienceImagingWorkerClient()
  try {
    await client.initialize()
    const source = await client.openLocal([file], file, 1, signal)
    const summary = source.datasets.find(
      ({ capabilities }) => capabilities.planeReads.kind !== 'none',
    )
    if (!summary) throw new Error('This file has no image.')
    const { dataset, handleId, selection } = await client.openDataset(
      source.documentId,
      summary.id,
      source.generation,
      signal,
    )
    const [width = 0, height = 0] = selection.displayAxes.map(
      (axis) => dataset.axes.find(({ id }) => id === axis)?.length,
    )
    if (width < 1 || height < 1) throw new Error('This file has no image.')
    if (width * height > LARGEST_IMAGE) throw new Error(TOO_LARGE)
    let tileId = 0
    const read = (region: Region, mapping: DisplayMapping) => {
      tileId += 1
      return client.requestTile(
        {
          tileId: `second-${tileId}`,
          datasetHandleId: handleId,
          generation: source.generation,
          displayAxes: selection.displayAxes,
          fixedIndices: selection.fixedIndices,
          resolutionLevel: 0,
          component: 0,
          mapping,
          region,
          priority: 'visible',
        },
        signal,
      )
    }
    const colors: Partial<DisplayMapping> =
      dataset.components.length >= 3 ? { bands: { red: 0, green: 1, blue: 2 } } : {}
    // Bytes show as they are stored. All other numbers need the range of the plane.
    const range =
      dataset.sampleType === 'uint8'
        ? { minimum: 0, maximum: 255 }
        : (
            await loadPlaneSample(width, height, async (region) => {
              const { values } = await read(region, { mode: 'linear', range: 'auto' })
              return values
            })
          ).range
    const mapping: DisplayMapping = { mode: 'linear', range: 'manual', ...range, ...colors }
    const picture = document.createElement('canvas')
    picture.width = width
    picture.height = height
    const context = picture.getContext('2d')
    const regions: Region[] = []
    for (let y = 0; y < height; y += TILE)
      for (let x = 0; x < width; x += TILE)
        regions.push({ x, y, width: Math.min(TILE, width - x), height: Math.min(TILE, height - y) })
    const draw = async (): Promise<void> => {
      for (let region = regions.pop(); region; region = regions.pop()) {
        const tile = await read(region, mapping)
        const pixels = new ImageData(new Uint8ClampedArray(tile.rgba), tile.width, tile.height)
        context?.putImageData(pixels, region.x, region.y)
      }
    }
    await Promise.all(Array.from({ length: AT_THE_SAME_TIME }, draw))
    return { name: file.name, width, height, picture }
  } catch (error) {
    signal.throwIfAborted()
    throw new Error(formatOpenSourceError(error))
  } finally {
    client.dispose()
  }
}
