import { formatCount, SERIES_PAGE_SIZE } from '@pji-workbench/contracts'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { Button, Icon } from '@pji-workbench/ui'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { downloadBlob, exportName, MAX_EXPORT_ROWS } from '../export.js'
import { SourceIcon } from './source-icons.js'
import { peakSample, type SpectrumPage, spectrumCsv } from './spectrum-data.js'

/** The other pages of a spectrum that is too long for one. */
export function SamplePages({
  count,
  length,
  onPage,
  start,
}: {
  readonly count: number
  readonly length: number
  readonly onPage: (start: number) => void
  readonly start: number
}) {
  if (length <= SERIES_PAGE_SIZE) return null
  return (
    <div className="spectrum-pages">
      <Button disabled={start === 0} onClick={() => onPage(start - SERIES_PAGE_SIZE)}>
        Previous samples
      </Button>
      <span>
        {formatCount(start + 1)} to {formatCount(start + count)} of {formatCount(length)}
      </span>
      <Button disabled={start + count >= length} onClick={() => onPage(start + count)}>
        Next samples
      </Button>
    </div>
  )
}

/** Go to the largest value, and save the numbers. */
export function SpectrumTools({
  children,
  client,
  fileName,
  onIndex,
  page,
}: {
  readonly children?: ReactNode
  readonly client: ImagingWorkerClient
  readonly fileName: string
  readonly onIndex: (index: number) => void
  readonly page: SpectrumPage
}) {
  const controller = useRef<AbortController | undefined>(undefined)
  const [saved, setSaved] = useState<number>()
  const [error, setError] = useState<string>()
  const { current, request } = page
  const peak = useMemo(() => peakSample(current), [current])
  const start = request?.start ?? 0
  const paged = current.length > current.x.length
  const onlyPage = paged && (request === undefined || current.length > MAX_EXPORT_ROWS)
  useEffect(() => () => controller.current?.abort(), [])
  async function save(): Promise<void> {
    if (controller.current) return
    const run = new AbortController()
    controller.current = run
    setSaved(0)
    setError(undefined)
    try {
      const blob = await spectrumCsv(
        page,
        paged && !onlyPage ? { client, signal: run.signal, onProgress: setSaved } : undefined,
      )
      if (!run.signal.aborted)
        downloadBlob(
          blob,
          exportName(
            fileName,
            onlyPage ? `spectrum-${start + 1}-${start + current.x.length}.csv` : 'spectrum.csv',
          ),
        )
    } catch (failure) {
      if (!run.signal.aborted)
        setError(failure instanceof Error ? failure.message : 'The spectrum could not be saved.')
    } finally {
      controller.current = undefined
      if (!run.signal.aborted) setSaved(undefined)
    }
  }
  const peakName = paged ? 'Page peak' : 'Peak'
  const saveName = onlyPage ? 'Page CSV' : 'CSV'
  return (
    <>
      <Button
        aria-label={peakName}
        disabled={peak === undefined}
        onClick={() => {
          if (peak !== undefined) onIndex(start + peak)
        }}
        title={paged ? 'Go to the largest value of these samples' : 'Go to the largest value'}
        variant="ghost"
      >
        <SourceIcon name="peak" />
        <span>{peakName}</span>
      </Button>
      {children}
      {saved === undefined ? (
        <Button
          aria-label={saveName}
          onClick={() => void save()}
          title={
            onlyPage ? 'Save these samples with all digits' : 'Save all samples with all digits'
          }
          variant="ghost"
        >
          <Icon name="download" size={16} />
          <span>{saveName}</span>
        </Button>
      ) : (
        <Button
          onClick={() => {
            controller.current?.abort()
            setSaved(undefined)
          }}
          variant="ghost"
        >
          Cancel, {formatCount(saved)} of {formatCount(current.length)}
        </Button>
      )}
      {error ? <p role="alert">{error}</p> : null}
    </>
  )
}
