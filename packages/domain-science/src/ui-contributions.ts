import type { DomainUiContributions } from '@pji-workbench/workbench-core'

/** The five first examples, in the order of the first screen. Text matches the manifest. */
export const scienceFeaturedExamples = Object.freeze([
  {
    id: 'sytwu.gold-hrtem',
    name: 'Gold nanoparticles',
    credit: 'Sytwu and others 2023, CC0',
    task: 'Measure a particle about 5 nm wide',
    query: 'Gold nanoparticles',
  },
  {
    id: 'rankl.keysight-grid',
    name: 'Step height grid',
    credit: 'Rankl 2016, CC BY 4.0',
    task: 'Read heights with their unit',
    query: 'Step height grid',
  },
  {
    id: 'cordiner.titan-ch3cn',
    name: 'Titan, seen by ALMA',
    credit: 'Cordiner and Garcia-Berrios 2020, CC BY 4.0',
    task: 'Click a pixel and read its spectrum',
    query: 'Titan, seen by ALMA',
  },
  {
    id: 'takehara.plos-0232992',
    name: 'Petal cells in a paper',
    credit: 'Takehara and others 2020, CC BY 4.0, cut from Figure 2',
    task: 'Cite one panel of Figure 2',
    query: 'Petal cells in a paper',
  },
  {
    id: 'morone.tubulin',
    name: 'Microtubules in a HeLa cell',
    credit: 'Morone 2025, CC BY 4.0',
    task: 'Step through 3.6 µm of depth',
    query: 'Microtubules in a HeLa cell',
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
