import {
  SERIES_PAGE_SIZE,
  type SeriesPreview,
  type SeriesReadRequest,
} from '@pji-workbench/contracts'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { MAX_EXPORT_BYTES, MAX_EXPORT_ROWS } from '../export.js'

export interface SpectrumPage {
  readonly current: SeriesPreview
  readonly pinned?: SeriesPreview
  readonly request?: SeriesReadRequest
  readonly pinnedRequest?: SeriesReadRequest
}

export function peakSample(series: SeriesPreview): number | undefined {
  let peak: number | undefined
  let highest = -Infinity
  for (let i = 0; i < series.y.length; i++) {
    const value = series.y[i]
    if (
      value !== undefined &&
      Number.isFinite(series.x[i]) &&
      Number.isFinite(value) &&
      value > highest
    ) {
      peak = i
      highest = value
    }
  }
  return peak
}

export function difference(
  value: number | undefined,
  pinned: number | undefined,
): number | undefined {
  if (value === undefined || pinned === undefined) return
  const delta = value - pinned
  return Number.isFinite(delta) ? delta : undefined
}

type Reader = Pick<ImagingWorkerClient, 'readSeries'>

/** `onProgress` counts the samples of both spectra. A cube with one plane per sample is slow. */
export async function readSpectrumPage(
  client: Reader,
  request: SeriesReadRequest,
  pinnedRequest: SeriesReadRequest | undefined,
  signal: AbortSignal,
  onProgress?: (done: number, total: number) => void,
): Promise<SpectrumPage> {
  signal.throwIfAborted()
  // Reuse a read only when the calibrated samples are identical.
  const same =
    request.fixedIndices.length === pinnedRequest?.fixedIndices.length &&
    request.fixedIndices.every(
      ({ axisId, index }, i) =>
        pinnedRequest.fixedIndices[i]?.axisId === axisId &&
        pinnedRequest.fixedIndices[i]?.index === index,
    )
  const reads = pinnedRequest === undefined || same ? 1 : 2
  const progressOf = (read: number) => (done: number, total: number) =>
    onProgress?.(read * total + done, reads * total)
  const current = await client.readSeries(request, signal, progressOf(0))
  signal.throwIfAborted()
  if (
    current.x.length !== Math.min(SERIES_PAGE_SIZE, current.length - request.start) ||
    current.x.length !== current.y.length
  )
    throw new Error('Incomplete spectrum page.')
  if (!pinnedRequest) return { current, request }
  if (
    pinnedRequest.sourceId !== request.sourceId ||
    pinnedRequest.documentId !== request.documentId ||
    pinnedRequest.generation !== request.generation ||
    pinnedRequest.datasetId !== request.datasetId ||
    pinnedRequest.component !== request.component ||
    pinnedRequest.axisId !== request.axisId ||
    pinnedRequest.start !== request.start
  )
    throw new Error('Choose two positions in the same dataset, channel and spectral page.')
  const pinned = same ? current : await client.readSeries(pinnedRequest, signal, progressOf(1))
  signal.throwIfAborted()
  if (
    pinned.length !== current.length ||
    pinned.x.length !== current.x.length ||
    pinned.y.length !== current.y.length ||
    pinned.xUnit !== current.xUnit ||
    pinned.yUnit !== current.yUnit ||
    pinned.x.some((x, i) => !Object.is(x, current.x[i]))
  )
    throw new Error('These spectra have different coordinates or units.')
  return { request, pinnedRequest, current, pinned }
}

// File labels only appear inside quoted headers following fixed text.
function header(value: string) {
  return `"${value.replaceAll(/[\r\n]+/g, ' ').replaceAll('"', '""')}"`
}
function column(name: string, request: SeriesReadRequest | undefined, series: SeriesPreview) {
  const indices = request?.fixedIndices.map(({ axisId, index }) => `${axisId}=${index}`).join(' ')
  const where = request
    ? `${request.datasetId} ${indices} component=${request.component}`
    : series.name
  return header(`${name} ${series.yName} [${series.yUnit}] ${where}`)
}
function field(value: number | undefined) {
  return Number.isFinite(value) ? String(value) : ''
}

export async function spectrumCsv(
  visible: SpectrumPage,
  full?: {
    readonly client: Reader
    readonly signal: AbortSignal
    readonly onProgress: (rows: number) => void
  },
): Promise<Blob> {
  const { current, pinned, request, pinnedRequest } = visible
  if (full && (!request || current.length > MAX_EXPORT_ROWS))
    throw new Error('Use page export for this spectrum.')
  const headers = [
    'sample_index',
    header(`Coordinate ${current.xName} [${current.xUnit}]`),
    column('Current', request, current),
  ]
  if (pinned)
    headers.push(
      column('Pinned', pinnedRequest, pinned),
      header(`Current minus pinned [${current.yUnit}]`),
    )
  const parts: Uint8Array<ArrayBuffer>[] = []
  const encoder = new TextEncoder()
  let size = 0
  function append(text: string) {
    const bytes = encoder.encode(text)
    size += bytes.length
    if (size > MAX_EXPORT_BYTES) throw new Error('Spectrum CSV exceeds the 16 MiB export limit.')
    parts.push(bytes)
  }
  append(`${headers.join(',')}\r\n`)
  const first = request?.start ?? 0
  const end = full ? current.length : first + current.y.length
  for (let start = full ? 0 : first; start < end; start += SERIES_PAGE_SIZE) {
    full?.signal.throwIfAborted()
    let page = visible
    if (full && request && start !== first) {
      page = await readSpectrumPage(
        full.client,
        { ...request, start },
        pinnedRequest ? { ...pinnedRequest, start } : undefined,
        full.signal,
      )
    }
    if (
      page.current.length !== current.length ||
      page.current.xUnit !== current.xUnit ||
      page.current.yUnit !== current.yUnit
    )
      throw new Error('The spectrum changed during export.')
    const rows: string[] = []
    for (let i = 0; i < page.current.y.length; i++) {
      const y = page.current.y[i]
      let row = `${start + i},${field(page.current.x[i])},${field(y)}`
      if (page.pinned) {
        const pinnedValue = page.pinned.y[i]
        row += `,${field(pinnedValue)},${field(difference(y, pinnedValue))}`
      }
      rows.push(row)
    }
    append(`${rows.join('\r\n')}\r\n`)
    full?.onProgress(start + rows.length)
  }
  full?.signal.throwIfAborted()
  return new Blob(parts, { type: 'text/csv;charset=utf-8' })
}
