import type {
  AxisDescriptor,
  DatasetDescriptor,
  OpenedSourceDescriptor,
  PlaneSelection,
} from '@pji-workbench/contracts'
import type { SpectrumSelection } from '@pji-workbench/workspace'
import { useEffect, useRef, useState } from 'react'
import { isCompanion, pixelSpectrum, spectralAxes } from '../features/source/spectrum.js'

function position(axis: AxisDescriptor, index: number) {
  const coords = axis.coordinates
  if (coords.type === 'labels') return coords.values[index]
  const value =
    coords.type === 'linear'
      ? coords.origin + index * coords.step
      : coords.type === 'lookup'
        ? coords.values[index]
        : undefined
  return value !== undefined && Number.isFinite(value)
    ? `${Number(value.toPrecision(7))} ${axis.unit ?? ''}`
    : undefined
}

export function PlaneNavigator({
  source,
  image,
  plane,
  component,
  spectrum,
  onDataset,
  onComponent,
  onSpectrum,
  onIndex,
  canAdvance,
}: {
  readonly source: OpenedSourceDescriptor
  readonly image: DatasetDescriptor
  readonly plane: PlaneSelection
  readonly component: number
  readonly spectrum: SpectrumSelection | undefined
  readonly onDataset: (id: string) => void
  readonly onComponent: (index: number) => void
  readonly onSpectrum: (selection?: SpectrumSelection) => void
  readonly onIndex: (axisId: string, index: number, gesture?: symbol) => void
  readonly canAdvance: () => boolean
}) {
  const [chosen, setChosen] = useState<string>()
  const [play, setPlay] = useState<symbol>()
  const [fps, setFps] = useState(4)
  const drag = useRef<symbol | undefined>(undefined)
  const level = image.levels.find((item) => item.level === plane.resolutionLevel)
  const length = (axis: AxisDescriptor) =>
    level?.axisLengths.find((item) => item.axisId === axis.id)?.length ?? axis.length
  const axes = image.axes.filter(
    (a) => length(a) > 1 && plane.fixedIndices.some((f) => f.axisId === a.id),
  )
  const axis = axes.find((item) => item.id === chosen) ?? axes[0]
  const index = plane.fixedIndices.find((f) => f.axisId === axis?.id)?.index ?? 0
  const count = axis ? length(axis) : 0
  const images = source.datasets.filter((d) => d.capabilities.planeReads.kind !== 'none')
  const companions = source.datasets.filter(isCompanion)
  const spectral = spectralAxes(image, plane)
  useEffect(() => {
    if (!play || !axis) return
    const stop = () => {
      if (document.hidden) setPlay(undefined)
    }
    document.addEventListener('visibilitychange', stop)
    const timer = window.setInterval(() => {
      if (!document.hidden && canAdvance()) onIndex(axis.id, (index + 1) % count, play)
    }, 1000 / fps)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', stop)
    }
  }, [play, axis, canAdvance, count, fps, index, onIndex])
  if (
    !axis &&
    images.length <= 1 &&
    image.components.length <= 1 &&
    !companions.length &&
    !spectral.length
  )
    return null
  const seek = (value: number) => {
    setPlay(undefined)
    if (axis && value !== index) onIndex(axis.id, value, drag.current)
  }
  const pixelAxis = spectrum?.kind === 'pixel' ? spectrum.axisId : spectral[0]?.id
  return (
    <section aria-label="Dataset navigation" className="plane-navigator">
      {images.length > 1 || image.components.length > 1 || companions.length || spectral.length ? (
        <div className="plane-sources">
          {images.length > 1 ? (
            <select
              aria-label="Image dataset"
              value={image.id}
              onChange={(e) => {
                setPlay(undefined)
                onDataset(e.target.value)
              }}
            >
              {images.map((d, i) => (
                <option key={d.id} value={d.id}>
                  {i + 1} · {d.name ?? d.id}
                </option>
              ))}
            </select>
          ) : null}
          {image.components.length > 1 ? (
            <select
              aria-label="Image channel"
              value={component}
              onChange={(e) => onComponent(Number(e.target.value))}
            >
              {image.components.map((c, i) => (
                <option key={c.id} value={i}>
                  {c.name ?? c.id}
                </option>
              ))}
            </select>
          ) : null}
          {companions.length ? (
            <select
              aria-label="Companion spectrum"
              value={spectrum?.kind === 'series' ? spectrum.datasetId : ''}
              onChange={(e) =>
                onSpectrum(
                  e.target.value
                    ? { kind: 'series', datasetId: e.target.value, sample: 0 }
                    : undefined,
                )
              }
            >
              <option value="">View companion spectrum…</option>
              {companions.map((d, i) => (
                <option key={d.id} value={d.id}>
                  {i + 1} · {d.name ?? d.id} · {d.axes[0]?.length} samples
                </option>
              ))}
            </select>
          ) : null}
          {pixelAxis ? (
            <button
              type="button"
              onClick={() =>
                onSpectrum(
                  pixelSpectrum(
                    plane,
                    pixelAxis,
                    Math.floor(
                      (image.axes.find((a) => a.id === plane.displayAxes[0])?.length ?? 1) / 2,
                    ),
                    Math.floor(
                      (image.axes.find((a) => a.id === plane.displayAxes[1])?.length ?? 1) / 2,
                    ),
                    spectrum,
                  ),
                )
              }
            >
              Center spectrum
            </button>
          ) : null}
          {pixelAxis ? (
            <span>
              {spectrum?.kind === 'pixel' && spectrum.pinned
                ? 'Select a second pixel to compare.'
                : 'Select a pixel to inspect its spectrum.'}{' '}
              Shift + arrows move one pixel.
            </span>
          ) : null}
        </div>
      ) : null}
      {axis ? (
        <div className="plane-track">
          {axes.length > 1 ? (
            <select
              aria-label="Stack axis"
              value={axis.id}
              onChange={(e) => {
                setPlay(undefined)
                setChosen(e.target.value)
              }}
            >
              {axes.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name ?? a.id} ·{' '}
                  {(plane.fixedIndices.find((f) => f.axisId === a.id)?.index ?? 0) + 1}/{length(a)}
                </option>
              ))}
            </select>
          ) : (
            <strong>{axis.name ?? axis.id}</strong>
          )}
          <button
            type="button"
            aria-label="Previous slice"
            title="Previous slice"
            disabled={!index}
            onClick={() => seek(index - 1)}
          >
            ‹
          </button>
          <button
            type="button"
            aria-label={play ? 'Pause stack' : 'Play stack'}
            title={play ? 'Pause stack' : 'Play stack'}
            aria-pressed={!!play}
            onClick={() => setPlay(play ? undefined : Symbol())}
          >
            {play ? 'Ⅱ' : '▶'}
          </button>
          <button
            type="button"
            aria-label="Next slice"
            title="Next slice"
            disabled={index === count - 1}
            onClick={() => seek(index + 1)}
          >
            ›
          </button>
          <input
            type="range"
            aria-label={`${axis.name ?? axis.id} slice`}
            min={1}
            max={count}
            value={index + 1}
            onPointerDown={() => {
              setPlay(undefined)
              drag.current = Symbol()
            }}
            onPointerUp={() => {
              drag.current = undefined
            }}
            onPointerCancel={() => {
              drag.current = undefined
            }}
            onChange={(e) => seek(e.currentTarget.valueAsNumber - 1)}
          />
          <output>
            {index + 1} / {count} {position(axis, index)}
          </output>
          <select
            aria-label="Playback speed"
            value={fps}
            onChange={(e) => setFps(Number(e.target.value))}
          >
            {[1, 2, 4, 8, 12].map((speed) => (
              <option key={speed} value={speed}>
                {speed} fps
              </option>
            ))}
          </select>
        </div>
      ) : null}
    </section>
  )
}
