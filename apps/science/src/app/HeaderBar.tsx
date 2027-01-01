import { OME_ZARR_ZIP_FILE_ACCEPT } from '@pji-workbench/imaging'
import { Button, Icon, IconButton, Menu, type ThemeName, Toolbar } from '@pji-workbench/ui'
import { setProjectTitleMutation } from '@pji-workbench/workbench-core'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import { isCompanion } from '../features/source/spectrum.js'
import type { PaperView } from './center-slots.js'
import { fileKind } from './open-file.js'
import type { ProjectDialogState } from './ProjectDialog.js'
import type { UrlDialogState } from './UrlDialog.js'
import type { Commands } from './useCommands.js'
import type { Opening } from './useOpening.js'
import type { Panels } from './usePanels.js'
import type { Project } from './useProject.js'
import type { Rebind } from './useRebind.js'
import type { View } from './useView.js'

/** The bar at the top: the open file, opening another one, and the project. */
export function HeaderBar({
  commands,
  fileAccept,
  heading,
  history,
  opening,
  panels,
  paper,
  project,
  projectDialog,
  rebind,
  theme,
  urlDialog,
  view,
}: {
  readonly commands: Commands
  readonly fileAccept: string
  readonly heading: string
  readonly history: WorkspaceHistoryControls
  readonly opening: Opening
  readonly panels: Panels
  readonly paper: PaperView | undefined
  readonly project: Project
  readonly projectDialog: ProjectDialogState
  readonly rebind: Rebind
  readonly theme: ThemeName
  readonly urlDialog: UrlDialogState
  readonly view: View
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
  const { analysisDataset, datasetName, source } = view
  // Undo would change the image that nobody sees.
  const closeFirst = paper && (paper.kind === undefined ? 'Close the paper' : 'Close the spectrum')
  const saved = savedProjectJson === projectJson
  // A new project without a change has nothing to save.
  const projectState = saved
    ? 'Saved on this device'
    : workspace.revision === 0
      ? undefined
      : 'Unsaved changes'
  const file =
    paper !== undefined
      ? { name: paper.name, kind: paper.kind ?? 'Paper' }
      : source === undefined
        ? undefined
        : { name: source.source.name, kind: fileKind(source) }
  const images = source?.datasets.filter((dataset) => !isCompanion(dataset)).length ?? 0
  return (
    <header className="app-bar">
      <img className="app-mark" src="/purejsimage.png" width="24" height="24" alt="" />
      <h1>{heading}</h1>
      {file === undefined ? null : (
        <div className="open-file">
          <span aria-hidden="true" className="toolbar-divider" />
          <p className="dataset-breadcrumb">
            <strong>{file.name}</strong>
            {paper === undefined && images > 1 && datasetName !== undefined ? (
              <>
                <span aria-hidden="true">/</span>
                <span>{datasetName}</span>
              </>
            ) : null}
            {paper !== undefined || analysisDataset === undefined ? null : (
              <>
                <span aria-hidden="true">/</span>
                <span>{analysisDataset.label}</span>
              </>
            )}
          </p>
          <span className="context-chip">{file.kind}</span>
        </div>
      )}
      <span className="bar-space" />
      <Toolbar label="Workspace actions">
        <Menu
          className="app-bar__open"
          icon="open"
          items={[
            {
              id: 'files',
              label: 'Files',
              icon: 'files',
              onSelect: () => executeAction('source.open-local'),
            },
            {
              id: 'url',
              label: 'Web address',
              icon: 'link',
              onSelect: (trigger) => {
                urlDialogReturnFocus.current = trigger
                executeAction('source.open-remote')
              },
            },
            {
              id: 'zarr-directory',
              label: 'OME-Zarr folder',
              icon: 'layers',
              separated: true,
              onSelect: () => openLocalOmeZarr('directory'),
            },
            {
              id: 'zarr-zip',
              label: 'OME-Zarr ZIP',
              icon: 'layers',
              onSelect: () => openLocalOmeZarr('zip'),
            },
            {
              id: 'zarr-url',
              label: 'OME-Zarr web address',
              icon: 'layers',
              onSelect: (trigger) => {
                urlDialogReturnFocus.current = trigger
                executeAction('source.open-ome-zarr-remote')
              },
            },
          ]}
          label="Open"
        />
        {file === undefined ? null : (
          <>
            <Button
              className="app-bar__wide"
              onClick={(event) => panels.openGallery('', event.currentTarget)}
              variant="ghost"
            >
              <Icon name="examples" size={16} /> Examples
            </Button>
            <span aria-hidden="true" className="toolbar-divider app-bar__wide" />
          </>
        )}
        {workspace.revision === 0 && historyState.redo.length === 0 ? null : (
          <span className="app-bar__history app-bar__wide">
            <IconButton
              disabled={closeFirst !== undefined || historyState.undo.length === 0}
              label="Undo"
              tooltip={closeFirst === undefined ? 'Undo' : `${closeFirst} to undo`}
              onClick={() => executeCommand('workspace.undo')}
            >
              <Icon name="undo" size={16} />
            </IconButton>
            <IconButton
              disabled={closeFirst !== undefined || historyState.redo.length === 0}
              label="Redo"
              tooltip={closeFirst === undefined ? 'Redo' : `${closeFirst} to redo`}
              onClick={() => executeCommand('workspace.redo')}
            >
              <Icon name="redo" size={16} />
            </IconButton>
            <span aria-hidden="true" className="toolbar-divider" />
          </span>
        )}
        {projectState === undefined ? null : (
          <span className="project-state app-bar__wide">{projectState}</span>
        )}
        <Menu
          header={
            <label className="project-name">
              <span>
                Project name <small>Revision {workspace.revision}</small>
              </span>
              <input
                defaultValue={workspace.project.title}
                key={`${workspace.project.id}:${workspace.project.title}`}
                aria-label="Project name"
                maxLength={4_096}
                onBlur={(event) => {
                  const title = event.target.value.trim()
                  if (title !== '' && title !== workspace.project.title) {
                    applyProjectMutation(setProjectTitleMutation(title))
                  }
                }}
              />
            </label>
          }
          items={[
            {
              id: 'new',
              label: 'New',
              icon: 'file-new',
              onSelect: () => executeCommand('workspace.new'),
            },
            {
              id: 'open',
              label: 'Open project',
              icon: 'folder',
              onSelect: (trigger) => {
                projectDialogReturnFocus.current = trigger
                executeCommand('workspace.openProject')
              },
            },
            {
              id: 'save',
              label: 'Save',
              icon: 'save',
              separated: true,
              onSelect: () => executeCommand('workspace.save'),
            },
            {
              id: 'save-as',
              label: 'Save as',
              icon: 'save-as',
              onSelect: () => void saveProjectAs(),
            },
            {
              id: 'import',
              label: 'Import',
              icon: 'import',
              separated: true,
              onSelect: () => projectImportInput.current?.click(),
            },
            {
              id: 'export',
              label: 'Export',
              icon: 'export',
              onSelect: () => executeCommand('workspace.export'),
            },
          ]}
          label="Project"
        />
        <input
          accept=".json,.pji-lab.json"
          aria-label="Import PureJsImage Lab project"
          className="visually-hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            // Without this the browser tells nothing when the same file is chosen again.
            event.target.value = ''
            void importProjectFile(file)
          }}
          ref={projectImportInput}
          tabIndex={-1}
          type="file"
        />
        <input
          accept={`${fileAccept},.json,.pdf`}
          aria-label="Choose local scientific files"
          className="visually-hidden"
          multiple
          onChange={(event) => {
            openFiles([...(event.target.files ?? [])])
            event.target.value = ''
          }}
          ref={fileInput}
          tabIndex={-1}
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
          tabIndex={-1}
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
          tabIndex={-1}
          type="file"
          {...{ webkitdirectory: '', directory: '' }}
        />
      </Toolbar>
      <Toolbar label="Application actions">
        <span className="app-bar__wide">
          <IconButton label="Keys" onClick={() => panels.setKeysOpen(true)} tooltip="All keys, ?">
            <Icon name="help" size={16} />
          </IconButton>
        </span>
        <IconButton
          label="Search commands"
          onClick={() => executeCommand('palette.open')}
          tooltip="Search commands, Ctrl K"
        >
          <Icon name="command" size={16} />
        </IconButton>
        <IconButton
          label={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          onClick={() => executeCommand('theme.toggle')}
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
        </IconButton>
      </Toolbar>
    </header>
  )
}
