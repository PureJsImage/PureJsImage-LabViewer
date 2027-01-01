import { EVIDENCE_LIMITS, EvidenceError, type Region } from '@pji-workbench/contracts'
import type { ScientificDataset } from 'purejsimage/scientific'

export type Rgba = Uint8ClampedArray<ArrayBuffer>

/** Copies the red, green and blue samples of a drawn page. */
export async function readPagePixels(
  dataset: ScientificDataset,
  width: number,
  height: number,
  signal: AbortSignal,
): Promise<Rgba> {
  const rgba = new Uint8ClampedArray(width * height * 4).fill(255)
  for await (const block of dataset.readPlane({
    displayAxes: ['x', 'y'],
    fixedIndices: [],
    signal,
  })) {
    try {
      signal.throwIfAborted()
      const samples = new Uint8Array(
        block.data.buffer,
        block.data.byteOffset,
        block.data.byteLength,
      )
      for (let row = 0; row < block.height; row += 1) {
        let from = row * block.stride
        let to = ((block.y + row) * width + block.x) * 4
        for (let x = 0; x < block.width; x += 1, from += 3, to += 4) {
          rgba[to] = samples[from] ?? 0
          rgba[to + 1] = samples[from + 1] ?? 0
          rgba[to + 2] = samples[from + 2] ?? 0
        }
      }
    } finally {
      block.release?.()
    }
  }
  return rgba
}

export interface PicturePlan {
  /** In pixels of the stored picture. It grows to whole cells of `reduction`. */
  readonly region: Region
  readonly width: number
  readonly height: number
  readonly reduction: number
  /** The smaller size that the library decodes. Each level halves both sides. */
  readonly level: number
}

/** The smallest copy of a picture that still has a stored pixel or more for each one of the view. */
export function planPicture(
  size: Readonly<{ width: number; height: number }>,
  levels: number,
  wanted: Region | undefined,
  fit: Readonly<{ width: number; height: number }> | undefined,
): PicturePlan {
  const asked = wanted ?? { x: 0, y: 0, ...size }
  if (asked.x + asked.width > size.width || asked.y + asked.height > size.height)
    throw new EvidenceError('INVALID_PAYLOAD', 'region lies outside the stored picture')
  const most = fit
    ? Math.max(1, Math.floor(Math.max(asked.width / fit.width, asked.height / fit.height)))
    : 1
  const level = Math.min(levels - 1, Math.floor(Math.log2(most)))
  const reduction = Math.floor(most / 2 ** level) * 2 ** level
  const start = (at: number) => Math.floor(at / reduction) * reduction
  const end = (at: number, side: number) => Math.min(side, Math.ceil(at / reduction) * reduction)
  const x = start(asked.x)
  const y = start(asked.y)
  const region = {
    x,
    y,
    width: end(asked.x + asked.width, size.width) - x,
    height: end(asked.y + asked.height, size.height) - y,
  }
  const width = Math.ceil(region.width / reduction)
  const height = Math.ceil(region.height / reduction)
  if (width * height > EVIDENCE_LIMITS.maxPicturePixels)
    throw new EvidenceError(
      'LIMIT_EXCEEDED',
      `This picture has ${width * height} pixels and the limit is ${EVIDENCE_LIMITS.maxPicturePixels}. Ask for a part or a smaller copy.`,
    )
  return { region, width, height, reduction, level }
}

/** Reads a stored picture for the screen. Each pixel of a smaller copy is the mean of its cell. */
export async function readPicturePixels(
  dataset: ScientificDataset,
  plan: PicturePlan,
  signal: AbortSignal,
): Promise<Rgba> {
  const { region, width, height, reduction, level } = plan
  const channels = dataset.descriptor.components.length
  const scale = 2 ** level
  const cell = reduction / scale
  const left = region.x / scale
  const top = region.y / scale
  const rgba = new Uint8ClampedArray(width * height * 4)
  // Sums of one row of cells: colors by their opacity, opacity, number of samples.
  const sums = cell === 1 ? undefined : new Float64Array(width * 5)
  let current = 0
  const finishRow = () => {
    if (!sums) return
    for (let x = 0; x < width; x += 1) {
      const from = x * 5
      const to = (current * width + x) * 4
      const opacity = sums[from + 3] ?? 0
      const count = sums[from + 4] ?? 0
      for (let color = 0; color < 3; color += 1)
        rgba[to + color] = opacity ? (sums[from + color] ?? 0) / opacity : 255
      rgba[to + 3] = count ? opacity / count : 0
    }
    sums.fill(0)
  }
  const blocks = dataset.readPlane({
    displayAxes: ['x', 'y'],
    fixedIndices: [],
    x: left,
    y: top,
    width: Math.ceil(region.width / scale),
    height: Math.ceil(region.height / scale),
    resolutionLevel: level,
    signal,
  })
  for await (const block of blocks) {
    try {
      signal.throwIfAborted()
      const samples = new Uint8Array(
        block.data.buffer,
        block.data.byteOffset,
        block.data.byteLength,
      )
      for (let row = 0; row < block.height; row += 1) {
        let from = row * block.stride
        const y = block.y + row - top
        if (!sums) {
          let to = (y * width + block.x - left) * 4
          for (let x = 0; x < block.width; x += 1, from += channels, to += 4) {
            rgba[to] = samples[from] ?? 0
            rgba[to + 1] = samples[from + 1] ?? 0
            rgba[to + 2] = samples[from + 2] ?? 0
            rgba[to + 3] = channels === 4 ? (samples[from + 3] ?? 0) : 255
          }
          continue
        }
        const target = Math.floor(y / cell)
        if (target !== current) {
          finishRow()
          current = target
        }
        for (let x = 0; x < block.width; x += 1, from += channels) {
          const to = Math.floor((block.x - left + x) / cell) * 5
          const opacity = channels === 4 ? (samples[from + 3] ?? 0) : 255
          sums[to] = (sums[to] ?? 0) + (samples[from] ?? 0) * opacity
          sums[to + 1] = (sums[to + 1] ?? 0) + (samples[from + 1] ?? 0) * opacity
          sums[to + 2] = (sums[to + 2] ?? 0) + (samples[from + 2] ?? 0) * opacity
          sums[to + 3] = (sums[to + 3] ?? 0) + opacity
          sums[to + 4] = (sums[to + 4] ?? 0) + 1
        }
      }
    } finally {
      block.release?.()
    }
  }
  finishRow()
  return rgba
}
