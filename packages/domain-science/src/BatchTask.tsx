import type { BatchRecipeRow } from '@pji-workbench/materials-analysis'
import { Button, VisuallyHidden } from '@pji-workbench/ui'
import { useRef, useState } from 'react'
import { AmountField, MoreSettings, TaskButtons } from './analysis-fields.js'

const STATES: Readonly<Record<BatchRecipeRow<unknown>['status'], string>> = {
  queued: 'Waiting',
  running: 'Running',
  succeeded: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
}
const USUAL_CONCURRENCY = 2

export function formatBatchSourceIdentity(identity: string): string {
  const local = /^local-file:([^:]+):/.exec(identity)
  if (local?.[1] !== undefined) return local[1]
  if (!identity.startsWith('{'))
    return identity.length > 56 ? `${identity.slice(0, 53)}…` : identity
  try {
    const parsed: unknown = JSON.parse(identity)
    if (typeof parsed !== 'object' || parsed === null) return identity
    const record = parsed as Readonly<Record<string, unknown>>
    const reader = record['reader']
    const readerId =
      typeof reader === 'object' && reader !== null && 'id' in reader
        ? String(reader.id).replace(/^purejsimage\//, '')
        : undefined
    const resources = record['resources']
    const resource = Array.isArray(resources) ? resources[0] : undefined
    const name =
      typeof resource === 'object' && resource !== null && 'id' in resource
        ? String(resource.id)
        : typeof record['datasetId'] === 'string'
          ? record['datasetId']
          : undefined
    if (name !== undefined && readerId !== undefined) return `${name} · ${readerId}`
    if (name !== undefined) return name
  } catch {
    return identity
  }
  return identity.length > 56 ? `${identity.slice(0, 53)}…` : identity
}

/** The steps of the project on more files of the same kind. */
export function BatchTask({
  busy,
  message,
  onCancel,
  onCancelItem,
  onFiles,
  rows,
  steps,
}: {
  readonly busy: boolean
  readonly message?: string | undefined
  readonly onCancel: () => void
  readonly onCancelItem: (itemId: string) => void
  readonly onFiles: (files: readonly File[], concurrency: number) => void
  readonly rows: readonly BatchRecipeRow<unknown>[]
  /** The steps of this project in words. */
  readonly steps: readonly string[]
}) {
  const [concurrency, setConcurrency] = useState(USUAL_CONCURRENCY)
  const input = useRef<HTMLInputElement>(null)
  const ready = Number.isInteger(concurrency) && concurrency >= 1 && concurrency <= 4
  return (
    <div className="task-form">
      {steps.length === 0 ? (
        <p className="task-note">
          This project has no steps yet. Count particles or measure a surface first. Then the same
          steps can run on other files.
        </p>
      ) : (
        <>
          <p className="task-note">These steps run on each file, with the same settings:</p>
          <ol className="task-steps">
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <MoreSettings
            changed={concurrency === USUAL_CONCURRENCY ? 0 : 1}
            onReset={() => setConcurrency(USUAL_CONCURRENCY)}
          >
            <AmountField
              label="Files at the same time"
              maximum={4}
              minimum={1}
              note="More files need more memory"
              onChange={setConcurrency}
              step={1}
              value={concurrency}
            />
          </MoreSettings>
        </>
      )}
      <input
        aria-label="Files for the same steps"
        className="visually-hidden"
        multiple
        onChange={({ currentTarget }) => {
          const files = [...(currentTarget.files ?? [])]
          currentTarget.value = ''
          onFiles(files, concurrency)
        }}
        ref={input}
        tabIndex={-1}
        type="file"
      />
      <div className="task-run">
        <TaskButtons busy={busy}>
          {busy ? (
            <Button onClick={onCancel}>Cancel all</Button>
          ) : (
            <Button
              className="task-main"
              disabled={steps.length === 0 || !ready}
              onClick={() => input.current?.click()}
              variant="primary"
            >
              Choose files
            </Button>
          )}
        </TaskButtons>
        {busy ? <progress aria-label="Working" className="task-progress" /> : null}
        <p aria-live="polite" className="task-message">
          {message}
        </p>
      </div>
      {rows.length === 0 ? null : (
        <ul aria-label="Files of this run" className="task-files">
          {rows.map(({ error, itemId, sourceIdentity, sourceName, status }) => (
            <li data-status={status} key={itemId}>
              <span className="task-files__name" title={formatBatchSourceIdentity(sourceIdentity)}>
                {sourceName}
              </span>
              <span className="task-files__state">{STATES[status]}</span>
              {status === 'queued' || status === 'running' ? (
                <button className="task-link" onClick={() => onCancelItem(itemId)} type="button">
                  Cancel <VisuallyHidden>{sourceName}</VisuallyHidden>
                </button>
              ) : null}
              {error === undefined || status === 'cancelled' ? null : <p>{error}</p>}
            </li>
          ))}
        </ul>
      )}
      <p className="task-note">
        The files stay on this computer. The list shows which files the steps work for. It does not
        keep the numbers of each file yet.
      </p>
    </div>
  )
}
