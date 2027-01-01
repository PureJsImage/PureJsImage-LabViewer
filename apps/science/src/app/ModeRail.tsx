import { Icon, IconButton, Toolbar } from '@pji-workbench/ui'
import type { ScriptStudioState } from '../features/scripts/useScriptStudio.js'
import type { Panels } from './usePanels.js'

/** The narrow strip at the left edge. Each button opens or closes one panel. */
export function ModeRail({
  hasProject,
  panels,
  scripts,
}: {
  /** False before the first file. Then there is no result to show. */
  readonly hasProject: boolean
  readonly panels: Panels
  readonly scripts: ScriptStudioState
}) {
  const {
    bottomOpen,
    closeAgent,
    filesOpen,
    galleryQuery,
    inspectorTab,
    openGallery,
    openInspector,
    setBottomOpen,
    setFilesOpen,
    showInspector,
  } = panels
  const { scriptStudioOpen, setScriptArtifactId, setScriptRecipe, setScriptStudioOpen } = scripts
  const agentOpen = inspectorTab === 'agent'
  return (
    <nav aria-label="Panels" className="mode-rail">
      <Toolbar label="Panels" orientation="vertical">
        <IconButton
          aria-pressed={filesOpen}
          className="mode-rail__button"
          label="Files"
          onClick={() => setFilesOpen(!filesOpen)}
        >
          <Icon name="files" />
        </IconButton>
        <IconButton
          aria-pressed={hasProject && bottomOpen}
          className="mode-rail__button"
          disabled={!hasProject}
          label="Results"
          onClick={() => setBottomOpen(!bottomOpen)}
        >
          <Icon name="results" />
        </IconButton>
        <IconButton
          aria-pressed={galleryQuery !== undefined}
          className="mode-rail__button"
          label="Examples"
          onClick={(event) => openGallery('', event.currentTarget)}
        >
          <Icon name="examples" />
        </IconButton>
        <IconButton
          aria-pressed={scriptStudioOpen}
          className="mode-rail__button"
          label="Scripts"
          onClick={() => {
            setScriptArtifactId(undefined)
            setScriptRecipe(undefined)
            setScriptStudioOpen(true)
          }}
        >
          <Icon name="code" />
        </IconButton>
        <IconButton
          aria-pressed={agentOpen}
          className="mode-rail__button"
          label="Agent"
          onClick={() => {
            if (agentOpen && !showInspector) closeAgent()
            else openInspector('agent')
          }}
        >
          <Icon name="agent" />
        </IconButton>
      </Toolbar>
    </nav>
  )
}
