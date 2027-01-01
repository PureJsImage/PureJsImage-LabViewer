import type { TabItem } from '@pji-workbench/ui'

export type InspectorTab = 'info' | 'display' | 'roi' | 'analysis' | 'history' | 'agent'

export const inspectorTabs: readonly TabItem<InspectorTab>[] = [
  { id: 'info', label: 'Info' },
  { id: 'display', label: 'Display' },
  { id: 'roi', label: 'ROI' },
  { id: 'analysis', label: 'Analysis' },
  { id: 'agent', label: 'Agent' },
]
