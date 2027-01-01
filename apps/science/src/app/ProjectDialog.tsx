import { Button } from '@pji-workbench/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import { fileSize } from '../features/source/source-model.js'
import { handleDialogKeyDown } from './dialog-keyboard.js'
import type { Project } from './useProject.js'
import type { WorkbenchServices } from './WorkbenchProviders.js'

/** The list of saved projects, and where the focus goes when it closes. */
export function useProjectDialog() {
  const [projectDialog, setProjectDialog] = useState(false)
  const projectDialogRoot = useRef<HTMLElement>(null)
  const projectDialogReturnFocus = useRef<HTMLElement>(null)
  const openProjectDialog = useCallback((): void => {
    if (!projectDialogReturnFocus.current?.isConnected)
      projectDialogReturnFocus.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null
    setProjectDialog(true)
  }, [])
  const closeProjectDialog = useCallback((): void => {
    const target = projectDialogReturnFocus.current
    setProjectDialog(false)
    requestAnimationFrame(() => {
      if (target?.isConnected) target.focus()
      projectDialogReturnFocus.current = null
    })
  }, [])
  useEffect(() => {
    if (!projectDialog) {
      projectDialogReturnFocus.current = null
      return
    }
    projectDialogRoot.current
      ?.querySelector<HTMLElement>('[data-dialog-initial-focus="true"]')
      ?.focus()
  }, [projectDialog])

  return {
    closeProjectDialog,
    openProjectDialog,
    projectDialog,
    projectDialogReturnFocus,
    projectDialogRoot,
    setProjectDialog,
  } as const
}

export type ProjectDialogState = ReturnType<typeof useProjectDialog>

export function ProjectDialog({
  dialog,
  onError: setError,
  project,
  projectStore,
}: {
  readonly dialog: ProjectDialogState
  readonly onError: (message: string) => void
  readonly project: Project
  readonly projectStore: WorkbenchServices['projectStore']
}) {
  const { closeProjectDialog, projectDialogRoot } = dialog
  const { loadProject, projectImportInput, recentProjects } = project
  return (
    <div className="url-dialog-backdrop">
      <section
        aria-label="Recent projects"
        aria-modal="true"
        className="url-dialog"
        onKeyDown={(event) => handleDialogKeyDown(event, closeProjectDialog)}
        ref={projectDialogRoot}
        role="dialog"
      >
        <h2>Recent projects</h2>
        <p>Projects and bounded result artifacts are stored only in this browser profile.</p>
        <div className="recent-projects">
          {recentProjects.length === 0 ? <p>No saved projects yet.</p> : null}
          {recentProjects.map((summary) => (
            <button
              className="recent-project"
              data-dialog-initial-focus={summary === recentProjects[0]}
              key={summary.id}
              onClick={() => {
                void projectStore
                  .load(summary.id)
                  .then((snapshot) => {
                    if (snapshot !== undefined) return loadProject(snapshot)
                    throw new Error('The selected project no longer exists.')
                  })
                  .catch((openError: unknown) => {
                    closeProjectDialog()
                    setError(
                      openError instanceof Error
                        ? openError.message
                        : 'Unable to open the selected project.',
                    )
                  })
              }}
              type="button"
            >
              <strong>{summary.title}</strong>
              <span>
                {new Date(summary.updatedAt).toLocaleString()} · {fileSize(summary.bytes)}
              </span>
            </button>
          ))}
        </div>
        <div className="url-dialog__actions">
          <Button onClick={closeProjectDialog}>Close</Button>
          <Button
            data-dialog-initial-focus={recentProjects.length === 0}
            onClick={() => projectImportInput.current?.click()}
            variant="primary"
          >
            Import project
          </Button>
        </div>
      </section>
    </div>
  )
}
