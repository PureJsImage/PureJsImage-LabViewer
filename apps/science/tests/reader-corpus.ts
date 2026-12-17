import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import type { WorkerResponse } from '@pji-workbench/contracts'
import { chromium, firefox, type Page, webkit } from '@playwright/test'
import { build } from 'vite'

// Explicit offline corpus run. Only the pinned, reviewed index determines
// children of the blob store. Never serve a directory or send a specimen.
const root = resolve(import.meta.dirname, '../../..')
const corpus = resolve(process.env.PJI_CORPUS ?? join(root, '../PureJsImage-corpus'))
const library = process.env.PJI_LIBRARY
const filter = process.env.PJI_CASE ?? ''
const engine = process.env.PJI_BROWSER ?? 'chromium'
const index = readFileSync(join(corpus, 'generated/cases.jsonl'))
assert.equal(
  createHash('sha256').update(index).digest('hex'),
  '70a9cc29af320bf1371678c01166c8288e90dcb5626469e462cd3f0f4ebdbb58',
  'Expected PureJsImage-corpus 395ce216',
)
const readers = new Set(
  readFileSync(join(root, 'docs/reader-smoke.tsv'), 'utf8')
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => line.split('\t')[0]),
)
const aliases = new Map([
  ['dm3', 'digital-micrograph'],
  ['dm4', 'digital-micrograph'],
  ['netcdf-4', 'netcdf4'],
])
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected object')
  return Object.fromEntries(Object.entries(value))
}
function list(value: unknown): unknown[] {
  assert(Array.isArray(value))
  return value
}
function string(value: unknown) {
  assert(typeof value === 'string')
  return value
}
function number(value: unknown) {
  assert(typeof value === 'number' && Number.isFinite(value))
  return value
}
function parseRegion(value: unknown) {
  const r = record(value)
  if (r.reduction || r.timeWindow) return []
  // The Lab display exposes floating-point samples. A 64-bit integer
  // digest cannot be reconstructed without losing information.
  if (r.sha256 && (r.sampleType === 'int64' || r.sampleType === 'uint64')) return []
  const s = record(r.selection)
  return [
    {
      id: r.dataset === undefined ? null : string(r.dataset),
      sampleType: string(r.sampleType),
      axes: list(r.axes ?? []).map((value) => {
        const a = record(value)
        return {
          id: string(a.id),
          length: number(a.length),
          unit: a.unit,
          step: a.step,
          origin: a.origin,
        }
      }),
      displayAxes: list(s.displayAxes).map(string),
      fixedIndices: list(s.fixedIndices).map((raw) => {
        const fixed = record(raw)
        return { axisId: string(fixed.axisId), index: number(fixed.index) }
      }),
      region: { x: number(s.x), y: number(s.y), width: number(s.width), height: number(s.height) },
      digest: r.sha256 === undefined ? undefined : string(r.sha256),
      values: list(r.values ?? []).map((v) => (v === null ? null : number(v))),
      tolerance: number(r.tolerance ?? 0),
    },
  ]
}
function parseCase(line: string) {
  const c = record(JSON.parse(line))
  const id = string(c.id)
  if (
    c.domain !== 'scientific' ||
    !id.includes(filter) ||
    record(c.privacy).reviewStatus !== 'not-required'
  )
    return []
  const family = string(record(c.format).family)
  const readerId = `purejsimage/${aliases.get(family) ?? family}`
  if (!readers.has(readerId)) return []
  const files = list(c.assets).map((value) => {
    const a = record(value)
    return { name: string(a.path), hash: string(a.sha256), size: number(a.bytes) }
  })
  if (files.length > 256 || files.reduce((n, a) => n + a.size, 0) > 150000000) return []
  const layout = record(c.layout)
  const comparison = record(record(c.expected).comparison)
  const regions = comparison.processing ? [] : list(comparison.regions).flatMap(parseRegion)
  return [
    {
      id,
      readerId,
      files,
      entry: string(layout.entrypoint),
      directory: layout.kind === 'directory-tree',
      regions,
    },
  ]
}
const cases = index.toString().trim().split('\n').flatMap(parseCase)
if (!filter) assert.equal(cases.length, 388)
assert(cases.length > 0, 'No matching reviewed cases')
if (process.argv.includes('--list')) {
  for (const c of cases) console.log(c.id)
  process.exit(0)
}
type Case = (typeof cases)[number]
const checked = new Set<string>()
async function blobPath({ hash, size }: Case['files'][number]) {
  assert(/^[a-f0-9]{64}$/.test(hash))
  const path = ['assets/vendored', '.cache/blobs']
    .map((dir) => join(corpus, dir, 'sha256', hash.slice(0, 2), hash))
    .find((p) => existsSync(p))
  assert(path, `Missing local corpus blob ${hash}`)
  assert.equal(statSync(path).size, size)
  if (!checked.has(hash)) {
    const digest = createHash('sha256')
    for await (const chunk of createReadStream(path)) digest.update(chunk)
    assert.equal(digest.digest('hex'), hash)
    checked.add(hash)
  }
  return path
}

async function checkCase(c: Case) {
  const selected = document.querySelector('input')?.files
  if (!selected || selected.length !== c.files.length) throw Error('Wrong number of inputs')
  const files = c.files.map(({ name, size }, i) => ({
    id: `file-${i}`,
    name,
    relativePath: name,
    size,
    type: '',
    lastModified: 1,
    blob: selected.item(i),
  }))
  const primary = files.find((f) => f.name === c.entry) ?? files[0]
  if (!primary) throw Error('Missing input')
  const worker = new Worker('/reader.js', { type: 'module' })
  async function rpc(kind: string, payload: unknown) {
    return new Promise<Extract<WorkerResponse, { ok: true }>>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error(`${kind} timeout`)), 10000)
      worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        clearTimeout(timer)
        if (data.ok) resolve(data)
        else reject(Error(`${kind}: ${data.error.message}`))
      }
      worker.onerror = (e) => {
        clearTimeout(timer)
        reject(Error(e.message))
      }
      worker.postMessage({ kind, payload, schemaVersion: 2, requestId: kind })
    })
  }
  try {
    const start = performance.now()
    const ome = c.readerId === 'purejsimage/ome-zarr'
    const hint =
      c.readerId === 'purejsimage/hspy' ||
      c.id.includes('angle-resolved-pol-spot') ||
      c.readerId === 'purejsimage/astro-zarr'
    const opened = await rpc(
      !ome
        ? 'source.open-local'
        : c.directory
          ? 'source.open-ome-zarr-directory'
          : 'source.open-ome-zarr-zip',
      {
        generation: 1,
        primaryId: primary.id,
        files,
        ...(hint ? { readerId: c.readerId } : {}),
        ...(c.readerId === 'purejsimage/astro-zarr'
          ? { arrayPath: files.some((f) => f.name.includes('/flux/')) ? 'flux' : 'SKY' }
          : {}),
        ...(ome && c.directory
          ? { storeRoot: primary.name.split('/').slice(0, -1).join('/') }
          : {}),
      },
    )
    if (opened.kind !== 'source.opened' || opened.payload.reader.id !== c.readerId)
      throw Error('Reader mismatch')
    const source = opened.payload
    let samples = 0,
      regions = 0,
      probes = 0,
      planes = 0
    const preview = source.seriesPreview
    const plane = source.datasets.find((d) => d.capabilities.planeReads.kind !== 'none')
    const fallback = async () => {
      if (!plane) throw Error('Missing image and series')
      const result = await rpc('dataset.open', {
        documentId: source.documentId,
        datasetId: plane.id,
        generation: 1,
      })
      if (result.kind !== 'dataset.opened') throw Error('Missing dataset')
      const d = result.payload
      const response = await rpc('tile.request', {
        tileId: 'origin',
        datasetHandleId: d.handleId,
        generation: 1,
        ...d.selection,
        component: 0,
        mapping: { mode: 'linear', range: 'auto' },
        region: { x: 0, y: 0, width: 1, height: 1 },
        priority: 'visible',
      })
      if (response.kind !== 'tile.ready' || response.payload.values.length !== 1)
        throw Error('No origin sample')
    }
    for (const r of c.regions) {
      const summary = r.id ? source.datasets.find((d) => d.id === r.id) : source.datasets[0]
      if (!summary || summary.sampleType !== r.sampleType)
        throw Error(`Dataset or sample type mismatch: ${r.id}`)
      for (const axis of r.axes) {
        const a = summary.axes.find((v) => v.id === axis.id)
        if (!a || a.length !== axis.length || (axis.unit !== undefined && a.unit !== axis.unit))
          throw Error(`Shape or unit mismatch: ${axis.id}`)
        for (const key of ['step', 'origin'] as const)
          if (
            axis[key] !== undefined &&
            (a.coordinates.type !== 'linear' || axis[key] !== a.coordinates[key])
          )
            throw Error(`${key} mismatch: ${axis.id}`)
      }
      const check = (i: number, value: number | undefined, probe = false) => {
        const expected = r.values[i]
        if (
          expected === undefined ||
          value === undefined ||
          !(expected === null ? Number.isNaN(value) : Math.abs(value - expected) <= r.tolerance)
        )
          throw Error(`Sample ${i} expected ${expected} received ${value}`)
        if (probe) probes++
        else samples++
      }
      const { width, height, x } = r.region
      if (r.displayAxes.length === 1) {
        const axis = summary.axes[0]
        if (!axis || width !== r.values.length || x + width > axis.length)
          throw Error('Series shape mismatch')
        for (let offset = 0; offset < width; ) {
          const page = await rpc('series.read', {
            sourceId: source.sourceId,
            documentId: source.documentId,
            generation: source.generation,
            datasetId: summary.id,
            axisId: axis.id,
            component: 0,
            fixedIndices: [],
            start: x + offset,
          })
          if (
            page.kind !== 'series.ready' ||
            page.payload.length !== axis.length ||
            !page.payload.y.length
          )
            throw Error('Missing series page')
          const calibration = r.axes.find((a) => a.id === axis.id)
          if (typeof calibration?.unit === 'string' && page.payload.xUnit !== calibration.unit)
            throw Error('Series coordinate unit mismatch')
          const count = Math.min(width - offset, page.payload.y.length)
          for (let i = 0; i < count; i++) {
            check(offset + i, page.payload.y[i])
            if (
              typeof calibration?.origin === 'number' &&
              typeof calibration.step === 'number' &&
              page.payload.x[i] !== calibration.origin + (x + offset + i) * calibration.step
            )
              throw Error('Series coordinate mismatch')
            if (
              preview &&
              !plane &&
              x + offset + i < preview.y.length &&
              !Object.is(preview.y[x + offset + i], page.payload.y[i])
            )
              throw Error('Series preview mismatch')
          }
          offset += count
        }
      } else {
        const result = await rpc('dataset.open', {
          documentId: source.documentId,
          datasetId: summary.id,
          generation: 1,
        })
        if (result.kind !== 'dataset.opened') throw Error('Missing dataset')
        const d = result.payload
        const channels = summary.components.length
        const count = width * height * channels
        const digest = r.digest
        const bytesPerSample = r.sampleType === 'float64' ? 8 : 4
        const native = digest ? new DataView(new ArrayBuffer(count * bytesPerSample)) : undefined
        if (!digest && count !== r.values.length) throw Error('Component count mismatch')
        const rowsPerTile = Math.floor((512 * 512) / width)
        if (!rowsPerTile) throw Error('Region too wide')
        for (let top = 0; top < height; top += rowsPerTile) {
          const rows = Math.min(rowsPerTile, height - top)
          for (let component = 0; component < channels; component++) {
            const response = await rpc('tile.request', {
              tileId: `tile-${regions}-${component}-${top}`,
              datasetHandleId: d.handleId,
              generation: 1,
              displayAxes: r.displayAxes,
              fixedIndices: r.fixedIndices,
              resolutionLevel: 0,
              component,
              mapping: { mode: 'linear', range: 'auto' },
              region: { ...r.region, y: r.region.y + top, height: rows },
              priority: 'visible',
            })
            if (
              response.kind !== 'tile.ready' ||
              response.payload.width !== width ||
              response.payload.height !== rows ||
              response.payload.values.length !== width * rows
            )
              throw Error('Tile shape mismatch')
            for (let i = 0; i < width * rows; i++) {
              const index = (top * width + i) * channels + component
              const value = response.payload.values[i]
              if (!native) check(index, value)
              else if (value === undefined) throw Error('Missing sample')
              else if (r.sampleType === 'float64') native.setFloat64(index * 8, value)
              else if (
                r.sampleType === 'int32' &&
                Number.isInteger(value) &&
                value >= -2147483648 &&
                value <= 2147483647
              )
                native.setInt32(index * 4, value)
              else if (
                r.sampleType === 'uint32' &&
                Number.isInteger(value) &&
                value >= 0 &&
                value <= 4294967295
              )
                native.setUint32(index * 4, value)
              else throw Error(`Invalid digest sample for ${r.sampleType}`)
            }
          }
        }
        if (native) {
          const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', native.buffer))
          if (Array.from(hash, (x) => x.toString(16).padStart(2, '0')).join('') !== digest)
            throw Error('Native tile digest mismatch')
          samples += count
        }
        // Re-read the central reference pixel through the spectrum API.
        // Report overlap separately so it never inflates the sample total.
        const reads = summary.capabilities.seriesReads
        if (!native && reads) {
          const col = Math.floor(width / 2),
            row = Math.floor(height / 2)
          const coordinates = [
            ...r.fixedIndices,
            ...r.displayAxes.map((axisId, i) => ({
              axisId,
              index: i === 0 ? x + col : r.region.y + row,
            })),
          ]
          for (const axis of summary.axes) {
            if (
              axis.kind !== 'spectral' ||
              (reads.kind === 'axes' && !reads.axes.includes(axis.id))
            )
              continue
            const band = coordinates.find((item) => item.axisId === axis.id)
            if (!band) throw Error('Missing spectral index')
            const probe = await rpc('series.read', {
              sourceId: source.sourceId,
              documentId: source.documentId,
              generation: source.generation,
              datasetId: summary.id,
              axisId: axis.id,
              component: 0,
              fixedIndices: coordinates.filter((item) => item.axisId !== axis.id),
              start: band.index,
            })
            if (probe.kind !== 'series.ready' || probe.payload.length !== axis.length)
              throw Error('Missing pixel spectrum')
            check((row * width + col) * channels, probe.payload.y[0], true)
          }
        }
        planes++
      }
      regions++
    }
    if (!preview && !planes) await fallback()
    if (preview && !preview.y.length) throw Error('Empty preview')
    return {
      regions,
      samples,
      probes,
      kind: preview ? 'series' : 'tile',
      ms: Math.round(performance.now() - start),
    }
  } finally {
    worker.terminate()
  }
}

// Resolve only public package exports. A local test build never replaces
// installed dependencies or writes to the deployment directory.
const local = library ? createRequire(resolve(library, 'package.json')) : undefined
const output = await build({
  root: join(root, 'apps/science'),
  configFile: false,
  logLevel: 'error',
  plugins: local
    ? [
        {
          name: 'local-public-exports',
          enforce: 'pre',
          resolveId(id) {
            if (id === 'purejsimage' || id.startsWith('purejsimage/')) return local.resolve(id)
          },
        },
      ]
    : [],
  build: {
    modulePreload: false,
    write: false,
    copyPublicDir: false,
    rollupOptions: {
      input: join(root, 'apps/science/src/imaging-worker-entry.ts'),
      output: { entryFileNames: 'reader.js' },
    },
  },
})
const scripts = new Map<string, string>()
for (const bundle of Array.isArray(output) ? output : [output]) {
  if (!('output' in bundle)) throw Error('Expected a production build')
  for (const item of bundle.output)
    if (item.type === 'chunk') scripts.set(`/${item.fileName}`, item.code)
}
const browserType =
  engine === 'chromium'
    ? chromium
    : engine === 'firefox'
      ? firefox
      : engine === 'webkit'
        ? webkit
        : undefined
assert(browserType, 'Use chromium, firefox or webkit')
const browser = await browserType.launch(
  engine === 'chromium' ? { channel: 'chrome', chromiumSandbox: true } : {},
)
let failures = 0,
  probes = 0,
  regions = 0,
  samples = 0,
  verified = 0
async function run(page: Page) {
  const server = createServer((request, response) => {
    if (request.url === '/') {
      response.writeHead(200, {
        'Content-Type': 'text/html',
        'Content-Security-Policy': "default-src 'self'; connect-src 'none'",
      })
      response.end('<input type=file multiple>')
      return
    }
    const code = scripts.get(request.url ?? '')
    response.writeHead(code ? 200 : 404, { 'Content-Type': 'text/javascript' })
    response.end(code)
  })
  await new Promise<void>((resolve, reject) =>
    server.on('error', reject).listen(0, '127.0.0.1', resolve),
  )
  try {
    const address = server.address()
    assert(address && typeof address === 'object')
    await page.goto(`http://127.0.0.1:${address.port}/`)
    for (const c of cases) {
      try {
        await page.locator('input').setInputFiles(await Promise.all(c.files.map(blobPath)))
        const result = await page.evaluate(checkCase, c)
        probes += result.probes
        samples += result.samples
        regions += result.regions
        if (result.samples) verified++
        console.log(JSON.stringify({ id: c.id, reader: c.readerId, ...result }))
      } catch (error) {
        failures++
        console.error(
          JSON.stringify({
            id: c.id,
            reader: c.readerId,
            error: error instanceof Error ? error.message.split('\n')[0] : 'failed',
          }),
        )
      }
    }
  } finally {
    server.close()
  }
}
try {
  await run(await browser.newPage())
  console.log(
    JSON.stringify({ engine, cases: cases.length, failures, verified, regions, samples, probes }),
  )
  if (failures) process.exitCode = 1
  else if (!filter) {
    // Do not count a missing series preview or a newly skipped region as a pass.
    assert(
      verified >= 378 && regions >= 385 && samples >= 1188415 && probes >= 14,
      'Pinned numerical coverage decreased',
    )
  }
} finally {
  await browser.close()
}
