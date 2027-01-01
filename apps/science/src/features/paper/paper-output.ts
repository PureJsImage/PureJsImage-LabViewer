import type { CitationJson } from '@pji-workbench/contracts'

import type { Choice } from './paper-session.js'
import { choiceName, PAGE_REGION, STORED_PICTURE } from './paper-words.js'

/** Gives a file to the person. Nothing leaves the device. */
export function saveFile(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  // Some browsers read the address after the click.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** The JSON of the library as it is, with one block that says what the Lab showed. */
export function citationFile(
  citation: CitationJson,
  choice: Choice,
  credit: string | undefined,
): Blob {
  const lab = {
    kind: choice.kind === 'page-region' ? PAGE_REGION : STORED_PICTURE,
    name: choiceName(choice),
    ...(credit ? { credit } : {}),
  }
  return new Blob([`${JSON.stringify({ ...citation, lab }, null, 2)}\n`], {
    type: 'application/json',
  })
}

/** Opaque pixels come back from this PNG exactly as they are here. */
export async function pngOf(pixels: {
  readonly rgba: Uint8ClampedArray<ArrayBuffer>
  readonly width: number
  readonly height: number
}): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = pixels.width
  canvas.height = pixels.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This browser has no canvas for a picture of this size.')
  context.putImageData(new ImageData(pixels.rgba, pixels.width, pixels.height), 0, 0)
  return toBlob(canvas)
}

export function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('The browser could not make a picture of this size.'))
    }, 'image/png')
  })
}
