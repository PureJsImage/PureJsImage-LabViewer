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
// The reviewed corpus. A new commit changes only these values.
const pinned = {
  commit: '24571da2',
  index: 'f92dbc855814df43ee803ec3ce09fa3153de8680096e97e7b2f950c053cf2360',
  cases: 525,
  gaps: 9,
  sizes: 4,
  verified: 493,
  regions: 605,
  samples: 10167179,
  probes: 30,
}
const index = readFileSync(join(corpus, 'generated/cases.jsonl'))
assert.equal(
  createHash('sha256').update(index).digest('hex'),
  pinned.index,
  `Expected PureJsImage-corpus ${pinned.commit}`,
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
  ['openexr', 'exr'],
  ['marccd', 'tiff'],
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
// Results that the corpus calculated from samples. This test compares samples.
const calculated = ['reduction', 'timeWindow', 'peakRatio', 'unavailableWindow']
function parseRegion(value: unknown) {
  const r = record(value)
  if (calculated.some((key) => r[key] !== undefined)) return []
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
          unit: a.unit === 'um' || a.unit === 'micrometer' ? 'µm' : a.unit,
          step: a.step,
          origin: a.origin,
          type: a.coordinateType,
        }
      }),
      displayAxes: list(s.displayAxes).map(string),
      fixedIndices: list(s.fixedIndices).map((raw) => {
        const fixed = record(raw)
        return { axisId: string(fixed.axisId), index: number(fixed.index) }
      }),
      level: number(s.resolutionLevel ?? 0),
      region: { x: number(s.x), y: number(s.y), width: number(s.width), height: number(s.height) },
      digest: r.sha256 === undefined ? undefined : string(r.sha256),
      values: list(r.values ?? []).map((v) => (v === null ? null : number(v))),
      unknown: [] as number[],
      tolerance: number(r.tolerance ?? 0),
      // The number that the file writes for a missing sample. The digest holds it.
      marker: undefined as number | undefined,
      valueUnit: undefined as string | undefined,
    },
  ]
}
type Region = ReturnType<typeof parseRegion>[number]

// The index holds samples in the order and form that other programs give.
// purejsimage 0.34.0 reads the cases below in a different, documented way.
// Each rule turns the expected samples. The comparison stays exact.
// Scans of probe microscopes now start with the top line.
const topLineFirst = (rows: number) => (r: Region) => {
  const y = r.displayAxes[1]
  assert(y !== undefined && r.digest === undefined)
  const row = r.values.length / r.region.height
  return {
    ...r,
    axes: [
      ...r.axes,
      { id: y, length: rows, unit: undefined, step: undefined, origin: undefined, type: undefined },
    ],
    region: { ...r.region, y: rows - r.region.y - r.region.height },
    values: Array.from({ length: r.region.height }, (_, i) =>
      r.values.slice((r.region.height - 1 - i) * row, (r.region.height - i) * row),
    ).flat(),
  }
}
// The unused fourth byte of a DM3 or DM4 color pixel is no longer a component.
function threeComponents(r: Region): Region {
  assert(r.values.every((value, i) => i % 4 !== 3 || value === 0))
  return { ...r, values: r.values.filter((_, i) => i % 4 !== 3) }
}
// FabIO puts values above 65,535 of these scanner files one pixel too early and
// leaves the marker 65,535 behind. The sample that it replaced is not known.
function overflowOnePixelLater(r: Region): Region {
  const large = r.values.map((value) => value !== null && value > 65535)
  return {
    ...r,
    values: r.values.map((value, i) =>
      i % r.region.width && large[i - 1] ? (r.values[i - 1] ?? null) : value,
    ),
    unknown: large.flatMap((value, i) =>
      value && !(i % r.region.width && large[i - 1]) ? [i] : [],
    ),
  }
}
// The sum of a position and half a size differs in its last digit.
const originOfY = (origin: number) => (r: Region) => ({
  ...r,
  axes: r.axes.map((axis) => (axis.id === 'y' ? { ...axis, origin } : axis)),
})
// The GRIB edition 1 reader gives NaN for a missing sample, not the marker 9999.
const missingIsNaN = (r: Region) => ({
  ...r,
  values: r.values.map((value) => (value === 9999 ? null : value)),
})
// The index holds the counts that a file stores. The Lab gives count * scale + offset in the unit of
// the file, and NaN for a missing sample. These numbers are written here as they are in the files.
interface Meaning {
  scale?: number
  offset?: number
  unit?: string
  missing?: readonly number[]
}
const valuesOf =
  ({ scale = 1, offset = 0, unit, missing = [] }: Meaning) =>
  (r: Region): Region => {
    assert(r.digest === undefined || (scale === 1 && offset === 0 && missing.length === 1))
    return {
      ...r,
      marker: missing[0],
      valueUnit: unit,
      values: r.values.map((value) =>
        value === null || missing.includes(value) ? null : value * scale + offset,
      ),
    }
  }
const readDifferently = new Map<string, (r: Region) => Region>([
  ['scientific/dm3/digitalmicrograph-2d-test-23-dm3', threeComponents],
  ['scientific/dm3/digitalmicrograph-3d-test-23-dm3', threeComponents],
  ['scientific/dm4/digitalmicrograph-2d-test-23-dm4', threeComponents],
  ['scientific/dm4/digitalmicrograph-3d-test-23-dm4', threeComponents],
  ['scientific/grib1/grib-sample-quikscat-grb', missingIsNaN],
  ['scientific/gsf/mancini-snom-633nm', originOfY(0.000040426304717294605)],
  ['scientific/igor-binary-wave/ibw-1-ibw', topLineFirst(512)],
  ['scientific/igor-binary-wave/sample-0-ibw', topLineFirst(512)],
  ['scientific/igor-binary-wave/spot-1-1000nm-ibw', topLineFirst(256)],
  ['scientific/jpk/jpk-1-jpk', topLineFirst(376)],
  ['scientific/jpk/jpk-2-jpk', topLineFirst(512)],
  ['scientific/mar345/fe3o4-023-101-mar2560', overflowOnePixelLater],
  ['scientific/mar345/lab6-260210-mar3450', overflowOnePixelLater],
  ['scientific/nanonis-sxm/a151216-123306-02602-sxm', topLineFirst(128)],
  ['scientific/grib2/grib-one-value-and-nodata-points-grb2', valuesOf({ missing: [9999] })],
  ['scientific/grib2/minimum-temperature-spatial', valuesOf({ missing: [9999] })],
  ['scientific/hdf5/hdf5-scale-offset-h5', valuesOf({ scale: 0.01, offset: 1.5 })],
  [
    'scientific/nanoscope/old-bruker-004',
    (r) => valuesOf({ scale: 0.10421081546813965, unit: 'nm' })(topLineFirst(256)(r)),
  ],
  [
    'scientific/nanoscope/plasmids-spm',
    (r) => valuesOf({ scale: 4.895030040577053e-7, unit: 'nm' })(topLineFirst(512)(r)),
  ],
  [
    'scientific/netcdf-4/packed-nc',
    valuesOf({ scale: 0.5, offset: 273.15, unit: 'K', missing: [-32768, -999, -998] }),
  ],
  ['scientific/nexrad-level2/kdmx-20240521', valuesOf({ missing: [0] })],
  [
    'scientific/nid/nid-1-nid',
    // 10.152 µm for the 32 bits of a count.
    (r) => valuesOf({ scale: 2.3636966943740846e-15, unit: 'm' })(topLineFirst(256)(r)),
  ],
  [
    'scientific/odim-h5/71-20181220-060628-pvol-h5',
    valuesOf({ scale: Math.fround(0.1), offset: -32, missing: [0] }),
  ],
  [
    'scientific/pds4/nafc0002-0667129561-000rasln0010052aut-04096-0a02i3j02-xml',
    valuesOf({ scale: 1e-5, missing: [0] }),
  ],
])
// purejsimage 0.34.0 does not read these files, or reads less than they hold.
// They run too and must fail for exactly this reason. They never count as a pass.
// Remove a line when the library reads the file.
const gaps = new Map([
  [
    'scientific/bcrf/hecn-indent-triboscan',
    'Expected Unicode BCRF with nm lateral and µm vertical units',
  ],
  ['scientific/nid/zno-phema-down-scan', 'NID requires a standard unrotated upward scan'],
  [
    'scientific/ome-tiff/visiview-companion-sg1-s1',
    'No registered scientific reader matched the resource',
  ],
  ['scientific/openexr/leaves', 'Deep OpenEXR data has variable sample counts'],
  ['scientific/openexr/trunks', 'Deep OpenEXR data has variable sample counts'],
  // The stylus profile has no coordinates. The pixel size of the area is 0.1 percent too small.
  ['scientific/opdx/eli-np-stylus-line', 'Shape or unit mismatch: x'],
  ['scientific/opdx/eli-np-vsi-damage', 'step mismatch: x'],
  ['scientific/sdf/hecn-indent-gwyddion', 'No registered scientific reader matched the resource'],
  ['scientific/x3p/mahr-ps10-profile', 'X3P support is limited to surface records'],
])
// The index says that these files give no pixel size, and the library reports one.
// This is a known difference, not a match. The test expects exactly this size and
// place in the file, and prints the reason, so a change in the library is noticed.
interface KnownSize {
  reason: string
  locators: Readonly<Record<string, string>>
  unit: string
  steps: Readonly<Record<string, number>>
}
const knownSizes = new Map<string, KnownSize>([
  ...['3', '13'].map(
    (n) =>
      [
        `scientific/tiff/lavender-petal-${n}`,
        {
          reason:
            'Wrong as a pixel size: 271 dpi is the size on paper. The scale bar gives 0.093 µm',
          locators: { x: 'tiff:ifd:0/tags:282,296', y: 'tiff:ifd:0/tags:283,296' },
          unit: 'µm',
          steps: { x: 93.7269372693727, y: 93.7269372693727 },
        },
      ] as const,
  ),
  [
    'scientific/fits/eagle-f656n',
    {
      reason:
        'The library applies the sky coordinates of the header, the reference leaves them out',
      locators: {},
      unit: 'deg',
      steps: { x: 0.00002765000311090941, y: 0.00002767500396887054 },
    },
  ],
  [
    'scientific/ims/mouse-pyramid',
    {
      reason: 'The library reads the extents of the image, the reference leaves them out',
      locators: {},
      unit: 'µm',
      steps: { x: 0.20716037735849055, y: 0.20716029510395706, z: 0.20716 },
    },
  ],
])
function parseCase(line: string) {
  const c = record(JSON.parse(line))
  const id = string(c.id)
  const privacy = record(c.privacy)
  if (
    c.domain !== 'scientific' ||
    !id.includes(filter) ||
    (privacy.reviewStatus !== 'not-required' && privacy.reviewStatus !== 'passed') ||
    privacy.containsHumanData !== false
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
  const change = readDifferently.get(id) ?? ((region: Region) => region)
  // A structural case has no reference samples. It must still open and draw.
  const regions =
    comparison.processing || comparison.method === 'structural'
      ? []
      : list(comparison.regions).flatMap(parseRegion).map(change)
  return [
    {
      id,
      readerId,
      files,
      entry: string(layout.entrypoint),
      directory: layout.kind === 'directory-tree',
      regions,
      knownSize: knownSizes.get(id),
    },
  ]
}
const cases = index.toString().trim().split('\n').flatMap(parseCase)
if (!filter) assert.equal(cases.length, pinned.cases)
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
    const hint = c.id.includes('angle-resolved-pol-spot') || c.readerId === 'purejsimage/astro-zarr'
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
    const open = async (datasetId: string) => {
      const result = await rpc('dataset.open', {
        documentId: source.documentId,
        datasetId,
        generation: 1,
      })
      if (result.kind !== 'dataset.opened') throw Error('Missing dataset')
      return result.payload
    }
    const handles = new Map<string, Awaited<ReturnType<typeof open>>>()
    const fallback = async () => {
      if (!plane) throw Error('Missing image and series')
      const d = await open(plane.id)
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
      if (r.valueUnit !== undefined && summary.components[0]?.unit !== r.valueUnit)
        throw Error(`Value unit mismatch: ${summary.components[0]?.unit}`)
      for (const axis of r.axes) {
        const a = summary.axes.find((v) => v.id === axis.id)
        if (!a || a.length !== axis.length || (axis.unit !== undefined && a.unit !== axis.unit))
          throw Error(`Shape or unit mismatch: ${axis.id}`)
        if (c.knownSize) {
          const step = c.knownSize.steps[axis.id]
          const locator = c.knownSize.locators[axis.id]
          const from = [a.calibration ?? []].flat().map((v) => v.locator)
          if (
            axis.type !== 'index' ||
            a.coordinates.type !== 'linear' ||
            a.coordinates.step !== step ||
            a.unit !== c.knownSize.unit ||
            (locator !== undefined && !from.some((v) => v === locator))
          )
            throw Error(`The known pixel size changed: ${axis.id}`)
        } else if (axis.type !== undefined && axis.type !== a.coordinates.type)
          throw Error(`Coordinate type mismatch: ${axis.id} ${axis.type} ${a.coordinates.type}`)
        for (const key of ['step', 'origin'] as const)
          if (
            axis[key] !== undefined &&
            (a.coordinates.type !== 'linear' || axis[key] !== a.coordinates[key])
          )
            throw Error(`${key} mismatch: ${axis.id}`)
      }
      const check = (i: number, value: number | undefined, probe = false) => {
        if (r.unknown.includes(i)) return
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
      // Digests cover big-endian samples of the stored type.
      const types = {
        uint8: [1, 0, 255],
        int8: [1, -128, 127],
        uint16: [2, 0, 65535],
        int16: [2, -32768, 32767],
        uint32: [4, 0, 4294967295],
        int32: [4, -2147483648, 2147483647],
        float32: [4, 0, 0],
        float64: [8, 0, 0],
      } as const
      const type = types[r.sampleType as keyof typeof types]
      const nativeSamples = (count: number) => {
        if (r.digest && !type) throw Error(`No digest check for ${r.sampleType}`)
        return r.digest ? new DataView(new ArrayBuffer(count * type[0])) : undefined
      }
      const store = (native: DataView, index: number, read: number | undefined) => {
        if (read === undefined) throw Error('Missing sample')
        if (read === r.marker) throw Error(`The marker ${read} is not a value`)
        const value = r.marker !== undefined && Number.isNaN(read) ? r.marker : read
        const [bytes, low, high] = type
        if (r.sampleType === 'float64') native.setFloat64(index * 8, value)
        else if (r.sampleType === 'float32') native.setFloat32(index * 4, value)
        else if (!Number.isInteger(value) || value < low || value > high)
          throw Error(`Invalid digest sample for ${r.sampleType}`)
        else if (bytes === 1) native.setUint8(index, value)
        else if (bytes === 2) native.setUint16(index * 2, value)
        else native.setUint32(index * 4, value)
      }
      const checkDigest = async (native: DataView<ArrayBuffer>) => {
        const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', native.buffer))
        if (Array.from(hash, (x) => x.toString(16).padStart(2, '0')).join('') !== r.digest)
          throw Error('Native sample digest mismatch')
        samples += native.byteLength / type[0]
      }
      if (r.displayAxes.length === 1) {
        const axis = summary.axes.find(({ id }) => id === r.displayAxes[0])
        const native = nativeSamples(width)
        if (!axis || (!native && width !== r.values.length) || x + width > axis.length)
          throw Error('Series shape mismatch')
        for (let offset = 0; offset < width; ) {
          const page = await rpc('series.read', {
            sourceId: source.sourceId,
            documentId: source.documentId,
            generation: source.generation,
            datasetId: summary.id,
            axisId: axis.id,
            component: 0,
            fixedIndices: r.fixedIndices,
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
            if (native) store(native, offset + i, page.payload.y[i])
            else check(offset + i, page.payload.y[i])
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
        if (native) await checkDigest(native)
      } else {
        const d = handles.get(summary.id) ?? (await open(summary.id))
        handles.set(summary.id, d)
        const channels = summary.components.length
        const count = width * height * channels
        const native = nativeSamples(count)
        if (!native && count !== r.values.length) throw Error('Component count mismatch')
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
              resolutionLevel: r.level,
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
              if (native) store(native, index, value)
              else check(index, value)
            }
          }
        }
        if (native) await checkDigest(native)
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
  known = 0,
  sizes = 0,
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
        const gap = gaps.get(c.id)
        if (gap !== undefined) {
          const message = await page.evaluate(checkCase, c).then(
            () => 'The library reads this file now. Remove it from the gaps.',
            (error: Error) => error.message.split('\n')[0] ?? '',
          )
          if (!message.includes(gap)) throw Error(message)
          known++
          console.log(JSON.stringify({ id: c.id, reader: c.readerId, kind: 'gap', reason: gap }))
          continue
        }
        const result = await page.evaluate(checkCase, c)
        probes += result.probes
        samples += result.samples
        regions += result.regions
        if (result.samples) verified++
        const knownDifference = c.knownSize?.reason
        if (knownDifference) sizes++
        console.log(JSON.stringify({ id: c.id, reader: c.readerId, ...result, knownDifference }))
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
    JSON.stringify({
      engine,
      cases: cases.length,
      failures,
      gaps: known,
      sizes,
      verified,
      regions,
      samples,
      probes,
    }),
  )
  if (failures) process.exitCode = 1
  else if (!filter) {
    assert.equal(known, pinned.gaps)
    assert.equal(sizes, pinned.sizes)
    // Do not count a missing series preview or a newly skipped region as a pass.
    assert(
      verified >= pinned.verified &&
        regions >= pinned.regions &&
        samples >= pinned.samples &&
        probes >= pinned.probes,
      'Pinned numerical coverage decreased',
    )
  }
} finally {
  await browser.close()
}
