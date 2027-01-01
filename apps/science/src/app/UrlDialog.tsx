import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { Button } from '@pji-workbench/ui'
import { remoteSourceLocator } from '@pji-workbench/workbench-core'
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { locatorForOpenedOmeZarr, withOmeZarrOpenError } from '../features/source/ome-zarr-open.js'
import { handleDialogKeyDown } from './dialog-keyboard.js'
import type { Opening } from './useOpening.js'

/** The dialog for a web address, and where the focus goes when it closes. */
export function useUrlDialog() {
  const [urlDialog, setUrlDialog] = useState(false)
  const [urlDialogKind, setUrlDialogKind] = useState<'remote' | 'ome-zarr'>('remote')
  const urlInput = useRef<HTMLInputElement>(null)
  const urlDialogReturnFocus = useRef<HTMLElement>(null)
  const [remoteUrl, setRemoteUrl] = useState('')
  const openUrlDialog = useCallback((): void => {
    setUrlDialogKind('remote')
    if (!urlDialogReturnFocus.current?.isConnected)
      urlDialogReturnFocus.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null
    setUrlDialog(true)
  }, [])
  const openOmeZarrUrlDialog = useCallback((): void => {
    setUrlDialogKind('ome-zarr')
    if (!urlDialogReturnFocus.current?.isConnected)
      urlDialogReturnFocus.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null
    setUrlDialog(true)
  }, [])
  const closeUrlDialog = useCallback((): void => {
    const target = urlDialogReturnFocus.current
    setUrlDialog(false)
    requestAnimationFrame(() => {
      if (target?.isConnected) target.focus()
      urlDialogReturnFocus.current = null
    })
  }, [])
  useEffect(() => {
    if (urlDialog) urlInput.current?.focus()
    else urlDialogReturnFocus.current = null
  }, [urlDialog])

  return {
    closeUrlDialog,
    openOmeZarrUrlDialog,
    openUrlDialog,
    remoteUrl,
    setRemoteUrl,
    urlDialog,
    urlDialogKind,
    urlDialogReturnFocus,
    urlInput,
  } as const
}

export type UrlDialogState = ReturnType<typeof useUrlDialog>

export function UrlDialog({
  client,
  dialog,
  onOpen: runOpen,
}: {
  readonly client: ImagingWorkerClient
  readonly dialog: UrlDialogState
  readonly onOpen: Opening['runOpen']
}) {
  const { closeUrlDialog, remoteUrl, setRemoteUrl, urlDialogKind, urlInput } = dialog
  const submitRemote = (event: FormEvent): void => {
    event.preventDefault()
    const url = remoteUrl
    const kind = urlDialogKind
    closeUrlDialog()
    if (kind === 'ome-zarr') {
      void runOpen(
        (nextGeneration, signal) =>
          withOmeZarrOpenError(() => client.openOmeZarrRemote(url, nextGeneration, signal)),
        (openedSource) => locatorForOpenedOmeZarr(openedSource),
      )
      return
    }
    void runOpen(
      (nextGeneration, signal) => client.openRemote(url, nextGeneration, signal, 'paged'),
      {
        ...remoteSourceLocator(url),
      },
    )
  }
  return (
    <div className="url-dialog-backdrop">
      <form
        aria-label={
          urlDialogKind === 'ome-zarr'
            ? 'Open remote OME-Zarr store'
            : 'Open remote scientific source'
        }
        aria-modal="true"
        className="url-dialog"
        onKeyDown={(event) => handleDialogKeyDown(event, closeUrlDialog)}
        onSubmit={submitRemote}
        role="dialog"
      >
        <h2>{urlDialogKind === 'ome-zarr' ? 'Open OME-Zarr URL' : 'Open remote source'}</h2>
        <p>
          {urlDialogKind === 'ome-zarr'
            ? 'HTTPS is required outside localhost. Paste a store root, zarr.json, .zgroup, or .zattrs URL. The server must support CORS and Range.'
            : 'HTTPS is required outside localhost. The server must support CORS and byte ranges.'}
        </p>
        <label>
          Source URL
          <input
            onChange={(event) => setRemoteUrl(event.target.value)}
            placeholder={
              urlDialogKind === 'ome-zarr'
                ? 'https://example.org/store.ome.zarr/'
                : 'https://example.org/volume.mrc'
            }
            ref={urlInput}
            required
            type="url"
            value={remoteUrl}
          />
        </label>
        <div className="url-dialog__actions">
          <Button onClick={closeUrlDialog} type="button">
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            Open URL
          </Button>
        </div>
      </form>
    </div>
  )
}
