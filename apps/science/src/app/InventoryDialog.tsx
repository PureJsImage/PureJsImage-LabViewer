import type { InventoryGroup, InventoryPlane, InventoryReview } from '@pji-workbench/contracts'
import { displayCalibration } from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { Button } from '@pji-workbench/ui'
import { useLayoutEffect, useRef, useState } from 'react'
import './inventory.css'

interface Props {
  readonly file: File
  readonly client: ImagingWorkerClient
  readonly onReplace: (file: File) => void
  readonly onOpen: (
    files: readonly File[],
    group: InventoryGroup,
    index: number,
    signal: AbortSignal,
  ) => Promise<void>
  readonly onClose: () => void
}

function scale(plane: InventoryPlane) {
  function axis(id: string) {
    const a = plane.axes.find((axis) => axis.id === id)
    if (a?.coordinates.type !== 'linear' || !a.unit || a.calibration.includes('format-default'))
      return
    return { id, kind: a.kind, length: a.length, unit: a.unit, coordinates: a.coordinates }
  }
  const xy = displayCalibration(axis('x'), axis('y'))
  if (!xy || !Number.isFinite(xy.stepX + xy.stepY) || !xy.stepX || !xy.stepY)
    return 'Pixels only. The list has no common scale for X and Y.'
  const x = Number(xy.stepX.toPrecision(5))
  const y = Number(xy.stepY.toPrecision(5))
  return `Scale in the list: ${x === y ? x : `X ${x}, Y ${y}`} ${xy.unit}/px`
}

export default function InventoryDialog({ file, client, onReplace, onOpen, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const replacement = useRef<HTMLInputElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const attempt = useRef<AbortController | undefined>(undefined)
  const [review, setReview] = useState<InventoryReview>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [primary, setPrimary] = useState('')
  const [dataset, setDataset] = useState(0)
  const needle = query.toLowerCase()
  const groups =
    review?.groups.filter(
      (g) => g.primary.toLowerCase().includes(needle) || g.format.toLowerCase().includes(needle),
    ) ?? []
  const group = groups.find((g) => g.primary === primary) ?? groups[0]
  const plane = group?.planes.find((p) => p.index === dataset) ?? group?.planes[0]

  // A later effect could run after the event that the dialog before was closed.
  useLayoutEffect(() => {
    dialog.current?.showModal()
    const task = new AbortController()
    attempt.current = task
    setBusy(false)
    setError(undefined)
    setReview(undefined)
    setQuery('')
    setPrimary('')
    setDataset(0)
    void client.reviewInventory(file, task.signal).then(
      (result) => {
        if (!task.signal.aborted) setReview(result)
      },
      (reason: unknown) => {
        if (!task.signal.aborted)
          setError(reason instanceof Error ? reason.message : 'This list cannot be read.')
      },
    )
    return () => attempt.current?.abort()
  }, [file, client])

  async function open(files: File[]) {
    if (!group || group.reason || !plane || busy || !files.length) return
    const task = new AbortController()
    attempt.current = task
    setError(undefined)
    setBusy(true)
    try {
      await onOpen(files, group, plane.index, task.signal)
      if (!task.signal.aborted) dialog.current?.close()
    } catch (reason) {
      if (!task.signal.aborted)
        setError(reason instanceof Error ? reason.message : 'These files do not fit the list.')
    } finally {
      if (!task.signal.aborted) setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      className="scan-review"
      aria-labelledby="scan-title"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={() => attempt.current?.abort()}
      onClose={(event) => {
        // The browser tells it late. The next list can be open in this dialog already.
        if (!event.currentTarget.open) onClose()
      }}
    >
      <header>
        <div>
          <h2 id="scan-title">Review scan inventory</h2>
          {review ? (
            <p>
              {review.files} files in {review.groups.length} groups, {review.skipped} left out
            </p>
          ) : null}
        </div>
        <input
          ref={replacement}
          type="file"
          hidden
          accept=".json"
          aria-label="Replace scan inventory"
          onChange={(e) => {
            const next = e.currentTarget.files?.[0]
            if (next) {
              attempt.current?.abort()
              onReplace(next)
            }
            e.currentTarget.value = ''
          }}
        />
        <Button onClick={() => replacement.current?.click()}>Choose another list</Button>
      </header>
      {review ? (
        <div className="scan-columns">
          <div className="scan-groups">
            <input
              type="search"
              aria-label="Filter groups"
              placeholder="File name or format"
              value={query}
              disabled={busy}
              onChange={(e) => {
                setQuery(e.currentTarget.value)
                setDataset(0)
                setError(undefined)
              }}
            />
            <div>
              {groups.map((item) => (
                <button
                  key={item.primary}
                  type="button"
                  aria-pressed={group === item}
                  disabled={busy}
                  onClick={() => {
                    setPrimary(item.primary)
                    setDataset(0)
                    setError(undefined)
                  }}
                >
                  <strong>{item.primary}</strong>
                  <span>
                    {item.format},{' '}
                    {item.members.length === 1 ? '1 file' : `${item.members.length} files`}
                  </span>
                  {item.reason ? <small>Not from this list</small> : null}
                </button>
              ))}
            </div>
          </div>
          <section aria-label="Selected group">
            {!group ? (
              <p>
                {review.groups.length ? 'No group has these words.' : 'This list has no groups.'}
              </p>
            ) : (
              <>
                <h3>{group.format}</h3>
                {group.datasetCount > group.planes.length && group.planes.length > 0 ? (
                  <p>
                    {group.planes.length} of {group.datasetCount} datasets have an image plane in
                    the list.
                  </p>
                ) : null}
                <p>Files that belong together</p>
                <ul>
                  {group.members.map((m) => (
                    <li key={m.path}>
                      <span>{m.path}</span> <small>{m.role}</small>
                    </li>
                  ))}
                </ul>
                {group.reason ? <p className="scan-warning">{group.reason}</p> : null}
                {plane ? (
                  <>
                    {group.datasetCount > 1 ? (
                      <label>
                        Dataset
                        <select
                          disabled={busy}
                          value={plane.index}
                          onChange={(e) => {
                            setError(undefined)
                            setDataset(Number(e.currentTarget.value))
                          }}
                        >
                          {group.planes.map((p) => (
                            <option key={p.index} value={p.index}>
                              {p.index}: {p.width} × {p.height} px
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                    <h3>
                      {plane.width} × {plane.height} px, {plane.sampleType}
                    </h3>
                    <p>{scale(plane)}</p>
                    {plane.axes
                      .filter((a) => a.id !== 'x' && a.id !== 'y')
                      .map((a) => (
                        <p key={a.id}>
                          {a.id}: {a.length} samples{a.unit ? ` (${a.unit})` : ''}
                        </p>
                      ))}
                  </>
                ) : null}
                {!group.reason ? (
                  <p>
                    Choose all of these files in one go. Before they open, the Lab checks their
                    names, sizes, checksums and datasets against the list.
                  </p>
                ) : null}
              </>
            )}
          </section>
        </div>
      ) : error ? null : (
        <p role="status">Reading the list…</p>
      )}
      {error ? <p role="alert">{error} Nothing was changed.</p> : null}
      <footer>
        <span role="status">{busy ? 'Checking the files…' : 'The files stay on this device.'}</span>
        <input
          ref={picker}
          hidden
          type="file"
          multiple
          aria-label="Select inventory files"
          onChange={(e) => {
            void open([...(e.currentTarget.files ?? [])])
            e.currentTarget.value = ''
          }}
        />
        <Button
          onClick={() => {
            attempt.current?.abort()
            dialog.current?.close()
          }}
        >
          {busy ? 'Cancel' : 'Close'}
        </Button>
        {group && !group.reason && plane ? (
          <Button variant="primary" disabled={busy} onClick={() => picker.current?.click()}>
            Choose files and open
          </Button>
        ) : null}
      </footer>
    </dialog>
  )
}
