import type { DomainUiContributions } from '@pji-workbench/workbench-core'

export const scienceFeaturedExamples = Object.freeze([
  {
    id: 'nih.hela-cells-3709-jpeg',
    name: 'Dividing HeLa cells',
    credit: 'NIH · Electron microscopy',
    query: 'HeLa',
  },
  {
    id: 'cdc.ecoli-sem-jpeg',
    name: 'E. coli colony',
    credit: 'CDC · Scanning electron microscopy',
    query: 'E. coli',
  },
])

export const scienceUiContributions: DomainUiContributions = Object.freeze({
  applicationTitle: 'PureJsImage Lab · Scientific image analysis',
  shellHeading: 'PureJsImage Lab',
  emptyState: Object.freeze({
    kicker: 'PureJsImage Lab',
    heading: 'Open a scientific image',
    body: 'Drop files here to inspect pixels, check calibration and measure regions.',
    primaryActionId: 'source.open-local',
    secondaryAction: 'browse-examples',
  }),
  defaultLayout: Object.freeze({
    inspectorTab: 'info',
    bottomTab: 'histogram',
  }),
  panels: Object.freeze([
    Object.freeze({ id: 'navigator', title: 'Navigator', surface: 'navigator' }),
    Object.freeze({ id: 'info', title: 'Info', surface: 'inspector' }),
    Object.freeze({ id: 'display', title: 'Display', surface: 'inspector' }),
    Object.freeze({ id: 'roi', title: 'ROI', surface: 'inspector' }),
    Object.freeze({ id: 'analysis', title: 'Analysis', surface: 'inspector' }),
    Object.freeze({ id: 'agent', title: 'Agent', surface: 'inspector' }),
    Object.freeze({ id: 'pipeline', title: 'Pipeline', surface: 'bottom' }),
    Object.freeze({ id: 'history', title: 'History', surface: 'bottom' }),
    Object.freeze({ id: 'histogram', title: 'Histogram', surface: 'bottom' }),
    Object.freeze({ id: 'profile', title: 'Line Profile', surface: 'bottom' }),
    Object.freeze({ id: 'results', title: 'Results', surface: 'bottom' }),
    Object.freeze({ id: 'log', title: 'Log', surface: 'bottom' }),
    Object.freeze({ id: 'examples', title: 'Example gallery', surface: 'dialog' }),
    Object.freeze({ id: 'projects', title: 'Projects', surface: 'dialog' }),
    Object.freeze({ id: 'scripts', title: 'Script Studio', surface: 'overlay' }),
  ]),
  routes: Object.freeze([
    Object.freeze({
      path: '/',
      id: 'science-workbench',
      component: 'WorkbenchApp',
      title: 'PureJsImage Lab · Scientific image analysis',
      readyAttribute: 'data-workbench-ready',
    }),
    Object.freeze({
      path: '/__ui-lab',
      id: 'ui-lab',
      component: 'UiLab',
      title: 'PureJsImage Lab · UI system V2',
      readyAttribute: 'data-workbench-ready',
    }),
  ]),
})
