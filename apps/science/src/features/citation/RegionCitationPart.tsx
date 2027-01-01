import { formatCount } from '@pji-workbench/contracts'
import { Button } from '@pji-workbench/ui'
import { useState } from 'react'
import { Facts } from '../measure/Facts.js'
import { Mark } from '../measure/marks.js'
import { shortHash } from './file-hash.js'
import type { RegionCitation } from './useRegionCitations.js'

function CopyTextButton({ onCopy }: { readonly onCopy: () => Promise<void> }) {
  const [state, setState] = useState<'ready' | 'copied' | 'failed'>('ready')
  return (
    <>
      <Button
        onClick={() => {
          onCopy().then(
            () => setState('copied'),
            () => setState('failed'),
          )
        }}
      >
        Copy as text
      </Button>
      <span aria-live="polite" className="measure-note">
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'The browser did not allow it.' : ''}
      </span>
    </>
  )
}

/** Cite, then the answer of the library. Without its answer there is nothing to save. */
export function RegionCitationPart({
  citation,
  obstacle,
  onCancel,
  onCite,
  onCopyText,
  onSave,
}: {
  readonly citation: RegionCitation | undefined
  /** Why there can be no citation. */
  readonly obstacle: string | undefined
  readonly onCancel: () => void
  readonly onCite: () => void
  readonly onCopyText: () => Promise<void>
  readonly onSave: () => void
}) {
  const copy = <CopyTextButton onCopy={onCopyText} />
  if (obstacle !== undefined)
    return (
      <div className="measure-section measure-citation">
        <p className="measure-note">{obstacle}</p>
        <div className="measure-buttons">{copy}</div>
      </div>
    )
  if (citation?.state === 'checking')
    return (
      <div className="measure-section measure-citation">
        <div className="measure-state">
          <p role="status">Checking the number against the file…</p>
          <Button onClick={onCancel}>Cancel</Button>
        </div>
      </div>
    )
  if (citation?.state !== 'checked')
    return (
      <div className="measure-section measure-citation">
        {citation === undefined ? null : <p role="alert">{citation.message}</p>}
        <div className="measure-buttons">
          <Button onClick={onCite} variant={citation === undefined ? 'primary' : 'secondary'}>
            {citation === undefined ? 'Cite' : 'Check again'}
          </Button>
          {copy}
        </div>
      </div>
    )
  const { file, notes, stored, unit, value } = citation.checked
  return (
    <div className="measure-section measure-citation">
      <h3 className="measure-verdict" data-verdict="yes">
        <Mark name="check" />
        <span role="status">Citation checked against the file</span>
      </h3>
      <Facts
        facts={[
          { label: 'File', value: file.name, detail: `${formatCount(file.bytes)} bytes` },
          { label: 'SHA-256', value: shortHash(file.sha256) },
          {
            label: stored ? 'Stored count' : 'Number',
            value: unit === undefined ? String(value) : `${value} ${unit}`,
          },
        ]}
      />
      {notes.map((note) => (
        <p className="measure-note" key={note}>
          {note}
        </p>
      ))}
      <div className="measure-buttons">
        <Button onClick={onSave} variant="primary">
          Save citation
        </Button>
        {copy}
      </div>
    </div>
  )
}
