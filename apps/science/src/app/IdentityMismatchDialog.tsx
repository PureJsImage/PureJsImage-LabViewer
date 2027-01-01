import { Button } from '@pji-workbench/ui'
import { datasetSelectMutation } from '@pji-workbench/workbench-core'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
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
  return identityMismatch === undefined ? null : (
    <div className="url-dialog-backdrop">
      <section aria-label="Source identity mismatch" className="url-dialog" role="alertdialog">
        <h2>Source identity mismatch</h2>
        <p>
          The selected files do not match the identity saved with this project. Analysis has not run
          and the saved project is unchanged.
        </p>
        <div className="identity-warning">
          <strong>{identityMismatch.openedSource.source.name}</strong>
          <span>Use it only if this is an intentional source replacement.</span>
        </div>
        <div className="url-dialog__actions">
          <Button
            onClick={() => {
              setIdentityMismatch(undefined)
              beginRebind(identityMismatch.sourceId)
            }}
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
            variant="primary"
          >
            Use selected source
          </Button>
        </div>
      </section>
    </div>
  )
}
