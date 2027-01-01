// Draws the small pictures of all examples from the files that the Lab serves, and from the code
// that makes the generated images.
// Run: node --experimental-transform-types packages/imaging/scripts/make-example-thumbnails.ts
// It needs a purejsimage version that reads MI height files and PDF pictures (0.34.0).
import { readFile, writeFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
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

import type { GeneratedSampleId } from '../src/worker-host/source-rpc.js'

// The sources name each other with the ending .js, as the built files do.
registerHooks({
  resolve: (name, context, next) => {
    try {
      return next(name, context)
    } catch (error) {
      if (!/^\..*\.js$/u.test(name)) throw error
      return next(name.replace(/\.js$/u, '.ts'), context)
    }
  },
})
const { generatedSampleDefinition, sampleValues } = await import(
  new URL('../src/worker-host/source-rpc.ts', import.meta.url).href
)

const library = createImageLibrary([jpegCodec])
const WIDTH = 400
const HEIGHT = 300
const examples = new URL('../../../apps/science/public/examples/', import.meta.url)
const served = new URL('corpus/', examples)
const real = new URL('real/', examples)
const output = new URL('thumbnails/', examples)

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

async function scientificPlane(
  name: string,
  reader: string,
  index?: number,
  folder = served,
): Promise<Plane> {
  const bytes = await readFile(new URL(name, folder))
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

/** Takes the grain out of a picture that is shown much smaller than its file. */
function smooth({ width, height, values }: Plane, sigma: number): Plane {
  const reach = Math.ceil(3 * sigma)
  const weights = Array.from({ length: 2 * reach + 1 }, (_, index) =>
    Math.exp(-((index - reach) ** 2) / (2 * sigma ** 2)),
  )
  const along = (source: Float64Array, across: boolean): Float64Array =>
    source.map((_, index) => {
      const [x, y] = [index % width, Math.floor(index / width)]
      let [sum, total] = [0, 0]
      for (const [step, weight] of weights.entries()) {
        const column = across ? x + step - reach : x
        const row = across ? y : y + step - reach
        if (column < 0 || row < 0 || column >= width || row >= height) continue
        sum += weight * (source[row * width + column] ?? 0)
        total += weight
      }
      return sum / total
    })
  return { width, height, values: along(along(values, true), false) }
}

/** The first plane of an image that the Lab makes itself. */
function generated(id: GeneratedSampleId): Plane {
  const { width, height } = generatedSampleDefinition(id)
  return { width, height, values: Float64Array.from(sampleValues(width, height, id)) }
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

// The whole lower gold particle with its lattice fringes. The full field looks like noise on a card.
await draw(
  'gold-hrtem-crop',
  smooth(await scientificPlane('gold-hrtem-crop.gsf', 'purejsimage/gsf'), 1.5),
  { x: 176, y: 444, width: 432, height: 324 },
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

const gsf = (name: string): Promise<Plane> => scientificPlane(name, 'purejsimage/gsf', 0, real)
await draw('e-coli-sem', await gsf('e-coli-sem.gsf'), { x: 0, y: 0, width: 528, height: 396 }, 72)
await draw(
  'hela-cells-3709',
  await gsf('hela-cells-3709.gsf'),
  { x: 8, y: 180, width: 680, height: 510 },
  72,
)
await draw('hhv6-em', await gsf('hhv6-em.gsf'), { x: 0, y: 0, width: 720, height: 540 }, 72)
await draw('hela-z', await gsf('hela-z.gsf'), { x: 0, y: 60, width: 300, height: 225 }, 80)
await draw(
  'leica-branching',
  await scientificPlane('leica-branching.nrrd', 'purejsimage/nrrd', 0, real),
  { x: 0, y: 64, width: 512, height: 384 },
  78,
)

/** An original JPEG keeps its colors. */
async function shrink(name: string, source: string, crop: Crop, quality: number): Promise<void> {
  const image = await library.open(await readFile(new URL(source, real)))
  const jpeg = await image
    .crop(crop)
    .resize({ width: WIDTH, height: HEIGHT })
    .jpeg({ quality })
    .toUint8Array()
  await writeFile(new URL(`${name}.jpg`, output), jpeg)
  console.log(`${name}.jpg ${jpeg.byteLength} bytes`)
}
await shrink('e-coli-color', 'e-coli-sem.jpg', { x: 0, y: 0, width: 528, height: 396 }, 72)
await shrink(
  'staph-aureus-sem',
  'staph-aureus-sem.jpg',
  { x: 0, y: 0, width: 1880, height: 1410 },
  72,
)

const field = { x: 0, y: 0, width: 2048, height: 1536 }
await draw('calibrated-particles', generated('generated.calibrated-particles'), field, 70)
await draw('touching-particles', generated('generated.touching-particles'), field, 70)
await draw('batch-particles', generated('generated.batch-particles'), field, 70)
await draw(
  'periodic-lattice',
  generated('generated.periodic-lattice'),
  { x: 0, y: 0, width: 384, height: 288 },
  75,
)
await draw(
  'afm-tilted-surface',
  generated('generated.afm-tilted-surface'),
  { x: 0, y: 0, width: 1024, height: 768 },
  80,
)
await draw(
  'drifting-stack',
  generated('generated.drifting-stack'),
  { x: 0, y: 8, width: 64, height: 48 },
  80,
)

/** Each sample as a block of 40 pixels, as the Lab draws it. */
function blocks({ width, height, values }: Plane): Plane {
  const wide = width * 40
  return {
    width: wide,
    height: height * 40,
    values: Float64Array.from(
      { length: wide * height * 40 },
      (_, index) =>
        values[
          Math.floor(Math.floor(index / wide) / 40) * width + Math.floor((index % wide) / 40)
        ] ?? 0,
    ),
  }
}
await draw(
  'linked-eds',
  blocks(
    await scientificPlane(
      'image.gsf',
      'purejsimage/gsf',
      0,
      new URL('../../../apps/science/public/registered-control/', import.meta.url),
    ),
  ),
  { x: 0, y: 10, width: 400, height: 300 },
  80,
)
