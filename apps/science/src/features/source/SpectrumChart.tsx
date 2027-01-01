import type { SeriesPreview } from '@pji-workbench/contracts'
import { type CSSProperties, type PointerEvent, useMemo, useRef, useState } from 'react'
import type { SpectrumScale } from './spectrum-scale.js'

/** The sample that the line marks. It can lie on another page of a long spectrum. */
export interface SpectrumCursor {
  readonly index: number
  readonly count: number
  /** What the samples are: "Frequency". */
  readonly name: string
  /** "10 of 131, 349.45368 GHz" */
  readonly text: (index: number) => string
  /** Moves of one drag have the same gesture. Together they are one step to undo. */
  readonly onIndex: (index: number, gesture?: symbol) => void
}

const percent = (part: number): string => `${Number((part * 100).toFixed(3))}%`

/** A line with a gap where a value is missing. One value between two gaps is a dot. */
function curve({ places, height }: SpectrumScale, values: Float64Array): string {
  let path = ''
  let drawing = false
  for (let index = 0; index < values.length; index += 1) {
    const x = places[index] ?? Number.NaN
    const y = values[index] ?? Number.NaN
    if (Number.isFinite(x) && Number.isFinite(y)) {
      path += `${drawing ? 'L' : 'M'}${(x * 1000).toFixed(2)} ${((1 - height(y)) * 1000).toFixed(2)}`
      if (!drawing) path += 'h0'
      drawing = true
    } else drawing = false
  }
  return path
}

function nearest(places: Float64Array, at: number): number | undefined {
  let best: number | undefined
  let distance = Infinity
  for (let index = 0; index < places.length; index += 1) {
    const away = Math.abs((places[index] ?? Number.NaN) - at)
    if (away < distance) {
      distance = away
      best = index
    }
  }
  return best
}

/** A spectrum with its own axes. A click, a drag and the arrow keys move the marked sample. */
export function SpectrumChart({
  cursor,
  kept,
  preview,
  scale,
  start,
}: {
  readonly cursor: SpectrumCursor
  /** A second spectrum on the same axes. */
  readonly kept?: SeriesPreview | undefined
  readonly preview: SeriesPreview
  readonly scale: SpectrumScale
  /** The number of the first sample of this page. */
  readonly start: number
}) {
  const { count, index, name, onIndex, text } = cursor
  const slider = useRef<HTMLInputElement>(null)
  const gesture = useRef<symbol | undefined>(undefined)
  const [pointed, setPointed] = useState<number>()
  const line = useMemo(() => curve(scale, preview.y), [preview, scale])
  const keptLine = useMemo(() => (kept ? curve(scale, kept.y) : undefined), [kept, scale])
  const shown = index - start
  const place = scale.places[shown]
  const value = preview.y[shown]
  const digits = Math.max(1, ...scale.up.map((tick) => tick.text.length))

  const sampleAt = (event: PointerEvent<HTMLDivElement>): number | undefined => {
    const box = event.currentTarget.getBoundingClientRect()
    return nearest(scale.places, (event.clientX - box.left) / box.width)
  }
  const choose = (event: PointerEvent<HTMLDivElement>): void => {
    const sample = sampleAt(event)
    if (sample !== undefined && sample !== shown) onIndex(start + sample, gesture.current)
  }
  const stop = (): void => {
    gesture.current = undefined
  }
  const pointedPlace = pointed === undefined ? undefined : scale.places[pointed]
  return (
    <div className="spectrum-chart" style={{ '--label-width': `${digits}ch` } as CSSProperties}>
      <div
        className="spectrum-chart__area"
        onPointerCancel={stop}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.preventDefault()
          event.currentTarget.setPointerCapture(event.pointerId)
          gesture.current = Symbol('spectrum')
          choose(event)
          // The arrow keys go on from here.
          slider.current?.focus({ preventScroll: true })
        }}
        onPointerLeave={() => setPointed(undefined)}
        onPointerMove={(event) => {
          setPointed(sampleAt(event))
          if (gesture.current !== undefined) choose(event)
        }}
        onPointerUp={stop}
      >
        {scale.up.map((tick) => (
          <span className="spectrum-chart__up" key={tick.at} style={{ bottom: percent(tick.at) }}>
            <span>{tick.text}</span>
          </span>
        ))}
        <svg
          aria-label={`${preview.yName} by ${name}`}
          preserveAspectRatio="none"
          role="img"
          viewBox="0 0 1000 1000"
        >
          {keptLine ? <path className="spectrum-kept" d={keptLine} /> : null}
          <path d={line} />
        </svg>
        {line || keptLine ? null : (
          <p className="spectrum-chart__empty">No value in these samples.</p>
        )}
        {pointedPlace === undefined || pointed === undefined || pointed === shown ? null : (
          <span
            className="spectrum-chart__pointed"
            data-side={pointedPlace > 0.5 ? 'left' : 'right'}
            style={{ left: percent(pointedPlace) }}
          >
            <span>
              {scale.placeText(pointed) ?? `Sample ${start + pointed + 1}`}{' '}
              <strong>{scale.valueText(preview.y[pointed])}</strong>
            </span>
          </span>
        )}
        {place === undefined || !Number.isFinite(place) ? null : (
          <span className="spectrum-chart__cursor" style={{ left: percent(place) }}>
            {value === undefined || !Number.isFinite(value) ? null : (
              <span style={{ bottom: percent(scale.height(value)) }} />
            )}
          </span>
        )}
      </div>
      <div className="spectrum-chart__across">
        {scale.across.map((tick) => (
          <span
            data-end={tick.at === 0 ? 'left' : tick.at === 1 ? 'right' : undefined}
            key={tick.at}
            style={{ left: percent(tick.at) }}
          >
            {tick.text}
          </span>
        ))}
      </div>
      <input
        aria-label={name}
        aria-valuetext={text(index)}
        className="visually-hidden"
        max={count}
        min={1}
        onChange={(event) => onIndex(event.currentTarget.valueAsNumber - 1)}
        ref={slider}
        type="range"
        value={index + 1}
      />
    </div>
  )
}
