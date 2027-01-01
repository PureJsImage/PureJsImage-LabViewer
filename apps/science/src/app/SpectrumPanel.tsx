import {
  type AxisDescriptor,
  formatCount,
  type SeriesPreview,
  type SeriesReadRequest,
} from '@pji-workbench/contracts'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { Button, Icon } from '@pji-workbench/ui'
import type { SpectrumSelection } from '@pji-workbench/workspace'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { axisName, planeText, stepNames } from '../features/source/axis-words.js'
import { PlaneStepper } from '../features/source/PlaneStepper.js'
import { SpectrumChart, type SpectrumCursor } from '../features/source/SpectrumChart.js'
import { SamplePages, SpectrumTools } from '../features/source/SpectrumTools.js'
import { SourceIcon } from '../features/source/source-icons.js'
import {
  difference,
  readSpectrumPage,
  type SpectrumPage,
} from '../features/source/spectrum-data.js'
import { type SpectrumScale, spectrumScale } from '../features/source/spectrum-scale.js'

/** The plane on the screen, when the samples of the spectrum are the planes. */
export interface SpectrumPlane {
  readonly index: number
  readonly onIndex: (index: number, gesture?: symbol) => void
}

/** The value of the marked sample beside the one of the kept pixel. */
function Comparison({
  current,
  kept,
  place,
  sample,
  scale,
  selection,
}: {
  readonly current: SeriesPreview
  readonly kept: SeriesPreview
  readonly place: Readonly<{ x: number; y: number }>
  /** Counted from the start of the page. */
  readonly sample: number
  readonly scale: SpectrumScale
  readonly selection: Extract<SpectrumSelection, { kind: 'pixel' }>
}) {
  if (place.x === selection.x && place.y === selection.y)
    return <p className="spectrum-compare">Click another pixel to compare its spectrum.</p>
  return (
    <dl className="spectrum-compare">
      <div>
        <dt data-line="current">
          Pixel {selection.x}, {selection.y}
        </dt>
        <dd>{scale.valueText(current.y[sample])}</dd>
      </div>
      <div>
        <dt data-line="kept">
          Kept {place.x}, {place.y}
        </dt>
        <dd>{scale.valueText(kept.y[sample])}</dd>
      </div>
      <div>
        <dt>Difference</dt>
        <dd>{scale.valueText(difference(current.y[sample], kept.y[sample]))}</dd>
      </div>
    </dl>
  )
}

/** The spectrum of one pixel, or one that the file holds beside its image. */
export function SpectrumPanel({
  axis,
  client,
  fileName,
  first,
  keys,
  name,
  onChange,
  onCite,
  pinnedRequest,
  plane,
  request,
  selection,
  throughPlanes,
  tools,
}: {
  /** The axis of the spectrum. */
  readonly axis: AxisDescriptor
  readonly client: ImagingWorkerClient
  /** The open file. Saved numbers are named after it. */
  readonly fileName: string
  /** Samples that are read already. */
  readonly first?: SpectrumPage | undefined
  /** The keys [ and ] move along this spectrum. */
  readonly keys: boolean
  /** The name of a spectrum beside the image. */
  readonly name: string
  readonly onChange: (selection?: SpectrumSelection, gesture?: symbol) => void
  readonly onCite: ((x: number, y: number) => void) | undefined
  readonly pinnedRequest: SeriesReadRequest | undefined
  readonly plane: SpectrumPlane | undefined
  /** Missing when no more samples can be read. */
  readonly request: SeriesReadRequest | undefined
  readonly selection: SpectrumSelection
  /** Each sample is read from its own plane. */
  readonly throughPlanes: boolean
  /** More buttons for the head. */
  readonly tools?: ReactNode
}) {
  // Keyed by both requests. Moving the marked sample inside a page reads nothing.
  const [inputs] = useState({ first, pinnedRequest, request })
  const [page, setPage] = useState(first)
  const [error, setError] = useState<string>()
  const [progress, setProgress] = useState<readonly [done: number, total: number]>()
  useEffect(() => {
    if (inputs.first !== undefined || inputs.request === undefined) return
    const controller = new AbortController()
    const { signal } = controller
    readSpectrumPage(client, inputs.request, inputs.pinnedRequest, signal, (done, total) => {
      if (!signal.aborted) setProgress([done, total])
    })
      .then((result) => {
        if (!signal.aborted) setPage(result)
      })
      .catch((failure: unknown) => {
        if (!signal.aborted)
          setError(failure instanceof Error ? failure.message : 'The file could not be read.')
      })
    return () => controller.abort()
  }, [client, inputs])
  const start = inputs.request?.start ?? 0
  const scale = useMemo(
    () => page && spectrumScale(page.current, page.pinned, start),
    [page, start],
  )

  const count = page?.current.length ?? axis.length
  const showPage = (sample: number, gesture?: symbol): void =>
    onChange({ ...selection, sample }, gesture)
  const cursor: SpectrumCursor = {
    index: plane?.index ?? selection.sample,
    count,
    name: axisName(axis),
    text: (index) => planeText(axis, index, count, scale?.placeText(index - start)),
    onIndex: plane?.onIndex ?? showPage,
  }
  const pixel = selection.kind === 'pixel' ? selection : undefined
  const kept = pixel?.pinned
  function toggleKept(): void {
    if (pixel === undefined) return
    const { pinned, ...alone } = pixel
    onChange(pinned ? alone : { ...alone, pinned: { x: pixel.x, y: pixel.y } })
  }
  const keepName = kept ? 'Stop comparing' : 'Keep to compare'
  return (
    <section aria-label="Spectrum" className="spectrum-panel">
      <div className="spectrum-head">
        <h3 title={name}>{pixel ? `Spectrum of pixel ${pixel.x}, ${pixel.y}` : name}</h3>
        <span className="spectrum-head__value" title="The value of the marked sample">
          {scale && page
            ? page.current.x[cursor.index - start] === undefined
              ? scale.unit
              : scale.valueText(page.current.y[cursor.index - start])
            : null}
        </span>
        <PlaneStepper
          count={count}
          index={cursor.index}
          keys={keys}
          names={stepNames(axis)}
          onIndex={cursor.onIndex}
          text={cursor.text(cursor.index)}
        />
        {page ? (
          <SpectrumTools client={client} fileName={fileName} onIndex={cursor.onIndex} page={page}>
            {pixel ? (
              <Button
                aria-label={keepName}
                aria-pressed={kept !== undefined}
                onClick={toggleKept}
                title={
                  kept ? 'Show only one spectrum' : 'Keep this spectrum and click another pixel'
                }
                variant="ghost"
              >
                <SourceIcon name="keep" />
                <span>{keepName}</span>
              </Button>
            ) : null}
          </SpectrumTools>
        ) : null}
        {pixel && onCite ? (
          <Button
            aria-label="Cite"
            onClick={() => onCite(pixel.x, pixel.y)}
            title="Mark this pixel with a point. Its value can be cited in Measure."
            variant="ghost"
          >
            <SourceIcon name="cite" />
            <span>Cite</span>
          </Button>
        ) : null}
        {tools}
        <Button
          aria-label="Close spectrum"
          className="ui-icon-button"
          onClick={() => onChange()}
          title="Close spectrum"
          variant="ghost"
        >
          <Icon name="close" size={16} />
        </Button>
      </div>
      {page && scale ? (
        <>
          {pixel && kept && page.pinned ? (
            <Comparison
              current={page.current}
              kept={page.pinned}
              place={kept}
              sample={cursor.index - start}
              scale={scale}
              selection={pixel}
            />
          ) : null}
          <SpectrumChart
            cursor={cursor}
            kept={page.pinned}
            preview={page.current}
            scale={scale}
            start={start}
          />
          {request === undefined ? null : (
            <SamplePages
              count={page.current.x.length}
              length={count}
              onPage={showPage}
              start={start}
            />
          )}
        </>
      ) : error ? (
        <p className="spectrum-state" role="alert">
          The spectrum could not be read. {error}
        </p>
      ) : (
        <div className="spectrum-state">
          <p role="status">
            {throughPlanes ? `Reading ${formatCount(count)} planes` : 'Reading the spectrum'}
          </p>
          {progress ? (
            <progress aria-label="Samples that are read" max={progress[1]} value={progress[0]} />
          ) : null}
          <Button onClick={() => onChange()}>Cancel</Button>
        </div>
      )}
    </section>
  )
}
