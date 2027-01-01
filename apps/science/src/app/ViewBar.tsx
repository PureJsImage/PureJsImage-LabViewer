import type { RoiTool } from '@pji-workbench/domain-science'
import { Button, Icon, IconButton, type IconName, Menu, Toolbar } from '@pji-workbench/ui'
import { TOOL_KEYS } from './keys.js'
import type { Commands } from './useCommands.js'
import type { Measurements } from './useMeasurements.js'
import type { Panels } from './usePanels.js'
import type { View } from './useView.js'
import { FEW_TOOLS, useWindowWidth } from './window-width.js'

const TOOLS: readonly { id: keyof typeof TOOL_KEYS; label: string; icon: IconName }[] = [
  { id: 'select', label: 'Move', icon: 'pointer' },
  { id: 'point', label: 'Point', icon: 'point' },
  { id: 'line', label: 'Line', icon: 'line' },
  { id: 'rectangle', label: 'Rectangle', icon: 'rectangle' },
]
const MORE_TOOLS: readonly { id: RoiTool; label: string; icon: IconName }[] = [
  { id: 'ellipse', label: 'Ellipse', icon: 'ellipse' },
  { id: 'polygon', label: 'Polygon', icon: 'polygon' },
  { id: 'polyline', label: 'Polyline', icon: 'polyline' },
]

/** The line above the image: the tools at the left, and what belongs to the whole view. */
export function ViewBar({
  commands,
  measurements,
  panels,
  view,
}: {
  readonly commands: Commands
  readonly measurements: Measurements
  readonly panels: Panels
  readonly view: View
}) {
  const { executeCommand } = commands
  const { roiTool, setRoiTool } = measurements
  const { inspectorTab, openInspector, shownTab } = panels
  const { exportViewportPng, zoomReadout } = view
  const fewTools = useWindowWidth(FEW_TOOLS)
  const tools = fewTools ? TOOLS.filter(({ id }) => id !== 'line') : TOOLS
  const moreTools = fewTools
    ? [...TOOLS.filter(({ id }) => id === 'line'), ...MORE_TOOLS]
    : MORE_TOOLS
  const further = moreTools.find(({ id }) => id === roiTool)
  return (
    <div className="viewport-toolbar">
      <Toolbar label="Image tools">
        {tools.map(({ id, label, icon }) => (
          <Button
            aria-keyshortcuts={TOOL_KEYS[id]}
            aria-pressed={roiTool === id}
            key={id}
            onClick={() => setRoiTool(id)}
            title={`${label}, ${TOOL_KEYS[id]}`}
            variant="ghost"
          >
            <Icon name={icon} size={16} /> <span>{label}</span>
          </Button>
        ))}
        <Menu
          icon={further?.icon ?? 'shapes'}
          items={moreTools.map(({ id, label, icon }) => ({
            id,
            label,
            icon,
            checked: roiTool === id,
            onSelect: () => setRoiTool(id),
          }))}
          label={further?.label ?? 'More'}
          pressed={further !== undefined}
        />
      </Toolbar>
      <span className="bar-space" />
      <Toolbar label="View">
        <Button
          aria-pressed={shownTab === 'display'}
          className="viewport-toolbar__contrast"
          onClick={() => openInspector('display')}
          variant="ghost"
        >
          <Icon name="contrast" size={16} /> <span>Contrast</span>
        </Button>
        <span aria-hidden="true" className="toolbar-divider" />
        <span className="zoom-readout" data-testid="zoom" ref={zoomReadout} />
        <IconButton label="Fit" onClick={() => executeCommand('viewport.fit')} tooltip="Fit, F">
          <Icon name="fit" size={16} />
        </IconButton>
        <IconButton
          label="Actual pixels"
          onClick={() => executeCommand('viewport.oneToOne')}
          tooltip="One image pixel on one screen pixel, 1"
        >
          <span className="one-to-one">1:1</span>
        </IconButton>
        <IconButton label="Save this view as PNG" onClick={() => void exportViewportPng()}>
          <Icon name="download" size={16} />
        </IconButton>
        <span className="viewport-toolbar__panel">
          <IconButton
            label="Open the panel"
            onClick={() => openInspector(inspectorTab === 'agent' ? 'info' : inspectorTab)}
          >
            <Icon name="panel" size={16} />
          </IconButton>
        </span>
      </Toolbar>
    </div>
  )
}
