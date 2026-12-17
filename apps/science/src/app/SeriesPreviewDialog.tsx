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
  return { points, path }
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
  const { points, path } = useMemo(() => trace(preview), [preview])
  const point = points[sample]
  return (
    <dialog ref={ref} className="series-preview" aria-labelledby="series-name" onClose={onClose}>
      <div className="url-dialog">
        <h2 id="series-name">{preview.name}</h2>
        <p>
          Series preview · First {points.length} of {preview.length} samples. Your workspace stays
          open.
        </p>
        <svg viewBox="0 0 500 180" role="img" aria-label={`${preview.yName} by ${preview.xName}`}>
          <title>
            {preview.yName} by {preview.xName}
          </title>
          <path d={path} fill="none" stroke="currentColor" strokeWidth="1.5" />
          {point ? <circle cx={point.x} cy={point.y} r="4" fill="var(--wb-text)" /> : null}
        </svg>
        <output>
          {preview.xName} {preview.x[sample]} {preview.xUnit} · {preview.yName}{' '}
          {Number.isFinite(preview.y[sample]) ? preview.y[sample] : 'No data'} {preview.yUnit}
        </output>
        <label>
          Sample {sample + 1}
          <input
            type="range"
            min={0}
            max={points.length - 1}
            value={sample}
            onChange={(e) => setSample(e.currentTarget.valueAsNumber)}
          />
        </label>
        <div className="url-dialog__actions">
          <Button onClick={() => ref.current?.close()}>Close preview</Button>
        </div>
      </div>
    </dialog>
  )
}
