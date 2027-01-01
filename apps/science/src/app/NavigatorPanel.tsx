import { Button, Icon, IconButton, Panel, TreeRow } from '@pji-workbench/ui'
import {
  selectWorkflowLayerMutation,
  selectWorkflowResultMutation,
} from '@pji-workbench/workbench-core'
import type { ComponentProps } from 'react'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import { datasetNavigatorDetail, sourceLocatorDetail } from '../features/source/source-model.js'
import { isCompanion } from '../features/source/spectrum.js'
import type { ProjectDialogState } from './ProjectDialog.js'
import { ReaderPicker } from './ReaderPicker.js'
import type { Commands } from './useCommands.js'
import type { Measurements } from './useMeasurements.js'
import type { Opening } from './useOpening.js'
import type { Panels } from './usePanels.js'
import type { Project } from './useProject.js'
import type { Rebind } from './useRebind.js'
import type { ViewChanges } from './useViewChanges.js'

/** The Files panel: the files of the project, their images, layers, regions and kept results. */
export function NavigatorPanel({
  commands,
  history,
  measurements,
  opening,
  panels,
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
  const { formatsOpen, setBottomTab, setFilesOpen, setFormatsOpen, setInspectorTab } = panels
  const { projectImportInput } = project
  const { projectDialogReturnFocus } = projectDialog
  const { beginRebind } = rebind
  const { selectDataset, spectrum } = viewChanges
  return (
    <Panel className="navigator-panel" label="Files">
      <div className="panel-heading">
        <h2>Files</h2>
        <IconButton label="Close files" onClick={() => setFilesOpen(false)}>
          <Icon name="close" size={16} />
        </IconButton>
      </div>
      <nav aria-label="Project contents" className="navigator-tree">
        {workspace.sources.length === 0 ? (
          <div className="project-start">
            <p className="tree-group">Quick access</p>
            <Button
              variant="ghost"
              onClick={(event) => {
                projectDialogReturnFocus.current = event.currentTarget
                executeCommand('workspace.openProject')
              }}
            >
              <Icon name="folder" size={16} /> Open saved project
            </Button>
            <Button variant="ghost" onClick={() => projectImportInput.current?.click()}>
              <Icon name="import" size={16} /> Import project file
            </Button>
            <Button variant="ghost" onClick={() => executeCommand('palette.open')}>
              <Icon name="command" size={16} /> Search commands
            </Button>
          </div>
        ) : (
          <>
            <p className="tree-group">Open files</p>
            {workspace.sources.map((reference) => (
              <TreeRow
                key={reference.id}
                label={reference.label}
                detail={
                  reference.bound ? sourceLocatorDetail(reference.locator.kind) : 'rebind required'
                }
                selected={workspace.active?.sourceId === reference.id}
                onSelect={() => {
                  if (!reference.bound) beginRebind(reference.id)
                  else setInspectorTab('info')
                }}
              />
            ))}
            <p className="tree-group">Images</p>
            {workspace.datasets.map((dataset) => (
              <TreeRow
                depth={1}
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
            <p className="tree-group">Layers</p>
            {workspace.layers.length === 0 ? (
              <TreeRow depth={1} label="No display layers" />
            ) : (
              workspace.layers.map((layer) => (
                <TreeRow
                  depth={1}
                  detail={layer.visible ? `${Math.round(layer.opacity * 100)}%` : 'hidden'}
                  key={layer.id}
                  label={layer.label}
                  selected={workspace.workflow.selectedLayerId === layer.id}
                  onSelect={() => {
                    setInspectorTab('display')
                    applyProjectMutation(selectWorkflowLayerMutation(workspace.workflow, layer.id))
                  }}
                />
              ))
            )}
            <p className="tree-group">Regions</p>
            {planeRois.length === 0 ? (
              <TreeRow depth={1} label="No regions yet" />
            ) : (
              planeRois.map((roi) => (
                <TreeRow
                  depth={1}
                  detail={roi.geometry.kind}
                  key={roi.id}
                  label={roi.name ?? 'Unnamed region'}
                  selected={workspace.workflow.selectedRoiId === roi.id}
                  onSelect={() => {
                    selectRoi(roi.id)
                    setInspectorTab('roi')
                  }}
                />
              ))
            )}
            <p className="tree-group">Kept results</p>
            {workspace.pinnedResults.length === 0 ? (
              <TreeRow depth={1} label="No pinned results" />
            ) : (
              workspace.pinnedResults.map((result) => (
                <TreeRow
                  depth={1}
                  detail={result.kind}
                  key={result.id}
                  label={result.label}
                  selected={workspace.workflow.selectedResultId === result.id}
                  onSelect={() => {
                    setBottomTab('results')
                    applyProjectMutation(
                      selectWorkflowResultMutation(workspace.workflow, result.id),
                    )
                  }}
                />
              ))
            )}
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
        {workspace.sources.length === 0 && recentSources.length > 0 ? (
          <p className="tree-group">Recent names</p>
        ) : null}
        {workspace.sources.length === 0
          ? recentSources.map((name) => (
              <TreeRow depth={1} detail="recent" key={name} label={name} />
            ))
          : null}
      </nav>
    </Panel>
  )
}
