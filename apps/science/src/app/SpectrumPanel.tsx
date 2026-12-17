import {
  SERIES_PAGE_SIZE,
  type SeriesPreview,
  type SeriesReadRequest,
} from '@pji-workbench/contracts'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import type { SpectrumSelection } from '@pji-workbench/workspace'
import { useEffect, useState } from 'react'
import { SeriesChart } from './SeriesPreviewDialog.js'

export function SpectrumPanel({
  client,
  request,
  selection,
  onChange,
  onSlice,
}: {
  readonly client: ImagingWorkerClient
  readonly request: SeriesReadRequest
  readonly selection: SpectrumSelection
  readonly onChange: (selection?: SpectrumSelection, gesture?: symbol) => void
  readonly onSlice: ((axisId: string, index: number) => void) | undefined
}) {
  // The parent keys the panel by Worker request, so cursor motion within
  // the same page reuses its data and a changed pixel cannot show stale data.
  const [page] = useState(request)
  const [preview, setPreview] = useState<SeriesPreview>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    const controller = new AbortController()
    void client
      .readSeries(page, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setPreview(result)
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : 'Unable to read spectrum.')
      })
    return () => controller.abort()
  }, [client, page])
  const select = (sample: number, gesture?: symbol) => onChange({ ...selection, sample }, gesture)
  return (
    <section aria-label="Spectrum" className="spectrum-panel">
      <div className="spectrum-heading">
        <strong>
          {selection.kind === 'pixel'
            ? `Pixel (${selection.x}, ${selection.y})`
            : 'Companion spectrum'}
        </strong>
        <span title={preview?.name}>{preview?.name}</span>
        {preview && preview.length > SERIES_PAGE_SIZE ? (
          <>
            <button
              type="button"
              disabled={!page.start}
              onClick={() => select(page.start - SERIES_PAGE_SIZE)}
            >
              Previous samples
            </button>
            <button
              type="button"
              disabled={page.start + preview.x.length >= preview.length}
              onClick={() => select(page.start + preview.x.length)}
            >
              Next samples
            </button>
          </>
        ) : null}
        {selection.kind === 'pixel' && onSlice ? (
          <button type="button" onClick={() => onSlice(selection.axisId, selection.sample)}>
            Show slice
          </button>
        ) : null}
        <button
          type="button"
          aria-label="Close spectrum"
          title="Close spectrum"
          onClick={() => onChange()}
        >
          ×
        </button>
      </div>
      {preview ? (
        <SeriesChart
          preview={preview}
          sample={selection.sample}
          start={page.start}
          onSample={select}
        />
      ) : (
        <p role="status">{error ?? 'Reading spectrum…'}</p>
      )}
    </section>
  )
}
