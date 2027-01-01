// Draws the thumbnails of the five example files from the files that the Lab serves.
// Run: node packages/imaging/scripts/make-example-thumbnails.ts
// It needs a purejsimage version that reads MI height files and PDF pictures (0.34.0).
import { readFile, writeFile } from 'node:fs/promises'
import { createImageLibrary } from 'purejsimage'
import { jpegCodec } from 'purejsimage/codecs/jpeg'
import { openPdf } from 'purejsimage/readers/pdf'
import {
  createScientificLibrary,
  readRasterSample,
  type ScientificDataset,
} from 'purejsimage/scientific'
import {
  createScientificFileContext,
  loadScientificBrowserReader,
} from 'purejsimage/scientific/browser'

const library = createImageLibrary([jpegCodec])
const WIDTH = 400
const HEIGHT = 300
const served = new URL('../../../apps/science/public/examples/corpus/', import.meta.url)
const output = new URL('../../../apps/science/public/examples/thumbnails/', import.meta.url)

/** Part of one plane in source pixels. The shape is always 4:3. */
interface Crop {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

interface Plane {
  readonly width: number
  readonly height: number
  readonly values: Float64Array
}

async function readPlane(dataset: ScientificDataset, index?: number): Promise<Plane> {
  const [x, y] = [dataset.descriptor.axes[0], dataset.descriptor.axes[1]]
  if (x === undefined || y === undefined) throw new Error('The dataset has no image axes.')
  const third = dataset.descriptor.axes[2]
  const values = new Float64Array(x.length * y.length)
  for await (const block of dataset.readPlane({
    displayAxes: [x.id, y.id],
    fixedIndices: third === undefined ? [] : [{ axisId: third.id, index: index ?? 0 }],
    resolutionLevel: 0,
  })) {
    const view = new DataView(block.data.buffer, block.data.byteOffset, block.data.byteLength)
    const bytes = block.data.byteLength / ((block.data.byteLength / block.stride) * block.width)
    for (let row = 0; row < block.height; row += 1)
      for (let column = 0; column < block.width; column += 1) {
        // A color picture gives its first channel. The paper panels are gray.
        values[(block.y + row) * x.length + block.x + column] = readRasterSample(
          block.data,
          view,
          row * block.stride + column * bytes,
          block.format.sampleType,
        )
      }
    block.release?.()
  }
  return { width: x.length, height: y.length, values }
}

async function scientificPlane(name: string, reader: string, index?: number): Promise<Plane> {
  const bytes = await readFile(new URL(name, served))
  const context = createScientificFileContext(new File([bytes], name))
  const document = await createScientificLibrary({
    readers: [await loadScientificBrowserReader(reader)],
  }).open(context)
  const id = document.datasets[0]?.id
  if (id === undefined) throw new Error(`${name} has no dataset.`)
  const plane = await readPlane(await document.openDataset(id), index)
  await document.close?.()
  return plane
}

/** The stored picture of Figure 2, on page 4 of the paper. */
async function figureTwo(): Promise<Plane> {
  const pdf = await openPdf(await readFile(new URL('plos-0232992.pdf', served)))
  const figure = pdf.pictures.findIndex(({ page, width }) => page === 4 && width > 2_000)
  if (figure < 0) throw new Error('Figure 2 was not found on page 4.')
  return readPlane(await pdf.select({ dataset: figure }))
}

/** Mean of the source area under each target pixel, or linear steps between samples to enlarge. */
function resample(plane: Plane, crop: Crop): Float64Array {
  const target = new Float64Array(WIDTH * HEIGHT)
  const scale = crop.width / WIDTH
  const at = (x: number, y: number): number =>
    plane.values[
      Math.min(plane.height - 1, Math.max(0, y)) * plane.width +
        Math.min(plane.width - 1, Math.max(0, x))
    ] ?? 0
  for (let row = 0; row < HEIGHT; row += 1)
    for (let column = 0; column < WIDTH; column += 1) {
      const left = crop.x + column * scale
      const top = crop.y + row * scale
      let value = 0
      if (scale > 1) {
        let weights = 0
        for (let y = Math.floor(top); y < top + scale; y += 1)
          for (let x = Math.floor(left); x < left + scale; x += 1) {
            const weight =
              (Math.min(y + 1, top + scale) - Math.max(y, top)) *
              (Math.min(x + 1, left + scale) - Math.max(x, left))
            value += at(x, y) * weight
            weights += weight
          }
        value /= weights
      } else {
        const x = left + scale / 2 - 0.5
        const y = top + scale / 2 - 0.5
        const [x0, y0] = [Math.floor(x), Math.floor(y)]
        const [fx, fy] = [x - x0, y - y0]
        value =
          (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) +
          (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
      }
      target[row * WIDTH + column] = value
    }
  return target
}

/** Gray picture that ignores the darkest and brightest 0.5 percent. */
async function draw(name: string, plane: Plane, crop: Crop, quality: number): Promise<void> {
  const values = resample(plane, crop)
  const sorted = Float64Array.from(values).sort()
  const low = sorted[Math.floor(sorted.length * 0.005)] ?? 0
  const high = sorted[Math.floor(sorted.length * 0.995)] ?? 1
  const gray = Uint8Array.from(values, (value) =>
    Math.max(0, Math.min(255, Math.round((255 * (value - low)) / (high - low || 1)))),
  )
  const jpeg = await library
    .fromRaw(gray, { width: WIDTH, height: HEIGHT, format: 'gray8' })
    .jpeg({ quality })
    .toUint8Array()
  await writeFile(new URL(`${name}.jpg`, output), jpeg)
  console.log(`${name}.jpg ${jpeg.byteLength} bytes`)
}

// One gold particle with clear lattice fringes, not the whole field.
await draw(
  'gold-hrtem-crop',
  await scientificPlane('gold-hrtem-crop.gsf', 'purejsimage/gsf'),
  { x: 228, y: 508, width: 320, height: 240 },
  72,
)
await draw(
  'image_7',
  await scientificPlane('image_7.mi', 'purejsimage/mi'),
  { x: 0, y: 32, width: 256, height: 192 },
  75,
)
// Channel 9, counted from 0, holds the brightest sample of the cube.
await draw(
  'titan-ch3cn',
  await scientificPlane('titan-ch3cn.fits', 'purejsimage/fits', 9),
  { x: 0, y: 6, width: 51, height: 38.25 },
  85,
)
// Cut from panel A of Figure 2, the petal cells with their arrows. The credit says so.
await draw('plos-0232992', await figureTwo(), { x: 140, y: 16, width: 948, height: 711 }, 70)
// Plane 15, counted from 0, is the brightest plane.
await draw(
  'tubulin',
  await scientificPlane('tubulin.tif', 'purejsimage/tiff', 15),
  { x: 0, y: 32, width: 256, height: 192 },
  75,
)
