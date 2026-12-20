// The local launcher includes this module in packages/imaging/src only in its packed checkout.
import type {
  RegisteredCounts,
  RegisteredMeasurementRequest,
  RegisteredMeasurementResponse,
  RegisteredOverview,
  RegisteredPixel,
} from '@pji-workbench/contracts'
import {
  createRegisteredBundle,
  mapPoint,
  openRegisteredBundle,
  openRegisteredMeasurement,
  parseRegisteredRequest,
  type RegisteredArrays,
  type RegisteredPlan,
  readMeasurementZip,
  verifyRegisteredMeasurement,
  writeMeasurementZip,
} from 'purejsimage/analysis/measurements/registered'
import { BlobSource } from 'purejsimage/browser'
import { gsfReader } from 'purejsimage/scientific/readers/gsf'

const mib = 1024 * 1024

function inputFiles(image: File, request: RegisteredMeasurementRequest) {
  const files = new Map<string, File>()
  let size = image.size
  for (const part of request.files) {
    const ext = part.name.split('.').at(-1)?.toLowerCase()
    if (
      !ext ||
      !['spd', 'spc', 'ipr', 'json', 'zip'].includes(ext) ||
      files.has(ext) ||
      !(part.blob instanceof Blob)
    )
      throw new Error(
        'Choose one SPD and one request JSON or result ZIP, with optional SPC and IPR.',
      )
    size += part.size
    if (size > 64 * mib)
      throw new Error('Choose a local acquisition and job up to 64 MiB combined.')
    if (ext === 'json' && part.size > mib) throw new Error('Request JSON exceeds 1 MiB.')
    if (ext === 'zip' && part.size > 8 * mib)
      throw new Error('For saved jobs larger than 8 MiB use the CLI.')
    files.set(ext, new File([part.blob], part.name))
  }
  const map = files.get('spd'),
    json = files.get('json'),
    zip = files.get('zip')
  if (!map) throw new Error('Select an EDAX SPD count map for this image.')
  if (!json && !zip)
    throw new Error('MISSING_ALIGNMENT. Select the request JSON or saved ZIP for this exact pair.')
  if (json && zip) throw new Error('Choose one alignment request or one saved job.')
  return { map, json, zip, spc: files.get('spc'), ipr: files.get('ipr') }
}

type Axes = RegisteredPlan['image']['descriptor']['axes']
function axis(axes: Axes, id: string) {
  const a = axes.find((item) => item.id === id)
  if (!a) throw new Error(`Missing ${id} axis.`)
  return a
}
function calibration(axes: Axes, id: string) {
  const { coordinates: c, unit } = axis(axes, id)
  return c.type === 'linear' && unit
    ? `first center ${c.origin}, step ${c.step} ${unit}`
    : 'index only'
}
function grid(axes: Axes) {
  return {
    width: axis(axes, 'x').length,
    height: axis(axes, 'y').length,
    x: calibration(axes, 'x'),
    y: calibration(axes, 'y'),
  }
}

function overview(job: RegisteredPlan, identityBytes: number): RegisteredOverview {
  const fit = job.alignment.diagnostics
  const alignment = job.request.alignment
  if (
    job.region.selected > 1024 ||
    job.region.vertices.length > 256 ||
    job.costs.subsetBytes > 4 * mib
  )
    throw new Error(
      'Use up to 1,024 detector pixels, 256 vertices and a 4 MiB subset here. Use the CLI for larger jobs.',
    )
  return {
    pair: alignment.pairId,
    model:
      alignment.kind === 'supplied'
        ? `Supplied · ${alignment.reference}`
        : `${alignment.reflected ? 'Reflected ' : ''}${alignment.model} · ${fit?.training.count} fit · ${fit?.checkpoints.count} held out`,
    matrix: job.alignment.forward,
    fitRms: fit?.training.rms ?? null,
    checkpointRms: fit?.checkpoints.rms ?? null,
    image: grid(job.image.descriptor.axes),
    detector: grid(job.detector.descriptor.axes),
    clipped: job.region.clipped,
    selected: job.region.selected,
    calls: job.costs.detectorCalls,
    identityBytes,
    patchCount: job.patches?.count ?? 0,
    points: job.region.vertices,
    imagePoints: job.region.vertices.map((p) => mapPoint(job.alignment.inverse, p)),
    bins: job.channels,
    energy: calibration(job.detector.descriptor.axes, 'energy'),
    region: job.request.recipe.roi.id,
    windows: job.windows.map(({ name, unit, from, to }) => ({ name, unit, from, to })),
  }
}

function positions(
  plan: RegisteredOverview,
  job: RegisteredPlan,
  arrays: RegisteredArrays,
): RegisteredPixel[] {
  const pixels: RegisteredPixel[] = []
  const { x, y, width } = job.region.bounds
  for (let i = 0; i < arrays.mask.length; i++) {
    if (!arrays.mask[i]) continue
    const u = x + (i % width),
      v = y + Math.floor(i / width)
    const center = mapPoint(job.alignment.inverse, { x: u + 0.5, y: v + 0.5 })
    pixels.push({ index: v * plan.detector.width + u, u, v, x: center.x, y: center.y })
  }
  return pixels
}

function stitched(job: RegisteredPlan, arrays: RegisteredArrays): RegisteredCounts['stitch'] {
  const spec = job.patches
  if (
    !spec ||
    job.request.patches?.threshold === undefined ||
    !arrays.stitch ||
    spec.width * spec.height > 400
  )
    return null
  const positive: number[] = []
  for (let i = 0; i < spec.width * spec.height; i++) if (arrays.stitch[i] === 1) positive.push(i)
  return { width: spec.width, height: spec.height, positive, transform: spec.gridToBase }
}

function series(job: RegisteredPlan, arrays: RegisteredArrays): RegisteredCounts['spectrum'] {
  const { coordinates: c, unit } = axis(job.detector.descriptor.axes, 'energy')
  const linear = c.type === 'linear' && !!unit
  const x = Float64Array.from({ length: job.channels }, (_, i) =>
    linear ? c.origin + i * c.step : i,
  )
  return {
    name: 'Native spectrum',
    length: job.channels,
    xName: linear ? 'Energy' : 'Bin',
    xUnit: linear ? unit : '',
    yName: 'Signal',
    yUnit: 'counts',
    x,
    y: Float64Array.from(arrays.spectrum),
  }
}

export async function measure(
  image: File,
  request: RegisteredMeasurementRequest,
  signal: AbortSignal,
): Promise<RegisteredMeasurementResponse> {
  signal.throwIfAborted()
  const { map, json, zip, spc, ipr } = inputFiles(image, request)
  const archive = zip ? readMeasurementZip(new Uint8Array(await zip.arrayBuffer())) : undefined
  const saved = archive ? await openRegisteredBundle(archive, { signal }) : undefined
  const raw: unknown = json ? JSON.parse(await json.text()) : saved?.prepared.job.request
  const original = parseRegisteredRequest(raw)
  // Original replay checks the exact plan, including its read and working limits.
  // Selecting a new ROI starts a new job with the normal viewer defaults.
  const replay = request.roi ? undefined : saved
  // A new ROI still uses the same exact calibration, even after renaming the IPR.
  const parameters = saved?.prepared.job.detector.identity.resources.find(
    (resource) => resource.id === 'parameters',
  )?.identity
  const selection = request.roi
    ? { ...original, recipe: { ...original.recipe, roi: request.roi } }
    : original
  signal.throwIfAborted()
  const session = await openRegisteredMeasurement(
    {
      kind: 'edax',
      source: new BlobSource(map),
      image: { reader: gsfReader, source: new BlobSource(image) },
      ...(spc ? { spectrum: new BlobSource(spc) } : {}),
      ...(ipr
        ? {
            imageParameters: {
              name: ipr.name,
              source: new BlobSource(ipr),
              ...(parameters?.kind === 'content' ? { sha256: parameters.digest } : {}),
            },
          }
        : {}),
    },
    { signal, ...(replay ? { limits: replay.prepared.job.limits } : {}) },
  )
  try {
    const job = await session.plan(selection, { signal })
    const plan = overview(job, session.inspection.costs.identity.bytes)
    if (request.operation === 'plan') return { kind: 'plan', plan }
    if (replay) {
      const status = await verifyRegisteredMeasurement(replay.files, {
        mode: 'original',
        source: session,
        signal,
      })
      if (!status.verified)
        throw new Error('The saved measurement differs from these original files.')
    }
    const result = replay ?? (await session.run(job, { embedSubset: true, signal }))
    const { files, summary } =
      'files' in result ? result : await createRegisteredBundle(result, { signal })
    const { arrays } = result
    signal.throwIfAborted()
    const bytes = writeMeasurementZip(files)
    if (bytes.length > 8 * mib)
      throw new Error('Job exceeds the 8 MiB Science download limit. Select a smaller region.')
    return {
      kind: 'measured',
      plan,
      counts: {
        pixels: positions(plan, job, arrays),
        sums: summary.windows.map((w) => w.counts),
        total: summary.total,
        spectrum: series(job, arrays),
        checkedOriginals: Boolean(replay),
        stitch: stitched(job, arrays),
      },
      zip: bytes,
    }
  } finally {
    await session.close()
  }
}
