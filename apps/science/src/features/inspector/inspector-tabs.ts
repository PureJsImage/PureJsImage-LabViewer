import type { TabItem } from '@pji-workbench/ui'

export type InspectorTab = 'info' | 'display' | 'roi' | 'analysis' | 'history' | 'agent'

/** The agent has no tab. The button at the left edge opens it in the same place. */
export const inspectorTabs: readonly TabItem<InspectorTab>[] = [
  { id: 'info', label: 'Info' },
  { id: 'display', label: 'Display' },
  { id: 'roi', label: 'Measure' },
  { id: 'analysis', label: 'Analysis' },
]
