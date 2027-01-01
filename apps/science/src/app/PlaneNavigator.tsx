import {
  type AxisDescriptor,
  channelNames,
  type DatasetDescriptor,
  formatCount,
  type OpenedSourceDescriptor,
  type PlaneSelection,
  type SeriesReadRequest,
  spectrumAxes,
} from '@pji-workbench/contracts'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { Button } from '@pji-workbench/ui'
import type { SpectrumSelection } from '@pji-workbench/workspace'
import { useEffect, useRef, useState } from 'react'
import { axisName, planeText, stepNames } from '../features/source/axis-words.js'
import { PlaneStepper } from '../features/source/PlaneStepper.js'
import { SourceIcon } from '../features/source/source-icons.js'
import {
  isCompanion,
  middleSpectrum,
  planeAxes,
  planeCount,
  spectralAxes,
  steppedAxis,
} from '../features/source/spectrum.js'
import { focusImage } from './areas.js'
import { SpectrumPanel } from './SpectrumPanel.js'

const SPEEDS = [1, 2, 4, 8, 12] as const

/** Under the image: which image, channel and plane of the file is shown, and the open spectrum. */
export function PlaneNavigator({
  canAdvance,
  client,
  component,
  image,
  onCite,
  onComponent,
  onDataset,
  onIndex,
  onSpectrum,
  pageRequest,
  pinnedRequest,
  plane,
  source,
  spectrum,
}: {
  readonly canAdvance: () => boolean
  readonly client: ImagingWorkerClient
  readonly component: number
  readonly image: DatasetDescriptor
  /** Marks a pixel of the plane, so that its value can be cited. */
  readonly onCite: ((x: number, y: number) => void) | undefined
  readonly onComponent: (index: number) => void
  readonly onDataset: (id: string) => void
  readonly onIndex: (axisId: string, index: number, gesture?: symbol) => void
  readonly onSpectrum: (selection?: SpectrumSelection, gesture?: symbol) => void
  readonly pageRequest: SeriesReadRequest | undefined
  readonly pinnedRequest: SeriesReadRequest | undefined
  readonly plane: PlaneSelection
  readonly source: OpenedSourceDescriptor
  readonly spectrum: SpectrumSelection | undefined
}) {
  const [chosen, setChosen] = useState<string>()
  const [play, setPlay] = useState<symbol>()
  const [speed, setSpeed] = useState(4)
  const drag = useRef<symbol | undefined>(undefined)
  const indexOf = ({ id }: AxisDescriptor): number =>
    plane.fixedIndices.find(({ axisId }) => axisId === id)?.index ?? 0
  const fixed = planeAxes(image, plane)
  const open = pageRequest === undefined ? undefined : spectrum
  const isOpen = open !== undefined
  const wasOpen = useRef(isOpen)
  useEffect(() => {
    if (wasOpen.current === isOpen) return
    wasOpen.current = isOpen
    // The button that opened or closed the spectrum is gone. The keys go on at the image.
    if (document.activeElement === document.body) focusImage(document)
  }, [isOpen])
  // The head of an open spectrum has the buttons for its planes.
  const axes = fixed.filter(({ id }) => !(open?.kind === 'pixel' && open.axisId === id))
  const axis = axes.find(({ id }) => id === chosen) ?? axes[0]
  const index = axis ? indexOf(axis) : 0
  const count = axis ? planeCount(image, plane, axis) : 0
  const axisId = axis?.id
  const images = source.datasets.filter(
    ({ capabilities }) => capabilities.planeReads.kind !== 'none',
  )
  const companions = source.datasets.filter(isCompanion)
  const spectral = spectralAxes(image, plane)
  useEffect(() => {
    if (!play || axisId === undefined) return
    const stop = (): void => {
      if (document.hidden) setPlay(undefined)
    }
    document.addEventListener('visibilitychange', stop)
    const timer = window.setInterval(() => {
      if (!document.hidden && canAdvance()) onIndex(axisId, (index + 1) % count, play)
    }, 1000 / speed)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', stop)
    }
  }, [play, axisId, canAdvance, count, speed, index, onIndex])
  const seek = (value: number): void => {
    setPlay(undefined)
    if (axis && value !== index) onIndex(axis.id, value, drag.current)
  }
  const stopDrag = (): void => {
    drag.current = undefined
  }
  const readable = open?.kind === 'pixel' ? undefined : spectral[0]
  const channels = channelNames(source, image)
  const choices = images.length > 1 || channels.length > 0 || companions.length > 0
  const keysAxis = steppedAxis(image, plane, spectrum)
  const series =
    open?.kind === 'series' ? companions.find(({ id }) => id === open.datasetId) : undefined
  const openAxis =
    open?.kind === 'pixel' ? image.axes.find(({ id }) => id === open.axisId) : series?.axes[0]
  const openPlane = open?.kind === 'pixel' ? fixed.find(({ id }) => id === open.axisId) : undefined
  if (!choices && !axis && !readable && !openAxis) return null
  return (
    <section aria-label="Dataset navigation" className="plane-navigator">
      {choices ? (
        <div className="plane-sources">
          {images.length > 1 ? (
            <label>
              Image
              <select
                aria-label="Image dataset"
                value={image.id}
                onChange={(event) => {
                  setPlay(undefined)
                  onDataset(event.target.value)
                }}
              >
                {images.map((item, position) => (
                  <option key={item.id} value={item.id}>
                    {position + 1} · {item.name ?? item.id}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {channels.length > 0 ? (
            <label>
              Channel
              <select
                value={component}
                onChange={(event) => onComponent(Number(event.target.value))}
              >
                {channels.map((name, position) => (
                  <option key={image.components[position]?.id} value={position}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {companions.length > 0 ? (
            <label>
              Spectrum
              <select
                aria-label="Companion spectrum"
                value={spectrum?.kind === 'series' ? spectrum.datasetId : ''}
                onChange={(event) =>
                  onSpectrum(
                    event.target.value
                      ? { kind: 'series', datasetId: event.target.value, sample: 0 }
                      : undefined,
                  )
                }
              >
                <option value="">None, {formatCount(companions.length)} in this file</option>
                {companions.map((item, position) => (
                  <option key={item.id} value={item.id}>
                    {position + 1} · {item.name ?? item.id} ·{' '}
                    {formatCount(item.axes[0]?.length ?? 0)} samples
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      ) : null}
      {axis || readable ? (
        <div className="plane-track">
          {axis ? (
            <>
              {axes.length > 1 ? (
                <select
                  aria-label="Stack axis"
                  value={axis.id}
                  onChange={(event) => {
                    setPlay(undefined)
                    setChosen(event.target.value)
                  }}
                >
                  {axes.map((item) => (
                    <option key={item.id} value={item.id}>
                      {axisName(item)}, {formatCount(indexOf(item) + 1)} of{' '}
                      {formatCount(planeCount(image, plane, item))}
                    </option>
                  ))}
                </select>
              ) : (
                <h2>{axisName(axis)}</h2>
              )}
              <input
                aria-label={axisName(axis)}
                aria-valuetext={planeText(axis, index, count)}
                max={count}
                min={1}
                onChange={(event) => seek(event.currentTarget.valueAsNumber - 1)}
                onPointerCancel={stopDrag}
                onPointerDown={() => {
                  setPlay(undefined)
                  drag.current = Symbol('planes')
                }}
                onPointerUp={stopDrag}
                type="range"
                value={index + 1}
              />
              <PlaneStepper
                count={count}
                index={index}
                keys={axis.id === keysAxis?.id}
                names={stepNames(axis)}
                onIndex={seek}
                text={planeText(axis, index, count)}
              />
              <Button
                aria-label={play ? 'Stop' : 'Play'}
                aria-pressed={play !== undefined}
                className="ui-icon-button"
                onClick={() => setPlay(play ? undefined : Symbol('play'))}
                title={play ? 'Stop' : 'Show all planes one after the other'}
                variant="ghost"
              >
                <SourceIcon name={play ? 'pause' : 'play'} />
              </Button>
              <select
                aria-label="Planes per second"
                value={speed}
                onChange={(event) => setSpeed(Number(event.target.value))}
              >
                {SPEEDS.map((value) => (
                  <option key={value} value={value}>
                    {value} per second
                  </option>
                ))}
              </select>
            </>
          ) : null}
          {readable ? (
            <Button
              onClick={() => onSpectrum(middleSpectrum(image, plane, readable.id, spectrum))}
              title="Shows the spectrum of the pixel in the middle. Then click any other pixel."
            >
              <SourceIcon name="spectrum" />
              Read a spectrum
            </Button>
          ) : null}
        </div>
      ) : null}
      {open && openAxis && pageRequest ? (
        <SpectrumPanel
          axis={openAxis}
          client={client}
          fileName={source.source.name}
          key={JSON.stringify([pageRequest, pinnedRequest])}
          keys={openPlane !== undefined}
          name={series?.name ?? 'Spectrum'}
          onChange={onSpectrum}
          onCite={onCite}
          pinnedRequest={pinnedRequest}
          plane={
            openPlane && {
              index: indexOf(openPlane),
              onIndex: (next, gesture) => onIndex(openPlane.id, next, gesture),
            }
          }
          request={pageRequest}
          selection={open}
          throughPlanes={
            open.kind === 'pixel' &&
            spectrumAxes(image).find((way) => way.axisId === open.axisId)?.access === 'planes'
          }
        />
      ) : null}
    </section>
  )
}
