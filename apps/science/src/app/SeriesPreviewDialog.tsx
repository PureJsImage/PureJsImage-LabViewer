import {
  SERIES_PAGE_SIZE,
  type SeriesPreview,
  type SeriesReadRequest,
} from '@pji-workbench/contracts'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { Button } from '@pji-workbench/ui'
import { useEffect, useMemo, useRef, useState } from 'react'
import { downloadBlob, MAX_EXPORT_ROWS } from '../features/export.js'
import {
  difference,
  peakSample,
  readSpectrumPage,
  type SpectrumPage,
  spectrumCsv,
} from '../features/source/spectrum-data.js'

function trace({ x, y }: SeriesPreview, pinned?: SeriesPreview) {
  let left = Infinity,
    right = -Infinity,
    low = Infinity,
    high = -Infinity
  for (let i = 0; i < x.length; i++) {
    const a = x[i]
    if (a === undefined || !Number.isFinite(a)) continue
    left = Math.min(left, a)
    right = Math.max(right, a)
    const live = y[i]
    if (live !== undefined && Number.isFinite(live)) {
      low = Math.min(low, live)
      high = Math.max(high, live)
    }
    const reference = pinned?.y[i]
    if (reference !== undefined && Number.isFinite(reference)) {
      low = Math.min(low, reference)
      high = Math.max(high, reference)
    }
  }
  function line(values: Float64Array) {
    const points = Array.from(x, (a, i) => {
      const b = values[i]
      if (!Number.isFinite(a) || b === undefined || !Number.isFinite(b)) return undefined
      return {
        x: right === left ? 250 : 6 + 488 * ((a - left) / (right - left)),
        y: low === high ? 90 : 174 - 168 * ((b - low) / (high - low)),
      }
    })
    const path = points
      .map((p, i) => (p ? `${points[i - 1] ? 'L' : 'M'}${p.x} ${p.y}` : ''))
      .join(' ')
    return { points, path }
  }
  return { ...line(y), reference: pinned ? line(pinned.y) : undefined, left, right, low, high }
}

export function SpectrumTools({
  client,
  page,
  onSample,
}: {
  readonly client?: ImagingWorkerClient
  readonly page: SpectrumPage
  readonly onSample: (index: number) => void
}) {
  const controller = useRef<AbortController | undefined>(undefined)
  const [progress, setProgress] = useState<number>()
  const [error, setError] = useState<string>()
  const peak = useMemo(() => peakSample(page.current), [page.current])
  const start = page.request?.start ?? 0
  const more = page.current.length > page.current.x.length
  const pageOnly = more && (!client || page.current.length > MAX_EXPORT_ROWS)
  useEffect(() => () => controller.current?.abort(), [])
  async function save() {
    if (controller.current) return
    const run = new AbortController()
    controller.current = run
    setProgress(0)
    setError(undefined)
    try {
      const full =
        client && more && !pageOnly
          ? { client, signal: run.signal, onProgress: setProgress }
          : undefined
      const blob = await spectrumCsv(page, full)
      if (!run.signal.aborted)
        downloadBlob(
          blob,
          pageOnly ? `spectrum-${start + 1}-${start + page.current.x.length}.csv` : 'spectrum.csv',
        )
    } catch (e: unknown) {
      if (!run.signal.aborted) setError(e instanceof Error ? e.message : 'Spectrum export failed.')
    } finally {
      controller.current = undefined
      if (!run.signal.aborted) setProgress(undefined)
    }
  }
  return (
    <>
      <button
        type="button"
        title="Select the highest finite value on this page"
        disabled={peak === undefined}
        onClick={() => {
          if (peak !== undefined) onSample(start + peak)
        }}
      >
        {more ? 'Page peak' : 'Go to peak'}
      </button>
      {progress !== undefined ? (
        <button
          type="button"
          onClick={() => {
            controller.current?.abort()
            setProgress(undefined)
          }}
        >
          Cancel CSV ({progress}/{page.current.length})
        </button>
      ) : (
        <button
          type="button"
          title={
            pageOnly
              ? 'Download the visible samples only'
              : 'Download all samples with calibrated coordinates'
          }
          onClick={() => void save()}
        >
          {pageOnly ? 'Page CSV' : 'Export CSV'}
        </button>
      )}
      {error ? <p role="alert">{error}</p> : null}
    </>
  )
}

export function SamplePages({
  start,
  count,
  length,
  onPage,
}: {
  readonly start: number
  readonly count: number
  readonly length: number
  readonly onPage: (start: number) => void
}) {
  if (length <= SERIES_PAGE_SIZE) return null
  return (
    <>
      <button type="button" disabled={!start} onClick={() => onPage(start - SERIES_PAGE_SIZE)}>
        Previous samples
      </button>
      <button
        type="button"
        disabled={start + count >= length}
        onClick={() => onPage(start + count)}
      >
        Next samples
      </button>
    </>
  )
}

export function SeriesPreviewDialog({
  client,
  request,
  preview,
  onClose,
}: {
  readonly client: ImagingWorkerClient
  readonly request?: SeriesReadRequest
  readonly preview: SeriesPreview
  readonly onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [sample, setSample] = useState(0)
  const [page, setPage] = useState<SpectrumPage>({
    current: preview,
    ...(request ? { request } : {}),
  })
  const [error, setError] = useState<string>()
  const start = page.request?.start ?? 0
  const target = Math.floor(sample / SERIES_PAGE_SIZE) * SERIES_PAGE_SIZE
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  useEffect(() => {
    if (!request || target === start) return
    const controller = new AbortController()
    void readSpectrumPage(client, { ...request, start: target }, undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setPage(result)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setSample(start)
        setError(error instanceof Error ? error.message : 'Unable to read spectrum.')
      })
    return () => controller.abort()
  }, [client, request, target, start])
  const ready = target === start
  return (
    <dialog ref={ref} className="series-preview" aria-labelledby="series-name" onClose={onClose}>
      <div className="url-dialog">
        <h2 id="series-name">{preview.name}</h2>
        <p role="status">
          {ready
            ? `Series preview · Samples ${start + 1}–${start + page.current.x.length} of ${preview.length}.`
            : 'Reading spectrum…'}{' '}
          Your workspace stays open.
        </p>
        {error ? <p role="alert">{error}</p> : null}
        {ready ? (
          <SeriesChart preview={page.current} sample={sample} start={start} onSample={setSample} />
        ) : null}
        <div className="url-dialog__actions">
          {ready && request ? (
            <SamplePages
              start={start}
              count={page.current.x.length}
              length={preview.length}
              onPage={(index) => {
                setError(undefined)
                setSample(index)
              }}
            />
          ) : null}
          {ready ? (
            <SpectrumTools key={start} client={client} page={page} onSample={setSample} />
          ) : null}
          <Button onClick={() => ref.current?.close()}>Close preview</Button>
        </div>
      </div>
    </dialog>
  )
}

export function SeriesChart({
  preview,
  pinned,
  sample,
  start,
  onSample,
}: {
  readonly preview: SeriesPreview
  readonly pinned?: SeriesPreview | undefined
  readonly sample: number
  readonly start: number
  readonly onSample: (sample: number, gesture?: symbol) => void
}) {
  const gesture = useRef<symbol | undefined>(undefined)
  const { points, path, reference, left, right, low, high } = useMemo(
    () => trace(preview, pinned),
    [preview, pinned],
  )
  const index = sample - start
  const point = points[index]
  const pinnedPoint = reference?.points[index]
  const delta = difference(preview.y[index], pinned?.y[index])
  return (
    <div className="series-chart">
      <svg
        viewBox="0 0 500 180"
        preserveAspectRatio="none"
        role="img"
        aria-label={`${preview.yName} by ${preview.xName}`}
        onPointerDown={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          const at = (500 * (e.clientX - box.left)) / box.width
          let distance = Infinity,
            nearest = index
          for (let i = 0; i < points.length; i++) {
            const p = points[i] ?? reference?.points[i]
            if (p && Math.abs(at - p.x) < distance) {
              distance = Math.abs(at - p.x)
              nearest = i
            }
          }
          onSample(start + nearest)
        }}
      >
        <title>
          {preview.yName} by {preview.xName}
        </title>
        {reference ? (
          <path
            className="spectrum-pinned"
            d={reference.path}
            fill="none"
            stroke="currentColor"
            strokeDasharray="5 3"
            strokeWidth="1.5"
          />
        ) : null}
        {pinnedPoint ? (
          <circle
            className="spectrum-pinned"
            cx={pinnedPoint.x}
            cy={pinnedPoint.y}
            r="4"
            fill="currentColor"
          />
        ) : null}
        <path d={path} fill="none" stroke="currentColor" strokeWidth="1.5" />
        {point ? (
          <line
            x1={point.x}
            x2={point.x}
            y1={0}
            y2={180}
            stroke="currentColor"
            strokeDasharray="3 3"
          />
        ) : null}
        {point ? <circle cx={point.x} cy={point.y} r="4" fill="var(--wb-text)" /> : null}
      </svg>
      {path || reference?.path ? (
        <div className="series-scale">
          <span>
            {Number(left.toPrecision(6))} {preview.xUnit}
          </span>
          <span>
            {preview.yName} {Number(low.toPrecision(6))} to {Number(high.toPrecision(6))}{' '}
            {preview.yUnit}
          </span>
          <span>
            {Number(right.toPrecision(6))} {preview.xUnit}
          </span>
        </div>
      ) : (
        <span>No finite samples on this page</span>
      )}
      <output>
        {preview.xName} {preview.x[index]} {preview.xUnit} · {preview.yName}{' '}
        {Number.isFinite(preview.y[index]) ? preview.y[index] : 'No data'} {preview.yUnit}
        {pinned ? (
          <>
            <span className="spectrum-pinned">
              {' '}
              · Pinned {Number.isFinite(pinned.y[index]) ? pinned.y[index] : 'No data'}{' '}
              {pinned.yUnit}
            </span>{' '}
            · Δ {delta ?? 'No data'} {preview.yUnit}
          </>
        ) : null}
      </output>
      <label>
        Sample {sample + 1} / {preview.length}
        <input
          type="range"
          aria-label="Spectrum sample"
          min={start}
          max={start + points.length - 1}
          value={sample}
          onPointerDown={() => {
            gesture.current = Symbol()
          }}
          onPointerUp={() => {
            gesture.current = undefined
          }}
          onPointerCancel={() => {
            gesture.current = undefined
          }}
          onChange={(e) => onSample(e.currentTarget.valueAsNumber, gesture.current)}
        />
      </label>
    </div>
  )
}
