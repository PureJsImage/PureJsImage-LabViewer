import { Button, Icon, IconButton, Panel, TreeRow } from '@pji-workbench/ui'
import { selectWorkflowLayerMutation } from '@pji-workbench/workbench-core'
import type { ComponentProps, ReactNode } from 'react'
import { dateAndTime } from '../features/project/date-and-time.js'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import { datasetNavigatorDetail, sourceLocatorDetail } from '../features/source/source-model.js'
import { isCompanion } from '../features/source/spectrum.js'
import type { PaperView } from './center-slots.js'
import type { ProjectDialogState } from './ProjectDialog.js'
import { ReaderPicker } from './ReaderPicker.js'
import type { Commands } from './useCommands.js'
import type { Measurements } from './useMeasurements.js'
import type { Opening } from './useOpening.js'
import type { Panels } from './usePanels.js'
import type { Project } from './useProject.js'
import type { Rebind } from './useRebind.js'
import type { ViewChanges } from './useViewChanges.js'

const SHAPES: Readonly<Record<string, string>> = {
  ellipse: 'Ellipse',
  'line-segment': 'Line',
  point: 'Point',
  polygon: 'Polygon',
  polyline: 'Polyline',
  rectangle: 'Rectangle',
}

/** The shape of a region, when its name does not say it. */
function shapeOf(kind: string, name: string | undefined): string | undefined {
  const shape = SHAPES[kind]
  return shape === undefined || name?.startsWith(shape) === true ? undefined : shape
}

/** One kind of thing in the project, or a sentence when there is none. */
function Group({
  children,
  empty,
  title,
}: {
  readonly children: readonly ReactNode[]
  readonly empty?: string
  readonly title: string
}) {
  return (
    <section>
      <h3 className="tree-group">{title}</h3>
      {children.length === 0 ? <p className="tree-note">{empty}</p> : children}
    </section>
  )
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

/** The Files panel: the files of the project, their images, layers, regions and kept results. */
export function NavigatorPanel({
  commands,
  history,
  measurements,
  opening,
  panels,
  paper,
  project,
  projectDialog,
  readers,
  rebind,
  viewChanges,
}: {
  readonly commands: Commands
  readonly history: WorkspaceHistoryControls
  readonly measurements: Measurements
  readonly opening: Opening
  readonly panels: Panels
  /** What lies over the image of the project. */
  readonly paper: PaperView | undefined
  readonly project: Project
  readonly projectDialog: ProjectDialogState
  readonly readers: ComponentProps<typeof ReaderPicker>['readers']
  readonly rebind: Rebind
  readonly viewChanges: ViewChanges
}) {
  const { executeCommand } = commands
  const { applyProjectMutation, historyState } = history
  const workspace = historyState.snapshot
  const { planeRois, selectRoi } = measurements
  const { openFiles, recentSources, requestOmeZarrDirectory, setInventoryFile } = opening
  const { formatsOpen, setFilesOpen, setFormatsOpen, setInspectorTab } = panels
  const { projectImportInput } = project
  const { projectDialogReturnFocus } = projectDialog
  const { beginRebind } = rebind
  const { selectDataset, spectrum } = viewChanges
  const over = paper?.kind === undefined ? 'paper' : 'spectrum'
  return (
    <Panel className="navigator-panel" label="Files">
      <div className="panel-heading">
        <h2>Files</h2>
        <IconButton label="Close files" onClick={() => setFilesOpen(false)}>
          <Icon name="close" size={16} />
        </IconButton>
      </div>
      <nav aria-label="Project contents" className="navigator-tree">
        {paper !== undefined ? (
          <>
            <Group title="Open files">
              {[
                <TreeRow
                  detail={paper.kind ?? 'Paper'}
                  key="paper"
                  label={paper.name}
                  onSelect={() => setInspectorTab('info')}
                  selected
                />,
              ]}
            </Group>
            {workspace.sources.length === 0 ? null : (
              <section>
                <h3 className="tree-group">Under the {over}</h3>
                <ul className="tree-names">
                  {workspace.sources.map(({ id, label }) => (
                    <li key={id}>{label}</li>
                  ))}
                </ul>
                <p className="tree-note">Close the {over} to go on there.</p>
              </section>
            )}
          </>
        ) : workspace.sources.length === 0 ? (
          <div className="project-start">
            <Button
              variant="ghost"
              onClick={(event) => {
                projectDialogReturnFocus.current = event.currentTarget
                executeCommand('workspace.openProject')
              }}
            >
              <Icon name="folder" size={16} /> Open a saved project
            </Button>
            <Button variant="ghost" onClick={() => projectImportInput.current?.click()}>
              <Icon name="import" size={16} /> Import a project file
            </Button>
            <Button variant="ghost" onClick={() => executeCommand('palette.open')}>
              <Icon name="command" size={16} /> Search commands
            </Button>
          </div>
        ) : (
          <>
            <Group title="Open files">
              {workspace.sources.map((reference) => (
                <TreeRow
                  key={reference.id}
                  label={reference.label}
                  detail={
                    reference.bound
                      ? sourceLocatorDetail(reference.locator.kind)
                      : 'choose it again'
                  }
                  selected={workspace.active?.sourceId === reference.id}
                  onSelect={() => {
                    if (!reference.bound) beginRebind(reference.id)
                    else setInspectorTab('info')
                  }}
                />
              ))}
            </Group>
            <Group title="Images">
              {workspace.datasets.map((dataset) => (
                <TreeRow
                  key={dataset.id}
                  label={dataset.descriptor.name ?? dataset.datasetId}
                  detail={
                    isCompanion(dataset.descriptor)
                      ? `Spectrum · ${dataset.descriptor.axes[0]?.length}`
                      : datasetNavigatorDetail(dataset)
                  }
                  selected={
                    workspace.active?.datasetReferenceId === dataset.id ||
                    (spectrum?.kind === 'series' && spectrum.datasetId === dataset.datasetId)
                  }
                  onSelect={() => void selectDataset(dataset.datasetId)}
                />
              ))}
            </Group>
            {/* One layer is the image itself. */}
            {workspace.layers.length < 2 ? null : (
              <Group title="Layers">
                {workspace.layers.map((layer) => (
                  <TreeRow
                    detail={layer.visible ? `${Math.round(layer.opacity * 100)} %` : 'hidden'}
                    key={layer.id}
                    label={layer.label}
                    selected={workspace.workflow.selectedLayerId === layer.id}
                    onSelect={() => {
                      setInspectorTab('display')
                      applyProjectMutation(
                        selectWorkflowLayerMutation(workspace.workflow, layer.id),
                      )
                    }}
                  />
                ))}
              </Group>
            )}
            <Group empty="No regions on this plane yet." title="Regions">
              {planeRois.map(({ geometry, id, name }) => {
                const shape = shapeOf(geometry.kind, name)
                return (
                  <TreeRow
                    key={id}
                    label={name ?? 'Unnamed region'}
                    {...(shape === undefined ? {} : { detail: shape })}
                    selected={workspace.workflow.selectedRoiId === id}
                    onSelect={() => {
                      selectRoi(id)
                      setInspectorTab('roi')
                    }}
                  />
                )
              })}
            </Group>
            <Group
              empty='Nothing kept yet. "Keep in project" is in the menu "More" of a result.'
              title="Kept results"
            >
              {workspace.pinnedResults.map(({ createdAt, id, label, summary }) => (
                <div className="kept-result" key={id}>
                  <strong>{label}</strong>
                  <span>
                    {[text(summary['region']), text(summary['settings']), dateAndTime(createdAt)]
                      .filter((part) => part !== undefined)
                      .join(' · ')}
                  </span>
                </div>
              ))}
            </Group>
          </>
        )}
        <ReaderPicker
          expanded={formatsOpen}
          onExpanded={setFormatsOpen}
          readers={readers}
          onOpen={openFiles}
          onInventory={setInventoryFile}
          onOmeZarr={requestOmeZarrDirectory}
        />
        {paper === undefined && workspace.sources.length === 0 && recentSources.length > 0 ? (
          <section>
            <h3 className="tree-group">Opened before</h3>
            <p className="tree-note">
              The Lab keeps the names only. Choose a file again to open it.
            </p>
            <ul className="tree-names">
              {recentSources.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </section>
        ) : null}
      </nav>
    </Panel>
  )
}
