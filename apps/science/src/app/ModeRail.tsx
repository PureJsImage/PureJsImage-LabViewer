import { Icon, IconButton } from '@pji-workbench/ui'
import type { ScriptStudioState } from '../features/scripts/useScriptStudio.js'
import type { Panels } from './usePanels.js'

/** The narrow strip at the left edge. */
export function ModeRail({
  hasDataset,
  panels,
  scripts,
}: {
  readonly hasDataset: boolean
  readonly panels: Panels
  readonly scripts: ScriptStudioState
}) {
  const { bottomTab, galleryQuery, inspectorTab, openGallery, openInspector, setBottomTab } = panels
  const { scriptStudioOpen, setScriptArtifactId, setScriptRecipe, setScriptStudioOpen } = scripts
  return (
    <nav aria-label="Workbench modes" className="mode-rail">
      <IconButton
        aria-pressed={
          inspectorTab === 'info' || inspectorTab === 'display' || inspectorTab === 'history'
        }
        className="mode-rail__button"
        label="Browse mode"
        onClick={() => openInspector('info')}
      >
        <Icon name="browse" />
      </IconButton>
      <IconButton
        aria-pressed={inspectorTab === 'roi'}
        className="mode-rail__button"
        disabled={!hasDataset}
        label="ROI mode"
        onClick={() => openInspector('roi')}
      >
        <Icon name="roi" />
      </IconButton>
      <IconButton
        aria-pressed={inspectorTab === 'analysis'}
        className="mode-rail__button"
        disabled={!hasDataset}
        label="Analyze mode"
        onClick={() => openInspector('analysis')}
      >
        <Icon name="analyze" />
      </IconButton>
      <IconButton
        aria-pressed={bottomTab === 'results'}
        className="mode-rail__button"
        disabled={!hasDataset}
        label="Results mode"
        onClick={() => setBottomTab('results')}
      >
        <Icon name="results" />
      </IconButton>
      <IconButton
        aria-pressed={scriptStudioOpen}
        className="mode-rail__button"
        label="Script Studio"
        onClick={() => {
          setScriptArtifactId(undefined)
          setScriptRecipe(undefined)
          setScriptStudioOpen(true)
        }}
      >
        <Icon name="code" />
      </IconButton>
      <IconButton
        aria-pressed={galleryQuery !== undefined}
        className="mode-rail__button"
        label="Examples mode"
        onClick={(event) => openGallery('', event.currentTarget)}
      >
        <Icon name="examples" />
      </IconButton>
      <IconButton
        aria-pressed={inspectorTab === 'agent'}
        className="mode-rail__button"
        label="Agent mode"
        onClick={() => openInspector('agent')}
      >
        <Icon name="agent" />
      </IconButton>
    </nav>
  )
}
