import type { SeriesPreview } from '@pji-workbench/contracts'
import { Button } from '@pji-workbench/ui'
import { useEffect, useMemo, useRef, useState } from 'react'

function trace({ x, y }: SeriesPreview) {
  let left = Infinity,
    right = -Infinity,
    low = Infinity,
    high = -Infinity
  for (let i = 0; i < x.length; i++) {
    const a = x[i],
      b = y[i]
    if (a === undefined || b === undefined || !Number.isFinite(a) || !Number.isFinite(b)) continue
    left = Math.min(left, a)
    right = Math.max(right, a)
    low = Math.min(low, b)
    high = Math.max(high, b)
  }
  const points = Array.from(x, (a, i) => {
    const b = y[i]
    if (!Number.isFinite(a) || b === undefined || !Number.isFinite(b)) return undefined
    return {
      x: right === left ? 250 : 6 + 488 * ((a - left) / (right - left)),
      y: low === high ? 90 : 174 - 168 * ((b - low) / (high - low)),
    }
  })
  const path = points
    .map((p, i) => (p ? `${points[i - 1] ? 'L' : 'M'}${p.x} ${p.y}` : ''))
    .join(' ')
  return { points, path, left, right, low, high }
}

export function SeriesPreviewDialog({
  preview,
  onClose,
}: {
  readonly preview: SeriesPreview
  readonly onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [sample, setSample] = useState(0)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} className="series-preview" aria-labelledby="series-name" onClose={onClose}>
      <div className="url-dialog">
        <h2 id="series-name">{preview.name}</h2>
        <p>
          Series preview · First {preview.x.length} of {preview.length} samples. Your workspace
          stays open.
        </p>
        <SeriesChart preview={preview} sample={sample} start={0} onSample={setSample} />
        <div className="url-dialog__actions">
          <Button onClick={() => ref.current?.close()}>Close preview</Button>
        </div>
      </div>
    </dialog>
  )
}

export function SeriesChart({
  preview,
  sample,
  start,
  onSample,
}: {
  readonly preview: SeriesPreview
  readonly sample: number
  readonly start: number
  readonly onSample: (sample: number, gesture?: symbol) => void
}) {
  const gesture = useRef<symbol | undefined>(undefined)
  const { points, path, left, right, low, high } = useMemo(() => trace(preview), [preview])
  const index = sample - start
  const point = points[index]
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
            const p = points[i]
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
      {path ? (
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
