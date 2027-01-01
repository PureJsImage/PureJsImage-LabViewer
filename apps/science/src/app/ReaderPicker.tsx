import type { ReaderDescriptor } from '@pji-workbench/contracts'
import {
  type LocalReaderSelection,
  requiresLocalFolder,
  supportsLocalFolder,
} from '@pji-workbench/imaging'
import { useEffect, useRef, useState } from 'react'

interface ReaderPickerProps {
  readonly readers: readonly ReaderDescriptor[]
  readonly expanded: boolean
  readonly onExpanded: (expanded: boolean) => void
  readonly onOpen: (files: readonly File[], selection: LocalReaderSelection) => void
  readonly onInventory: (file: File) => void
  readonly onOmeZarr: () => void
}

export function ReaderPicker({
  expanded,
  onExpanded,
  readers,
  onOpen,
  onInventory,
  onOmeZarr,
}: ReaderPickerProps) {
  const [query, setQuery] = useState('')
  const [arrayPath, setArrayPath] = useState('SKY')
  const summary = useRef<HTMLElement>(null)
  // A message can lead here. The list is long, so its head goes to the top.
  useEffect(() => {
    if (!expanded) return
    summary.current?.scrollIntoView({ block: 'start' })
    summary.current?.focus({ preventScroll: true })
  }, [expanded])
  const files = useRef<HTMLInputElement>(null)
  const inventory = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)
  const selected = useRef<LocalReaderSelection | undefined>(undefined)
  const needle = query.trim().toLowerCase()
  const matches = !expanded
    ? []
    : readers.filter(({ id, format, extensions }) =>
        [format, id.slice('purejsimage/'.length), ...extensions.map((ext) => `.${ext}`)].some(
          (value) => value.toLowerCase().includes(needle),
        ),
      )

  function choose(readerId: string, directory: boolean) {
    if (readerId === 'purejsimage/ome-zarr') return onOmeZarr()
    selected.current =
      readerId === 'purejsimage/astro-zarr'
        ? { readerId, arrayPath: arrayPath.trim() || 'SKY' }
        : { readerId }
    const input = directory ? folder.current : files.current
    input?.click()
  }
  function open(input: HTMLInputElement) {
    const selection = selected.current
    if (selection && input.files?.length) {
      onOpen([...input.files], selection)
      onExpanded(false)
    }
    input.value = ''
    selected.current = undefined
  }

  return (
    <details
      className="reader-list"
      onToggle={(event) => onExpanded(event.currentTarget.open)}
      open={expanded}
    >
      <summary ref={summary}>Supported formats ({readers.length})</summary>
      <button type="button" className="reader-folder" onClick={() => inventory.current?.click()}>
        Review a scan inventory…
      </button>
      <input
        ref={inventory}
        type="file"
        accept=".json"
        hidden
        aria-label="Choose a scan inventory"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0]
          if (file) onInventory(file)
          e.currentTarget.value = ''
        }}
      />
      <input
        type="search"
        aria-label="Search readers"
        placeholder="Format or extension"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <p>Choose a format, then choose its files. Choose files that belong together in one go.</p>
      <input
        ref={files}
        aria-label="Choose files for selected reader"
        className="visually-hidden"
        tabIndex={-1}
        type="file"
        multiple
        onChange={(e) => open(e.currentTarget)}
      />
      <input
        ref={folder}
        aria-label="Choose folder for selected reader"
        className="visually-hidden"
        tabIndex={-1}
        type="file"
        multiple
        {...{ webkitdirectory: '', directory: '' }}
        onChange={(e) => open(e.currentTarget)}
      />
      {expanded && matches.length === 0 ? <p>No format has these words.</p> : null}
      <ul>
        {matches.map(({ id, format, extensions }) => {
          const directory = requiresLocalFolder(id) || id === 'purejsimage/ome-zarr'
          return (
            <li key={id}>
              <button
                type="button"
                aria-label={`Open ${directory ? 'folder' : 'files'} as ${format}`}
                onClick={() => choose(id, directory)}
              >
                <span>{format}</span>
                <small>
                  {directory ? 'Folder · ' : ''}
                  {extensions.map((ext) => `.${ext}`).join(' ')}
                </small>
              </button>
              {id === 'purejsimage/astro-zarr' ? (
                <label>
                  Array path
                  <input
                    type="text"
                    placeholder="SKY"
                    value={arrayPath}
                    onChange={(event) => setArrayPath(event.target.value)}
                  />
                </label>
              ) : null}
              {!directory && supportsLocalFolder(id) ? (
                <button
                  className="reader-folder"
                  type="button"
                  aria-label={`Open folder as ${format}`}
                  onClick={() => choose(id, true)}
                >
                  Open folder
                </button>
              ) : null}
            </li>
          )
        })}
      </ul>
    </details>
  )
}
