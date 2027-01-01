import { Button } from '@pji-workbench/ui'
import { datasetSelectMutation } from '@pji-workbench/workbench-core'
import { useEffect, useRef } from 'react'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import { handleDialogKeyDown } from './dialog-keyboard.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { Rebind } from './useRebind.js'

/** Another file than the one of the project needs the consent of the person. */
export function IdentityMismatchDialog({
  history,
  rebind,
  session,
}: {
  readonly history: WorkspaceHistoryControls
  readonly rebind: Rebind
  readonly session: AnalysisSession
}) {
  const { applyProjectMutation, historyState } = history
  const workspace = historyState.snapshot
  const { applyRebind, beginRebind, identityMismatch, setIdentityMismatch } = rebind
  const { activity } = session
  const first = useRef<HTMLButtonElement>(null)
  const isOpen = identityMismatch !== undefined
  useEffect(() => {
    if (isOpen) first.current?.focus()
  }, [isOpen])
  return identityMismatch === undefined ? null : (
    <div className="url-dialog-backdrop">
      <section
        aria-describedby="mismatch-text"
        aria-labelledby="mismatch-title"
        aria-modal="true"
        className="url-dialog"
        onKeyDown={(event) => handleDialogKeyDown(event)}
        role="alertdialog"
      >
        <h2 id="mismatch-title">This is another file</h2>
        <p id="mismatch-text">
          The project was saved with a file that has other bytes. Nothing was measured, and the
          saved project did not change.
        </p>
        <div className="identity-warning">
          <strong>{identityMismatch.openedSource.source.name}</strong>
          <span>Use it only when you replaced the file on purpose. All numbers can change.</span>
        </div>
        <div className="url-dialog__actions">
          <Button
            onClick={() => {
              setIdentityMismatch(undefined)
              beginRebind(identityMismatch.sourceId)
            }}
            ref={first}
            variant="primary"
          >
            Choose another file
          </Button>
          <Button
            onClick={() => {
              activity.current.syncGeneration(identityMismatch.openedSource.generation)
              if (workspace.active)
                applyProjectMutation(
                  datasetSelectMutation(
                    identityMismatch.sourceId,
                    workspace.active.datasetReferenceId,
                    identityMismatch.openedDataset.selection,
                  ),
                )
              applyRebind(
                identityMismatch.sourceId,
                identityMismatch.files,
                identityMismatch.openedSource,
                identityMismatch.openedDataset,
              )
            }}
          >
            Use this file
          </Button>
        </div>
      </section>
    </div>
  )
}
