import { Icon, IconButton, Panel, Tabs } from '@pji-workbench/ui'
import type { ComponentProps } from 'react'
import { InspectorContent } from '../features/inspector/InspectorContent.js'
import { inspectorTabs } from '../features/inspector/inspector-tabs.js'
import { measureUxNextPaint } from '../ux-instrumentation.js'
import type { PaperView } from './center-slots.js'

/** The frame at the right: its tabs and the open tab, or the agent. */
export function InspectorPanel({
  panels,
  paper,
  ...content
}: Omit<ComponentProps<typeof InspectorContent>, 'tab'> & {
  readonly paper: PaperView | undefined
}) {
  const { closeAgent, closeInspector, inspectorTab, setInspectorTab, showInspector } = panels
  const tab = inspectorTab === 'history' ? 'info' : inspectorTab
  const open = showInspector ? ' inspector-panel--open' : ''
  const closeButton = showInspector ? (
    <IconButton label="Close panel" onClick={closeInspector}>
      <Icon name="close" size={16} />
    </IconButton>
  ) : null
  if (paper !== undefined && tab !== 'agent')
    return (
      <Panel className={`inspector-panel${open}`} label="Inspector">
        {paper.panel}
        {closeButton ? <span className="paper-panel-close">{closeButton}</span> : null}
      </Panel>
    )
  return (
    <Panel className={`inspector-panel${open}`} label="Inspector">
      {tab === 'agent' ? (
        <div className="panel-heading">
          <h2>Agent</h2>
          {closeButton ?? (
            <IconButton label="Close agent" onClick={closeAgent}>
              <Icon name="close" size={16} />
            </IconButton>
          )}
        </div>
      ) : (
        <div className="inspector-panel__tabs">
          <Tabs
            compact
            items={inspectorTabs}
            label="Inspector sections"
            onSelect={(next) => {
              measureUxNextPaint('inspector.tab')
              setInspectorTab(next)
            }}
            selectedId={tab}
          />
          {closeButton}
        </div>
      )}
      <div className="inspector-scroll">
        {/* The other tabs begin with a title of their own. */}
        {tab === 'info' || tab === 'agent' ? null : (
          <h2 className="visually-hidden">{inspectorTabs.find(({ id }) => id === tab)?.label}</h2>
        )}
        <InspectorContent {...content} panels={panels} tab={tab} />
      </div>
    </Panel>
  )
}
