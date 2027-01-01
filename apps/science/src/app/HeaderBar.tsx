import { OME_ZARR_ZIP_FILE_ACCEPT } from '@pji-workbench/imaging'
import { Button, Icon, IconButton, type ThemeName, Toolbar } from '@pji-workbench/ui'
import { setProjectTitleMutation } from '@pji-workbench/workbench-core'
import { useRef } from 'react'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import type { ProjectDialogState } from './ProjectDialog.js'
import type { UrlDialogState } from './UrlDialog.js'
import type { Commands } from './useCommands.js'
import type { Opening } from './useOpening.js'
import type { Project } from './useProject.js'
import type { Rebind } from './useRebind.js'

/** The bar at the top: the project, opening sources, and the application itself. */
export function HeaderBar({
  commands,
  fileAccept,
  heading,
  history,
  opening,
  project,
  projectDialog,
  rebind,
  theme,
  urlDialog,
}: {
  readonly commands: Commands
  readonly fileAccept: string
  readonly heading: string
  readonly history: WorkspaceHistoryControls
  readonly opening: Opening
  readonly project: Project
  readonly projectDialog: ProjectDialogState
  readonly rebind: Rebind
  readonly theme: ThemeName
  readonly urlDialog: UrlDialogState
}) {
  const { executeAction, executeCommand, openLocalOmeZarr } = commands
  const { applyProjectMutation, historyState } = history
  const workspace = historyState.snapshot
  const {
    fileInput,
    omeZarrDirectoryInput,
    omeZarrZipInput,
    openFiles,
    openOmeZarrDirectoryFiles,
    openOmeZarrZipFile,
  } = opening
  const {
    importProjectFile,
    projectImportInput,
    projectJson,
    rebindSourceId,
    savedProjectJson,
    saveProjectAs,
  } = project
  const { projectDialogReturnFocus } = projectDialog
  const { rebindFiles } = rebind
  const { urlDialogReturnFocus } = urlDialog
  const zarrTrigger = useRef<HTMLButtonElement>(null)
  const themeIcon = theme === 'dark' ? 'sun' : 'moon'
  const oppositeTheme: ThemeName = theme === 'dark' ? 'light' : 'dark'
  return (
    <header className="app-bar">
      <div className="app-identity">
        <img className="app-mark" src="/purejsimage.png" width="36" height="36" alt="" />
        <div>
          <h1>{heading}</h1>
          <div className="project-summary">
            <input
              aria-label="Project title"
              className="project-title"
              defaultValue={workspace.project.title}
              key={`${workspace.project.id}:${workspace.project.title}`}
              maxLength={4_096}
              onBlur={(event) => {
                const title = event.target.value.trim()
                if (title !== '' && title !== workspace.project.title) {
                  applyProjectMutation(setProjectTitleMutation(title))
                }
              }}
            />
            <span>{savedProjectJson === projectJson ? 'Saved locally' : 'Unsaved changes'}</span>
          </div>
        </div>
      </div>
      <Toolbar label="Workspace actions">
        <IconButton
          className="app-bar__project-action"
          label="New"
          onClick={() => executeCommand('workspace.new')}
        >
          <Icon name="file-new" />
        </IconButton>
        <Button
          className="app-bar__projects"
          onClick={(event) => {
            projectDialogReturnFocus.current = event.currentTarget
            executeCommand('workspace.openProject')
          }}
        >
          Projects
        </Button>
        <IconButton
          className="app-bar__project-action"
          label="Save"
          onClick={() => executeCommand('workspace.save')}
        >
          <Icon name="save" />
        </IconButton>
        <IconButton
          className="app-bar__project-action"
          label="Save as"
          onClick={() => void saveProjectAs()}
        >
          <Icon name="save-as" />
        </IconButton>
        <IconButton
          className="app-bar__project-action"
          label="Export"
          onClick={() => executeCommand('workspace.export')}
        >
          <Icon name="export" />
        </IconButton>
        <IconButton
          className="app-bar__project-action"
          label="Import"
          onClick={() => projectImportInput.current?.click()}
        >
          <Icon name="import" />
        </IconButton>
        <input
          accept=".json,.pji-lab.json"
          aria-label="Import PureJsImage Lab project"
          className="visually-hidden"
          onChange={(event) => void importProjectFile(event.target.files?.[0])}
          ref={projectImportInput}
          type="file"
        />
        <IconButton
          className="app-bar__project-action"
          disabled={historyState.undo.length === 0}
          label="Undo project change"
          onClick={() => executeCommand('workspace.undo')}
        >
          <Icon name="undo" />
        </IconButton>
        <IconButton
          className="app-bar__project-action"
          disabled={historyState.redo.length === 0}
          label="Redo project change"
          onClick={() => executeCommand('workspace.redo')}
        >
          <Icon name="redo" />
        </IconButton>
        <span aria-hidden="true" className="toolbar-divider" />
        <Button onClick={() => executeAction('source.open-local')} variant="primary">
          <Icon name="open" size={15} /> Open files
        </Button>
        <Button
          onClick={(event) => {
            urlDialogReturnFocus.current = event.currentTarget
            executeAction('source.open-remote')
          }}
        >
          <Icon name="link" size={15} /> Open URL
        </Button>
        <Button className="zarr-trigger" ref={zarrTrigger} popoverTarget="zarr-options">
          <Icon name="layers" size={15} /> OME-Zarr <Icon name="down" size={14} />
        </Button>
        <div id="zarr-options" className="zarr-options" popover="auto">
          <Button
            popoverTarget="zarr-options"
            popoverTargetAction="hide"
            onClick={() => {
              urlDialogReturnFocus.current = zarrTrigger.current
              executeAction('source.open-ome-zarr-remote')
            }}
          >
            Open OME-Zarr URL
          </Button>
          <Button
            popoverTarget="zarr-options"
            popoverTargetAction="hide"
            onClick={() => openLocalOmeZarr('directory')}
          >
            Open OME-Zarr directory
          </Button>
          <Button
            popoverTarget="zarr-options"
            popoverTargetAction="hide"
            onClick={() => openLocalOmeZarr('zip')}
          >
            Open OME-Zarr ZIP
          </Button>
        </div>
        <input
          accept={`${fileAccept},.json`}
          aria-label="Choose local scientific files"
          className="visually-hidden"
          multiple
          onChange={(event) => {
            openFiles([...(event.target.files ?? [])])
            event.target.value = ''
          }}
          ref={fileInput}
          type="file"
        />
        <input
          accept={OME_ZARR_ZIP_FILE_ACCEPT}
          aria-label="Choose OME-Zarr ZIP archive"
          className="visually-hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (rebindSourceId !== undefined) void rebindFiles(file === undefined ? [] : [file])
            else openOmeZarrZipFile(file)
          }}
          ref={omeZarrZipInput}
          type="file"
        />
        <input
          aria-label="Choose OME-Zarr directory"
          className="visually-hidden"
          multiple
          onChange={(event) => {
            const files = [...(event.target.files ?? [])]
            event.target.value = ''
            if (rebindSourceId !== undefined) void rebindFiles(files)
            else openOmeZarrDirectoryFiles(files)
          }}
          ref={omeZarrDirectoryInput}
          type="file"
          {...{ webkitdirectory: '', directory: '' }}
        />
      </Toolbar>
      <Toolbar label="Application actions">
        <IconButton label="Open command palette" onClick={() => executeCommand('palette.open')}>
          <Icon name="command" />
        </IconButton>
        <IconButton
          label={`Use ${oppositeTheme} theme`}
          onClick={() => executeCommand('theme.toggle')}
        >
          <Icon name={themeIcon} />
        </IconButton>
        <IconButton label="Show agent readiness" onClick={() => executeCommand('panel.agent')}>
          <Icon name="agent" />
        </IconButton>
      </Toolbar>
    </header>
  )
}
