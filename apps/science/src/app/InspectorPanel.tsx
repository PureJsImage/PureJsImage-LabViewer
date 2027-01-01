import { Icon, IconButton, Panel, Tabs } from '@pji-workbench/ui'
import type { ComponentProps } from 'react'
import { InspectorContent } from '../features/inspector/InspectorContent.js'
import { inspectorTabs } from '../features/inspector/inspector-tabs.js'
import { measureUxNextPaint } from '../ux-instrumentation.js'

/** The frame at the right: its heading, its tabs, and the open tab. */
export function InspectorPanel({
  panels,
  ...content
}: Omit<ComponentProps<typeof InspectorContent>, 'tab'>) {
  const { closeInspector, inspectorTab, setInspectorTab, showInspector } = panels
  const { datasetName } = content.view
  return (
    <Panel
      className={`inspector-panel${showInspector ? ' inspector-panel--open' : ''}`}
      label="Inspector"
    >
      <div className="panel-heading">
        <div>
          <p>Inspector</p>
          <h2>{datasetName ?? 'Dataset details'}</h2>
        </div>
        {showInspector ? (
          <IconButton label="Close inspector" onClick={closeInspector}>
            <Icon name="close" />
          </IconButton>
        ) : null}
      </div>
      <Tabs
        compact
        items={inspectorTabs}
        label="Inspector sections"
        onSelect={(tab) => {
          measureUxNextPaint('inspector.tab')
          setInspectorTab(tab)
        }}
        selectedId={inspectorTab === 'history' ? 'info' : inspectorTab}
      />
      <div className="inspector-scroll">
        <InspectorContent
          {...content}
          panels={panels}
          tab={inspectorTab === 'history' ? 'info' : inspectorTab}
        />
      </div>
    </Panel>
  )
}
