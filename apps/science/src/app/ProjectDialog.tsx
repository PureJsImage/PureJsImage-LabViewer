import { formatBytes } from '@pji-workbench/contracts'
import { Button } from '@pji-workbench/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import { dateAndTime } from '../features/project/date-and-time.js'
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
        aria-label="Saved projects"
        aria-modal="true"
        className="url-dialog"
        onKeyDown={(event) => handleDialogKeyDown(event, closeProjectDialog)}
        ref={projectDialogRoot}
        role="dialog"
      >
        <h2>Saved projects</h2>
        <p>
          {recentProjects.length === 0
            ? 'Nothing is saved yet. "Save" in the menu "Project" keeps a project in this browser.'
            : 'They are in this browser, on this device only.'}
        </p>
        <div className="recent-projects">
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
                    throw new Error('This project is no longer in this browser.')
                  })
                  .catch((openError: unknown) => {
                    closeProjectDialog()
                    setError(
                      openError instanceof Error
                        ? openError.message
                        : 'This project could not be opened.',
                    )
                  })
              }}
              type="button"
            >
              <strong>{summary.title}</strong>
              <span>
                {dateAndTime(summary.updatedAt)} · {formatBytes(summary.bytes)}
              </span>
            </button>
          ))}
        </div>
        <div className="url-dialog__actions">
          <Button onClick={closeProjectDialog}>Close</Button>
          <Button
            data-dialog-initial-focus={recentProjects.length === 0}
            onClick={() => projectImportInput.current?.click()}
            variant={recentProjects.length === 0 ? 'primary' : 'secondary'}
          >
            Import a project file
          </Button>
        </div>
      </section>
    </div>
  )
}
