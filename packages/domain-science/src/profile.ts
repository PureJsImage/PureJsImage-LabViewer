import { type HeadlessDomainProfile, registeredReaderIds } from '@pji-workbench/workbench-core'

import { type CommandContext, scienceActionDefinitions } from './actions.js'
import { SCIENCE_WORKFLOW_RECIPES, scienceAgentPolicy } from './workflows.js'

export const SCIENCE_DOMAIN_ID = 'science' as const

export const SCIENCE_READER_IDS = registeredReaderIds

export const SCIENCE_EXAMPLE_SCENARIO_IDS = Object.freeze([
  'sytwu.gold-hrtem',
  'rankl.keysight-grid',
  'cordiner.titan-ch3cn',
  'takehara.plos-0232992',
  'morone.tubulin',
  'generated.calibrated-particles',
  'generated.touching-particles',
  'generated.periodic-lattice',
  'generated.afm-tilted-surface',
  'generated.batch-particles',
  'generated.drifting-stack',
  'cdc.ecoli-sem',
  'cdc.staph-aureus-sem',
  'zenodo.leica-branching',
  'zenodo.hela-z',
  'cdc.ecoli-sem-jpeg',
  'nih.hela-cells-3709',
  'nih.hela-cells-3709-jpeg',
  'nci.hhv6-em',
])

export const scienceDomainProfile: HeadlessDomainProfile<CommandContext> = Object.freeze({
  id: SCIENCE_DOMAIN_ID,
  title: 'PureJsImage Lab · Scientific image analysis',
  description:
    'Browser-native, local-first scientific imaging workbench for electron microscopy and adjacent engineering imagery.',
  deploymentHostname: 'lab.purejsimage.com',
  readerIds: SCIENCE_READER_IDS,
  sourceAdapters: Object.freeze(['local', 'remote', 'sample', 'bundled'] as const),
  exampleScenarioIds: SCIENCE_EXAMPLE_SCENARIO_IDS,
  workflowRecipes: SCIENCE_WORKFLOW_RECIPES,
  actionDefinitions: scienceActionDefinitions,
  capabilities: Object.freeze({
    sources: Object.freeze({
      localFiles: true,
      remoteHttps: true,
      generatedSamples: true,
      bundledExamples: true,
      catalogs: false,
    }),
    automation: Object.freeze({ scripts: true, agent: true }),
    analysis: Object.freeze({
      particle: true,
      materials: true,
      batch: true,
      fft: true,
      surface: true,
      stack: true,
    }),
    workspace: Object.freeze({ projectPersistence: true }),
  }),
  agentPolicy: scienceAgentPolicy,
})

export function createScienceDomainProfile(): HeadlessDomainProfile<CommandContext> {
  return scienceDomainProfile
}
