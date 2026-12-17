import { SERIES_PAGE_SIZE, type SeriesReadRequest } from '@pji-workbench/contracts'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import type { SpectrumSelection } from '@pji-workbench/workspace'
import { useEffect, useState } from 'react'
import { readSpectrumPage, type SpectrumPage } from '../features/source/spectrum-data.js'
import { SeriesChart, SpectrumTools } from './SeriesPreviewDialog.js'

export function SpectrumPanel({
  client,
  request,
  pinnedRequest,
  selection,
  onChange,
  onSlice,
}: {
  readonly client: ImagingWorkerClient
  readonly request: SeriesReadRequest
  readonly pinnedRequest: SeriesReadRequest | undefined
  readonly selection: SpectrumSelection
  readonly onChange: (selection?: SpectrumSelection, gesture?: symbol) => void
  readonly onSlice: ((axisId: string, index: number) => void) | undefined
}) {
  // Keyed by both requests. Cursor moves inside a page never trigger I/O.
  const [inputs] = useState({ request, pinnedRequest })
  const [page, setPage] = useState<SpectrumPage>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    const controller = new AbortController()
    void readSpectrumPage(client, inputs.request, inputs.pinnedRequest, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setPage(result)
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : 'Unable to read spectrum.')
      })
    return () => controller.abort()
  }, [client, inputs])
  const select = (sample: number, gesture?: symbol) => onChange({ ...selection, sample }, gesture)
  const pinned = selection.kind === 'pixel' ? selection.pinned : undefined
  function togglePin() {
    if (selection.kind !== 'pixel') return
    const { pinned: reference, ...pixel } = selection
    onChange(reference ? pixel : { ...pixel, pinned: { x: pixel.x, y: pixel.y } })
  }
  const preview = page?.current
  return (
    <section aria-label="Spectrum" className="spectrum-panel">
      <div className="spectrum-heading">
        <strong>
          {selection.kind === 'pixel'
            ? `Pixel (${selection.x}, ${selection.y})`
            : 'Companion spectrum'}
        </strong>
        {pinned ? (
          <strong className="spectrum-pinned">
            Pinned ({pinned.x}, {pinned.y})
          </strong>
        ) : null}
        <span title={preview?.name}>{pinned ? '' : preview?.name}</span>
        {preview && preview.length > SERIES_PAGE_SIZE ? (
          <>
            <button
              type="button"
              disabled={!request.start}
              onClick={() => select(request.start - SERIES_PAGE_SIZE)}
            >
              Previous samples
            </button>
            <button
              type="button"
              disabled={request.start + preview.x.length >= preview.length}
              onClick={() => select(request.start + preview.x.length)}
            >
              Next samples
            </button>
          </>
        ) : null}
        {selection.kind === 'pixel' ? (
          <button
            type="button"
            aria-pressed={!!pinned}
            onClick={togglePin}
            title="Compare two pixels on the current plane"
          >
            {pinned ? 'Unpin' : 'Pin pixel'}
          </button>
        ) : null}
        {selection.kind === 'pixel' && onSlice ? (
          <button type="button" onClick={() => onSlice(selection.axisId, selection.sample)}>
            Show slice
          </button>
        ) : null}
        {page ? <SpectrumTools client={client} page={page} onSample={select} /> : null}
        <button
          type="button"
          aria-label="Close spectrum"
          title="Close spectrum"
          onClick={() => onChange()}
        >
          ×
        </button>
      </div>
      {page ? (
        <SeriesChart
          preview={page.current}
          pinned={page.pinned}
          sample={selection.sample}
          start={request.start}
          onSample={select}
        />
      ) : (
        <p role="status">{error ?? 'Reading spectrum…'}</p>
      )}
    </section>
  )
}
