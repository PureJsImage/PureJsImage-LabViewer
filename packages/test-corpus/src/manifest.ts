import {
  CORPUS_SCHEMA_VERSION,
  type CorpusFileV1,
  type CorpusLicenseV1,
  type CorpusManifestV1,
  type CorpusStatus,
  type CorpusTier,
  type ExampleBudgetsV1,
  type ExampleInitialAnalysisV1,
  type ExampleScenarioV1,
  type ExampleTestPlanV1,
  type ExampleViewV1,
  type ExampleWorkflowStepAction,
  type ExampleWorkflowV1,
} from './types.js'
import { normalizeCorpusManifest } from './validation.js'

export const GENERATED_CORPUS_ID = 'generated-materials-shapes-v1' as const
export const CORPUS_VERIFICATION_DATE = '2026-08-14' as const

const GENERATED_LICENSE: CorpusLicenseV1 = {
  id: 'CC0-1.0',
  name: 'CC0 1.0 Universal',
  url: 'https://creativecommons.org/publicdomain/zero/1.0/',
  attribution: 'PureJsImage Lab contributors; deterministic generated data.',
  redistribution: 'approved',
  verifiedAt: CORPUS_VERIFICATION_DATE,
}

const REVIEW_REQUIRED: CorpusLicenseV1 = {
  id: 'LicenseRef-Pending-Review',
  name: 'License pending data-specific review',
  url: 'https://purejsimage.com/',
  attribution:
    'Attribution must be copied from the authoritative dataset record before enablement.',
  redistribution: 'review-required',
}

const PUBLIC_DOMAIN_MARK: CorpusLicenseV1 = {
  id: 'PDM-1.0',
  name: 'Creative Commons Public Domain Mark 1.0',
  url: 'https://creativecommons.org/publicdomain/mark/1.0/',
  attribution: 'Attribution is recorded per scenario from the originating NIH or CDC record.',
  redistribution: 'approved',
  verifiedAt: CORPUS_VERIFICATION_DATE,
}

const GENERATED_BUDGETS: ExampleBudgetsV1 = {
  maxSourceBytes: 16_000_000,
  maxRemoteBytes: 0,
  maxExpandedBytes: 16_000_000,
  maxArchiveFiles: 1,
  maxFirstUsefulTileMilliseconds: 2_500,
  maxCancellationMilliseconds: 250,
  maxCompletionMilliseconds: 60_000,
  maxPeakManagedBytes: 256_000_000,
  maxRangeRequests: 0,
}

const EXTERNAL_BUDGETS: ExampleBudgetsV1 = {
  maxSourceBytes: 256_000_000,
  maxRemoteBytes: 8_000_000,
  maxExpandedBytes: 512_000_000,
  maxArchiveFiles: 4_096,
  maxFirstUsefulTileMilliseconds: 4_000,
  maxCancellationMilliseconds: 500,
  maxCompletionMilliseconds: 120_000,
  maxPeakManagedBytes: 512_000_000,
  maxRangeRequests: 128,
}

const BUNDLED_BUDGETS: ExampleBudgetsV1 = {
  maxSourceBytes: 8_000_000,
  maxRemoteBytes: 0,
  maxExpandedBytes: 8_000_000,
  maxArchiveFiles: 1,
  maxFirstUsefulTileMilliseconds: 4_000,
  maxCancellationMilliseconds: 500,
  maxCompletionMilliseconds: 120_000,
  maxPeakManagedBytes: 256_000_000,
  maxRangeRequests: 0,
}

const WORKFLOW_ACTIONS: Readonly<Record<string, readonly ExampleWorkflowStepAction[]>> = {
  'generated.particles.count': [
    'gallery.open',
    'source.inspect',
    'viewport.inspect',
    'roi.measure',
    'analysis.core',
    'analysis.particles',
    'project.replay',
    'lifecycle.hostile',
    'accessibility.scan',
    'visual.capture',
  ],
  'generated.particles.watershed': [
    'gallery.open',
    'source.inspect',
    'analysis.watershed',
    'script.test',
  ],
  'generated.lattice.fft': [
    'gallery.open',
    'source.inspect',
    'analysis.fft',
    'script.test',
    'project.replay',
  ],
  'generated.afm.roughness': [
    'gallery.open',
    'source.inspect',
    'analysis.surface',
    'script.test',
    'project.replay',
  ],
  'generated.particles.batch': ['gallery.open', 'source.inspect', 'analysis.batch', 'script.test'],
  'generated.stack.projection': ['gallery.open', 'source.inspect', 'analysis.stack', 'script.test'],
  'real.ecoli.components': [
    'gallery.open',
    'source.inspect',
    'analysis.core',
    'analysis.particles',
    'project.replay',
    'accessibility.scan',
  ],
  'real.staph.components': [
    'gallery.open',
    'source.inspect',
    'analysis.core',
    'analysis.particles',
    'project.replay',
    'accessibility.scan',
  ],
  'real.leica.inspect': ['gallery.open', 'source.inspect', 'viewport.inspect'],
  'real.hela-z.inspect': [
    'gallery.open',
    'source.inspect',
    'viewport.inspect',
    'analysis.surface',
    'script.test',
  ],
  'real.ecoli.jpeg.inspect': ['gallery.open', 'source.inspect', 'viewport.inspect'],
  'real.hela.jpeg.inspect': ['gallery.open', 'source.inspect', 'viewport.inspect'],
  'real.hela.inspect': ['gallery.open', 'source.inspect', 'viewport.inspect', 'project.replay'],
  'real.hhv6.histogram': [
    'gallery.open',
    'source.inspect',
    'analysis.core',
    'project.replay',
    'accessibility.scan',
  ],
}

const GENERATED_TEST_PLANS: Readonly<Record<string, ExampleTestPlanV1>> = {
  'generated.calibrated-particles': {
    tier: 'pr',
    capabilities: [
      'source.reader-dataset',
      'source.axes-components-calibration-metadata',
      'source.local-range-parity',
      'source.range-byte-budget',
      'source.first-useful-tile',
      'viewport.navigation-value-readout',
      'roi.all-types-and-units',
      'analysis.filters-transforms-background',
      'analysis.threshold-morphology-watershed',
      'analysis.components-filtering-measurements',
      'project.save-reopen-rebind',
      'lifecycle.cancel-crash-cleanup-release',
      'accessibility.keyboard',
      'results.linked-selection',
      'export.bounded',
    ],
    screenshotStates: ['empty', 'opened', 'analysis', 'results'],
    accessibility: true,
    projectReplay: true,
    agentEvalCaseIds: ['open-example', 'sem-particle-count', 'measure-calibrated-roi'],
  },
  'generated.touching-particles': {
    tier: 'pr',
    capabilities: ['analysis.threshold-morphology-watershed', 'scripts.sandbox-recipe-replay'],
    screenshotStates: [],
    accessibility: false,
    projectReplay: false,
    agentEvalCaseIds: ['split-touching-particles'],
  },
  'generated.periodic-lattice': {
    tier: 'pr',
    capabilities: ['analysis.fft-profile-d-spacing', 'scripts.sandbox-recipe-replay'],
    screenshotStates: ['analysis'],
    accessibility: true,
    projectReplay: true,
    agentEvalCaseIds: ['fft-known-spacing'],
  },
  'generated.afm-tilted-surface': {
    tier: 'pr',
    capabilities: ['analysis.afm-leveling-roughness', 'scripts.sandbox-recipe-replay'],
    screenshotStates: [],
    accessibility: true,
    projectReplay: true,
    agentEvalCaseIds: ['level-afm-report-rq'],
  },
  'generated.batch-particles': {
    tier: 'pr',
    capabilities: ['analysis.batch-partial-failure', 'scripts.sandbox-recipe-replay'],
    screenshotStates: [],
    accessibility: false,
    projectReplay: false,
    agentEvalCaseIds: ['run-bounded-batch'],
  },
  'generated.drifting-stack': {
    tier: 'pr',
    capabilities: ['analysis.stack-projection-registration', 'scripts.sandbox-recipe-replay'],
    screenshotStates: [],
    accessibility: false,
    projectReplay: true,
    agentEvalCaseIds: [],
  },
}

const BUNDLED_TEST_PLANS: Readonly<Record<string, ExampleTestPlanV1>> = {
  'cdc.ecoli-sem': {
    tier: 'pr',
    capabilities: [
      'source.reader-dataset',
      'source.first-useful-tile',
      'viewport.navigation-value-readout',
      'analysis.threshold-morphology-watershed',
      'analysis.components-filtering-measurements',
      'project.save-reopen-rebind',
      'accessibility.keyboard',
      'results.linked-selection',
    ],
    screenshotStates: ['opened', 'analysis'],
    accessibility: true,
    projectReplay: true,
    agentEvalCaseIds: [],
  },
  'cdc.staph-aureus-sem': {
    tier: 'pr',
    capabilities: [
      'source.reader-dataset',
      'source.first-useful-tile',
      'viewport.navigation-value-readout',
      'analysis.threshold-morphology-watershed',
      'analysis.components-filtering-measurements',
      'project.save-reopen-rebind',
      'accessibility.keyboard',
      'results.linked-selection',
    ],
    screenshotStates: ['opened', 'analysis'],
    accessibility: true,
    projectReplay: true,
    agentEvalCaseIds: [],
  },
  'zenodo.leica-branching': {
    tier: 'pr',
    capabilities: [
      'source.reader-dataset',
      'source.first-useful-tile',
      'viewport.navigation-value-readout',
    ],
    screenshotStates: ['opened'],
    accessibility: false,
    projectReplay: false,
    agentEvalCaseIds: [],
  },
  'zenodo.hela-z': {
    tier: 'pr',
    capabilities: [
      'source.reader-dataset',
      'source.axes-components-calibration-metadata',
      'source.first-useful-tile',
      'viewport.navigation-value-readout',
      'analysis.afm-leveling-roughness',
      'scripts.sandbox-recipe-replay',
    ],
    screenshotStates: ['opened'],
    accessibility: false,
    projectReplay: false,
    agentEvalCaseIds: [],
  },
  'cdc.ecoli-sem-jpeg': {
    tier: 'pr',
    capabilities: [
      'source.reader-dataset',
      'source.first-useful-tile',
      'viewport.navigation-value-readout',
    ],
    screenshotStates: ['opened'],
    accessibility: false,
    projectReplay: false,
    agentEvalCaseIds: [],
  },
  'nih.hela-cells-3709-jpeg': {
    tier: 'pr',
    capabilities: [
      'source.reader-dataset',
      'source.first-useful-tile',
      'viewport.navigation-value-readout',
    ],
    screenshotStates: ['opened'],
    accessibility: false,
    projectReplay: false,
    agentEvalCaseIds: [],
  },
  'nih.hela-cells-3709': {
    tier: 'pr',
    capabilities: [
      'source.reader-dataset',
      'source.first-useful-tile',
      'viewport.navigation-value-readout',
      'project.save-reopen-rebind',
    ],
    screenshotStates: ['opened'],
    accessibility: false,
    projectReplay: true,
    agentEvalCaseIds: [],
  },
  'nci.hhv6-em': {
    tier: 'pr',
    capabilities: [
      'source.reader-dataset',
      'source.first-useful-tile',
      'viewport.navigation-value-readout',
      'analysis.filters-transforms-background',
      'project.save-reopen-rebind',
      'accessibility.keyboard',
    ],
    screenshotStates: ['opened', 'analysis'],
    accessibility: true,
    projectReplay: true,
    agentEvalCaseIds: [],
  },
}

function externalTestPlan(id: string, status: Exclude<CorpusStatus, 'enabled'>): ExampleTestPlanV1 {
  return {
    tier: status === 'scheduled' ? 'scheduled' : 'manual',
    capabilities: [
      'source.reader-dataset',
      ...(id.startsWith('empiar.') ? (['analysis.stack-projection-registration'] as const) : []),
      ...(id.startsWith('openslide.')
        ? (['source.local-range-parity', 'source.range-byte-budget'] as const)
        : []),
    ],
    screenshotStates: [],
    accessibility: false,
    projectReplay: false,
    agentEvalCaseIds: [],
  }
}

function workflow(
  id: string,
  title: string,
  artifactId: string,
  artifactKind: ExampleWorkflowV1['artifactKind'],
  description: string,
): ExampleWorkflowV1 {
  const actions = WORKFLOW_ACTIONS[id] ?? ['source.inspect']
  return {
    id,
    title,
    summary: description,
    artifactId,
    artifactKind,
    steps: actions.map((action, index) => ({
      id: `${id}.step-${index + 1}`,
      action,
      description: `${title}: ${action.replaceAll('.', ' ')}.`,
    })),
    oracle: {
      id: `${id}.oracle`,
      implementation: 'pji-independent-reference',
      version: '1.0.0',
      ...(id.includes('fft') || id.includes('roughness') ? { tolerance: 1e-6 } : {}),
    },
    expected: [{ id: `${id}.bounded`, level: 'structural', description }],
  }
}

function generated(
  id: string,
  title: string,
  summary: string,
  modality: string,
  generatorId: string,
  format: string,
  calibration: string,
  tags: readonly string[],
  learningGoals: readonly string[],
  workflows: readonly ExampleWorkflowV1[],
  pattern: string,
): ExampleScenarioV1 {
  const filename =
    generatorId === 'generated.periodic-lattice'
      ? 'periodic-lattice.gsf'
      : generatorId === 'generated.afm-tilted-surface'
        ? 'afm-tilted-surface.gsf'
        : generatorId === 'generated.touching-particles'
          ? 'touching-particles.gsf'
          : generatorId === 'generated.batch-particles'
            ? 'batch-particles.gsf'
            : generatorId === 'generated.drifting-stack'
              ? 'drifting-stack.nrrd'
              : 'sample-sem.gsf'
  return {
    schemaVersion: CORPUS_SCHEMA_VERSION,
    id,
    status: 'enabled',
    tier: 'generated',
    statusReason: 'Deterministic, license-approved, offline, bounded, and covered by normal CI.',
    title,
    summary,
    modality,
    vendor: 'PureJsImage Lab generator',
    format,
    sizeClass: 'tiny',
    calibration,
    source: {
      kind: 'generated',
      generatorId,
      files: [
        {
          path: filename,
          sizeBytes: 0,
          mediaType: 'application/octet-stream',
          delivery: 'generated',
        },
      ],
    },
    license: GENERATED_LICENSE,
    preview: {
      kind: 'generated-pattern',
      value: pattern,
      alt: `${title} generated preview`,
    },
    tags,
    learningGoals,
    workflows,
    expected: workflows.flatMap(({ expected }) => expected),
    budgets: GENERATED_BUDGETS,
    testPlan:
      GENERATED_TEST_PLANS[id] ??
      (() => {
        throw new Error(`Missing generated test plan for ${id}.`)
      })(),
    testTags: ['pr', 'offline', 'generated'],
    verifiedAt: CORPUS_VERIFICATION_DATE,
  }
}

function bundled(
  id: string,
  title: string,
  summary: string,
  modality: string,
  vendor: string,
  format: string,
  calibration: string,
  landingPage: string,
  file: CorpusFileV1,
  previewFile: CorpusFileV1 | undefined,
  attribution: string,
  tags: readonly string[],
  learningGoals: readonly string[],
  workflows: readonly ExampleWorkflowV1[],
  expected: ExampleScenarioV1['expected'],
  initialAnalysis?: ExampleInitialAnalysisV1,
  budgets: ExampleBudgetsV1 = BUNDLED_BUDGETS,
  license: CorpusLicenseV1 = PUBLIC_DOMAIN_MARK,
): ExampleScenarioV1 {
  const preview = previewFile ?? file
  const files =
    previewFile === undefined || previewFile.path === file.path ? [file] : [file, previewFile]
  return {
    schemaVersion: CORPUS_SCHEMA_VERSION,
    id,
    status: 'enabled',
    tier: 'bundled',
    statusReason:
      license.id === 'CC-BY-4.0'
        ? 'Attributed microscopy plane with verified samples, scale, local delivery and file hashes.'
        : format === 'GSF'
          ? 'Public-domain source provenance, a documented scientific-format derivative, exact integrity, offline delivery, and bounded CI coverage are verified.'
          : 'Public-domain source provenance, exact original-file integrity, offline delivery, and bounded CI coverage are verified.',
    title,
    summary,
    modality,
    vendor,
    format,
    sizeClass: file.sizeBytes !== undefined && file.sizeBytes < 500_000 ? 'tiny' : 'small',
    calibration,
    source: { kind: 'bundled', landingPage, files },
    license: { ...license, attribution, citation: landingPage },
    preview: {
      kind: 'bundled-image',
      value: `/${preview.path}`,
      alt: `${title} real-data preview`,
    },
    ...(initialAnalysis === undefined ? {} : { initialAnalysis }),
    tags,
    learningGoals,
    workflows,
    expected,
    budgets,
    testPlan:
      BUNDLED_TEST_PLANS[id] ??
      (() => {
        throw new Error(`Missing bundled test plan for ${id}.`)
      })(),
    testTags: ['pr', 'offline', 'bundled', 'real-data'],
    verifiedAt: license.verifiedAt ?? CORPUS_VERIFICATION_DATE,
  }
}

const CORPUS_COMMIT = 'e8d202a17636bd2377be61fd3f620c376992326f'
const CORPUS_REVIEWED_AT = '2027-01-01'

function corpusLicense(
  id: 'CC0-1.0' | 'CC-BY-4.0',
  attribution: string,
  evidenceUrl: string,
): CorpusLicenseV1 {
  return {
    id,
    name: id === 'CC0-1.0' ? 'CC0 1.0 Universal' : 'Creative Commons Attribution 4.0 International',
    url:
      id === 'CC0-1.0'
        ? 'https://creativecommons.org/publicdomain/zero/1.0/'
        : 'https://creativecommons.org/licenses/by/4.0/',
    attribution,
    citation: evidenceUrl,
    redistribution: 'approved',
    verifiedAt: CORPUS_REVIEWED_AT,
  }
}

interface CorpusExample {
  readonly id: string
  readonly status: 'enabled' | 'disabled'
  readonly statusReason: string
  readonly caseId: string
  readonly title: string
  readonly summary: string
  readonly modality: string
  readonly vendor: string
  readonly format: string
  readonly calibration: string
  readonly name: string
  readonly sizeBytes: number
  readonly sha256: string
  readonly mediaType: string
  readonly license: CorpusLicenseV1
  readonly previewCredit: string
  readonly view?: ExampleViewV1
  readonly tags: readonly string[]
  readonly learningGoals: readonly string[]
  readonly workflow: ExampleWorkflowV1
  readonly expected: ExampleScenarioV1['expected']
}

/** A file of PureJsImage-corpus, served unchanged, with a thumbnail made from it. */
function corpusExample(example: CorpusExample): ExampleScenarioV1 {
  const stem = example.name.slice(0, example.name.lastIndexOf('.'))
  return {
    schemaVersion: CORPUS_SCHEMA_VERSION,
    id: example.id,
    status: example.status,
    tier: 'bundled',
    statusReason: example.statusReason,
    title: example.title,
    summary: example.summary,
    modality: example.modality,
    vendor: example.vendor,
    format: example.format,
    sizeClass: 'small',
    calibration: example.calibration,
    source: {
      kind: 'bundled',
      landingPage: example.license.citation ?? example.license.url,
      files: [
        {
          path: `examples/corpus/${example.name}`,
          sizeBytes: example.sizeBytes,
          sha256: example.sha256,
          mediaType: example.mediaType,
          delivery: 'bundled',
        },
      ],
    },
    license: example.license,
    preview: {
      kind: 'bundled-image',
      value: `/examples/thumbnails/${stem}.jpg`,
      alt: `${example.title} preview`,
      credit: example.previewCredit,
    },
    ...(example.view === undefined ? {} : { view: example.view }),
    corpus: { caseId: example.caseId, commit: CORPUS_COMMIT },
    tags: example.tags,
    learningGoals: example.learningGoals,
    workflows: [example.workflow],
    expected: example.expected,
    budgets: BUNDLED_BUDGETS,
    testPlan: {
      tier: 'pr',
      capabilities: [
        'source.reader-dataset',
        'source.first-useful-tile',
        'viewport.navigation-value-readout',
      ],
      screenshotStates: [],
      accessibility: false,
      projectReplay: false,
      agentEvalCaseIds: [],
    },
    testTags: ['pr', 'offline', 'bundled', 'real-data'],
    verifiedAt: CORPUS_REVIEWED_AT,
  }
}

const CORPUS_EXAMPLE_REASON =
  'A reviewed file of PureJsImage-corpus, served unchanged with its size and SHA-256.'

function describeWorkflow(id: string, title: string, artifactId: string): ExampleWorkflowV1 {
  return workflow(
    id,
    title,
    artifactId,
    'script',
    'Check the sample type, axis lengths and units that the reader reports.',
  )
}

const exact = (
  id: string,
  description: string,
  value: string | number,
  unit?: string,
): ExampleScenarioV1['expected'][number] => ({
  id,
  level: 'exact',
  description,
  value,
  ...(unit === undefined ? {} : { unit }),
})

function external(
  id: string,
  status: Exclude<CorpusStatus, 'enabled'>,
  tier: Exclude<CorpusTier, 'generated' | 'bundled'>,
  title: string,
  summary: string,
  modality: string,
  format: string,
  sizeClass: ExampleScenarioV1['sizeClass'],
  landingPage: string,
  files: readonly CorpusFileV1[],
  statusReason: string,
  tags: readonly string[],
  license: CorpusLicenseV1 = REVIEW_REQUIRED,
): ExampleScenarioV1 {
  return {
    schemaVersion: CORPUS_SCHEMA_VERSION,
    id,
    status,
    tier,
    statusReason,
    title,
    summary,
    modality,
    format,
    sizeClass,
    calibration: 'Source calibration requires scenario-level verification.',
    source: { kind: tier, landingPage, files },
    license,
    preview: {
      kind: 'generated-pattern',
      value: 'research',
      alt: `${title} research candidate`,
    },
    tags,
    learningGoals: ['Inspect source metadata', 'Review the proposed bounded workflow'],
    workflows: [
      workflow(
        `${id}.inspect`,
        'Inspect proposed workflow',
        'builtin.particle-count-recipe',
        'recipe',
        'The workflow remains unavailable until the selected files and oracle are verified.',
      ),
    ],
    expected: [
      {
        id: `${id}.qualification`,
        level: 'structural',
        description:
          'Expected results remain unavailable until the source qualification gate passes.',
      },
    ],
    budgets: EXTERNAL_BUDGETS,
    testPlan: externalTestPlan(id, status),
    testTags: status === 'scheduled' ? ['scheduled', 'network'] : ['audit-only'],
  }
}

const HELA_HEIGHT_SPAN: ExampleScenarioV1['expected'] = [
  {
    id: 'real.hela-z.span',
    level: 'exact',
    description: 'Maximum minus minimum of all 90,000 raw heights, without leveling.',
    value: 1.4159672900859732e-7,
    unit: 'm',
  },
]

const scenarios: readonly ExampleScenarioV1[] = [
  corpusExample({
    id: 'sytwu.gold-hrtem',
    status: 'enabled',
    statusReason: CORPUS_EXAMPLE_REASON,
    caseId: 'scientific/gsf/gold-hrtem-crop',
    title: 'Gold nanoparticles',
    summary:
      'Measure a particle about 5 nm wide. Gold particles on a carbon film, cropped from a larger electron micrograph. The field is 15.5 nm wide and the lattice rows are visible.',
    modality: 'Electron microscopy (real)',
    vendor: 'Sytwu and others',
    format: 'GSF',
    calibration: '20.25 pm per pixel · the file gives no unit for its values',
    name: 'gold-hrtem-crop.gsf',
    sizeBytes: 2_359_492,
    sha256: '010d70fb17074c401fe8e5b6e9ffb39d564c9564d3317bded5057c9ff1534b19',
    mediaType: 'application/octet-stream',
    license: corpusLicense(
      'CC0-1.0',
      'Crop of Au_UTC_330kX_2650e_0p1596s_03.dm3 and its label from: Sytwu, K., Rangel DaCosta, L., Scott, M. (2023). Segmented high-resolution transmission electron microscopy images of nanoparticles. https://doi.org/10.7941/D1SP93. CC0 1.0.',
      'https://zenodo.org/records/8201849',
    ),
    previewCredit: 'Thumbnail: one particle cut from the file, scaled, with gray levels stretched.',
    view: { tool: 'rectangle' },
    tags: ['real-data', 'electron-microscopy', 'HRTEM', 'nanoparticles', 'measurement'],
    learningGoals: ['Measure a particle', 'Read the pixel size from the file'],
    workflow: describeWorkflow(
      'real.gold.describe',
      'Check the gold micrograph',
      'builtin.gold-inspection',
    ),
    expected: [
      exact(
        'real.gold.mean',
        'Mean of the rectangle x 340, y 560, 96 × 96 pixels.',
        663.1775114999878,
      ),
    ],
  }),
  corpusExample({
    id: 'rankl.keysight-grid',
    status: 'enabled',
    statusReason: CORPUS_EXAMPLE_REASON,
    caseId: 'scientific/mi/keysight-grid',
    title: 'Step height grid',
    summary:
      'Read heights with their unit. An atomic force microscope height map of a calibration grid. The record of the data names a 5 µm pitch, but the file has no pixel size, so lateral lengths are in pixels.',
    modality: 'Atomic force microscopy',
    vendor: 'Keysight AFM · Christian Rankl',
    format: 'MI',
    calibration: 'No machine-readable calibration for x and y · heights in µm',
    name: 'image_7.mi',
    sizeBytes: 2_097_902,
    sha256: 'd38514378efe521c97361f81ca440900ff56073b0cace6c88f6d23f30b633c4d',
    mediaType: 'application/octet-stream',
    license: corpusLicense(
      'CC-BY-4.0',
      'Christian Rankl (2016). Atomic Force Microscopy Images of Various Specimens, image_7.mi and image_7.png. Zenodo. https://doi.org/10.5281/zenodo.60434. CC BY 4.0. Unchanged files.',
      'https://zenodo.org/records/60434',
    ),
    previewCredit: 'Thumbnail: part of the height map, not leveled, as gray levels.',
    view: { tool: 'rectangle' },
    tags: ['real-data', 'AFM', 'height', 'calibration-grid', 'measurement'],
    learningGoals: ['Read heights with their unit', 'See what a file without a pixel size allows'],
    workflow: describeWorkflow(
      'real.grid.describe',
      'Check the height map',
      'builtin.grid-inspection',
    ),
    expected: [
      {
        id: 'real.grid.mean',
        level: 'tolerance',
        description: 'Mean height of the rectangle x 110, y 80, 20 × 20 pixels.',
        value: 0.965058,
        tolerance: 5e-7,
        unit: 'µm',
      },
    ],
  }),
  corpusExample({
    id: 'cordiner.titan-ch3cn',
    status: 'enabled',
    statusReason: CORPUS_EXAMPLE_REASON,
    caseId: 'scientific/fits/alma-titan-ch3cn-2016',
    title: 'Titan, seen by ALMA',
    summary:
      'Click a pixel and read its spectrum. A radio telescope cube of methyl cyanide on Titan: 51 × 51 pixels at 131 frequencies. The first row is at the top, as in the file.',
    modality: 'Radio astronomy',
    vendor: 'ALMA · Cordiner and Garcia-Berrios',
    format: 'FITS',
    calibration: '0.025″ per pixel · 244.1 kHz between frequencies · Jy/beam',
    name: 'titan-ch3cn.fits',
    sizeBytes: 1_370_880,
    sha256: 'c3d29acfe44e102d2b6a938dc0e1e676569ad0fa8a2d9547c6204c4613bd40da',
    mediaType: 'application/fits',
    license: corpusLicense(
      'CC-BY-4.0',
      'Martin Cordiner and Emmanuel Garcia-Berrios (2020). ALMA Titan image cubes for CH3CN, HC3N and HNC observed August 2016 and May 2017. Zenodo. https://doi.org/10.5281/zenodo.3965930. CC BY 4.0. Unchanged file. This work makes use of the following ALMA data: ADS/JAO.ALMA#2015.1.01023.S. ALMA is a partnership of ESO (representing its member states), NSF (USA) and NINS (Japan), together with NRC (Canada), NSTC and ASIAA (Taiwan), and KASI (Republic of Korea), in cooperation with the Republic of Chile. The Joint ALMA Observatory is operated by ESO, AUI/NRAO and NAOJ.',
      'https://zenodo.org/records/3965930',
    ),
    previewCredit: 'Thumbnail: one frequency channel, cut and enlarged, as gray levels.',
    view: { plane: 9, point: { x: 24, y: 38 }, tool: 'point' },
    tags: ['real-data', 'FITS', 'astronomy', 'spectrum', 'stack'],
    learningGoals: ['Read a spectrum at one pixel', 'Step through frequencies'],
    workflow: describeWorkflow('real.titan.describe', 'Check the cube', 'builtin.titan-inspection'),
    expected: [
      {
        id: 'real.titan.peak',
        level: 'tolerance',
        description: 'Largest value, at frequency 9, pixel 24, 38, all counted from 0.',
        value: 0.45714855194091797,
        tolerance: 1e-7,
        unit: 'Jy/beam',
      },
    ],
  }),
  corpusExample({
    id: 'takehara.plos-0232992',
    status: 'disabled',
    statusReason: 'Waits for the paper view.',
    caseId: 'document/pdf/plos-0232992',
    title: 'Petal cells in a paper',
    summary:
      'Cite one panel of Figure 2. An open access paper with electron micrographs of fresh plants.',
    modality: 'Scientific paper',
    vendor: 'PLOS ONE · Takehara and others',
    format: 'PDF',
    calibration: 'No machine-readable calibration',
    name: 'plos-0232992.pdf',
    sizeBytes: 2_427_455,
    sha256: '7ab411a4e3b628b5cffde58cdce40f8d4e73e89966f7ec5a42e3f18ba2542562',
    mediaType: 'application/pdf',
    license: corpusLicense(
      'CC-BY-4.0',
      'Takehara S, Takaku Y, Shimomura M, Hariyama T (2020) Imaging dataset of fresh hydrous plants obtained by field-emission scanning electron microscopy conducted using a protective NanoSuit. PLoS ONE 15(5): e0232992. https://doi.org/10.1371/journal.pone.0232992. CC BY 4.0.',
      'https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0232992',
    ),
    previewCredit: 'Thumbnail: cut from Figure 2 (panel A, page 4) and scaled, in gray levels.',
    tags: ['real-data', 'PDF', 'paper', 'SEM'],
    learningGoals: ['Cite one panel of a figure'],
    // A placeholder, as for the planned datasets. A disabled example has no script to run.
    workflow: workflow(
      'real.paper.inspect',
      'Read the paper',
      'builtin.particle-count-recipe',
      'recipe',
      'The workflow stays unavailable until the paper view exists.',
    ),
    expected: [exact('real.paper.pages', 'The paper has 8 pages.', 8)],
  }),
  corpusExample({
    id: 'morone.tubulin',
    status: 'enabled',
    statusReason: CORPUS_EXAMPLE_REASON,
    caseId: 'scientific/tiff/tubulin-zstack',
    title: 'Microtubules in a HeLa cell',
    summary:
      'Step through 3.6 µm of depth. A confocal Z stack of tubulin: 26 planes of 256 × 256 pixels.',
    modality: 'Confocal microscopy',
    vendor: 'Diego Morone',
    format: 'TIFF',
    calibration: '34.23 nm per pixel · 144.5 nm between planes',
    name: 'tubulin.tif',
    sizeBytes: 2_151_716,
    sha256: '8c047712feb1474a972e19d1d2ef0d0c28d605d8a79e0c77131bc11c89491fca',
    mediaType: 'image/tiff',
    license: corpusLicense(
      'CC-BY-4.0',
      'Diego Morone (2025). Test sample for deconvolution benchmarking, small.tif. Zenodo. https://doi.org/10.5281/zenodo.17736039. CC BY 4.0. Unchanged file.',
      'https://zenodo.org/records/17736039',
    ),
    previewCredit: 'Thumbnail: part of plane 16 of 26, enlarged, with gray levels stretched.',
    view: { plane: 15, tool: 'move' },
    tags: ['real-data', 'microscopy', 'confocal', 'stack', 'TIFF'],
    learningGoals: ['Step through depth', 'Read the plane distance from the file'],
    workflow: describeWorkflow(
      'real.tubulin.describe',
      'Check the stack',
      'builtin.tubulin-inspection',
    ),
    expected: [exact('real.tubulin.planes', 'The stack has 26 planes along Z.', 26)],
  }),
  generated(
    'generated.calibrated-particles',
    'Calibrated particle field',
    'Ten isolated disks on a gentle calibrated SEM-style background. Default Otsu particle counting finds all ten.',
    'SEM (synthetic)',
    'generated.calibrated-particles',
    'GSF',
    '0.42 nm/px · intensity a.u.',
    ['particles', 'segmentation', 'calibrated', 'SEM'],
    ['Choose a threshold', 'Measure a particle-size distribution', 'Inspect linked labels'],
    [
      workflow(
        'generated.particles.count',
        'Count precipitates',
        'builtin.particle-count-recipe',
        'recipe',
        'The graph remains explicit, bounded, and visible in project history.',
      ),
    ],
    'particles',
  ),
  generated(
    'generated.touching-particles',
    'Touching-particle watershed',
    'Three overlapping calibrated disks. Connected components merge the touching pair; turn Watershed on to split them.',
    'SEM (synthetic)',
    'generated.touching-particles',
    'GSF',
    '0.5 nm/px · intensity a.u.',
    ['particles', 'watershed', 'ground-truth', 'SEM'],
    ['Separate touching objects', 'Compare label counts', 'Review boundary policy'],
    [
      workflow(
        'generated.particles.watershed',
        'Separate touching particles',
        'builtin.watershed-particles',
        'script',
        'The script dry-runs a shared segmentation and watershed plan.',
      ),
    ],
    'touching',
  ),
  generated(
    'generated.periodic-lattice',
    'Periodic lattice and FFT',
    'A calibrated known-period lattice (32 px, 48 px, and a 96 px diagonal) with a deterministic reciprocal-space signature.',
    'HRTEM-style (synthetic)',
    'generated.periodic-lattice',
    'GSF',
    '0.08 nm/px · intensity a.u.',
    ['FFT', 'radial-profile', 'd-spacing', 'HRTEM'],
    ['Compute a centered FFT', 'Inspect radial peaks', 'Relate frequency to spacing'],
    [
      workflow(
        'generated.lattice.fft',
        'Compute FFT and radial profile',
        'builtin.fft-radial-profile',
        'script',
        'The workflow uses calibrated axes and a bounded 128-bin radial profile.',
      ),
    ],
    'lattice',
  ),
  generated(
    'generated.afm-tilted-surface',
    'Tilted AFM surface',
    'A deterministic plane, nanoscale texture, and raised features for leveling and roughness.',
    'AFM (synthetic)',
    'generated.afm-tilted-surface',
    'GSF',
    '2 nm/px · height nm',
    ['AFM', 'surface', 'leveling', 'roughness'],
    ['Remove a first-order plane', 'Compare Ra, Rq, and Rz', 'Preserve physical units'],
    [
      workflow(
        'generated.afm.roughness',
        'Level and measure roughness',
        'builtin.afm-level-roughness',
        'script',
        'The workflow documents first-order leveling and calibrated roughness metrics.',
      ),
    ],
    'surface',
  ),
  generated(
    'generated.batch-particles',
    'Repeatable particle batch',
    'A mirrored copy of the isolated-disk field for local batch isolation, retry, and aggregate review. Disks stay large enough to count.',
    'SEM batch (synthetic)',
    'generated.batch-particles',
    'GSF',
    '0.42 nm/px · intensity a.u.',
    ['batch', 'particles', 'retry', 'table'],
    ['Review a batch plan', 'Inspect per-item failure isolation', 'Export bounded results'],
    [
      workflow(
        'generated.particles.batch',
        'Plan batch measurement',
        'builtin.batch-measurement',
        'script',
        'The script requests a bounded local batch proposal with concurrency two.',
      ),
    ],
    'batch',
  ),
  generated(
    'generated.drifting-stack',
    'Drifting calibrated stack',
    'Eight 64×64 planes of a bright disk that walks one pixel per frame. Mean projection and alignment have a known 6-plane stack axis.',
    'Volume (synthetic)',
    'generated.drifting-stack',
    'NRRD',
    '1 nm/px · 2 nm/plane · intensity a.u.',
    ['stack', 'volume', 'projection', 'registration', 'NRRD'],
    ['Select the stack axis', 'Plan a mean projection', 'Inspect plane-to-plane drift'],
    [
      workflow(
        'generated.stack.projection',
        'Project the drifting stack',
        'builtin.stack-mean-projection',
        'script',
        'The workflow plans a mean projection along the eight-plane stack axis.',
      ),
    ],
    'stack',
  ),
  bundled(
    'cdc.ecoli-sem',
    'E. coli colony (real SEM)',
    'A CDC scanning electron micrograph of an E. coli colony with instrument annotations and a 2 µm scale bar, opened as a full-resolution grayscale GSF derivative.',
    'SEM (real)',
    'CDC Public Health Image Library · Janice Haney Carr',
    'GSF',
    'Scale bar visible in source · no machine-readable calibration embedded',
    'https://commons.wikimedia.org/wiki/File:Scanning_electron_micrograph_of_an_E._coli_colony.jpg',
    {
      path: 'examples/real/e-coli-sem.gsf',
      sizeBytes: 1_330_276,
      sha256: 'da8cd19072a139b869e070de78f1cecc6aab491cfbcf4c41253acd115b2318e3',
      mediaType: 'application/octet-stream',
      delivery: 'bundled',
    },
    {
      path: 'examples/real/e-coli-sem.jpg',
      sizeBytes: 64_119,
      sha256: 'b9eec4fab4fd1bf3dbae6d69f9a23f1eb3db59876184e1e7c972b4c6b2314114',
      mediaType: 'image/jpeg',
      delivery: 'bundled',
    },
    'CDC / Janice Haney Carr, PHIL 10071; public-domain source image. The GSF file is a grayscale intensity derivative retaining the original 700 by 475 dimensions.',
    ['real-data', 'SEM', 'bacteria', 'threshold', 'connected-components'],
    [
      'Inspect authentic acquisition annotations',
      'Review a bright-object segmentation starting point',
      'Separate measured pixels from the visible scale-bar annotation',
    ],
    [
      workflow(
        'real.ecoli.components',
        'Segment bright structures',
        'builtin.real-ecoli-components',
        'script',
        'A reviewed manual threshold and connected-components result opens with the source.',
      ),
    ],
    [
      {
        id: 'real.ecoli.source-dimensions',
        level: 'exact',
        description: 'The full-resolution scientific derivative decodes to 700 by 475 pixels.',
        value: '700x475',
      },
      {
        id: 'real.ecoli.analysis-visible',
        level: 'product',
        description: 'The opened workspace includes a committed threshold/components graph.',
        value: true,
      },
    ],
    {
      kind: 'connected-components',
      title: 'Bright-structure segmentation',
      description:
        'Grayscale intensity threshold > 46,260 with 8-connected labeling. This is a reviewable starting point, not biological ground truth.',
      component: 0,
      threshold: 46_260,
      mode: 'greater-than',
      connectivity: 8,
      overlay: 'labels',
      resultNote: 'Parts of cells and the text bar are among them. This is not a cell count.',
    },
  ),
  bundled(
    'cdc.staph-aureus-sem',
    'S. aureus cocci (real SEM JPEG)',
    'A CDC scanning electron micrograph of vancomycin-intermediate Staphylococcus aureus, opened as the original 2100 by 1630 JPEG rather than a converted derivative.',
    'SEM (real)',
    'CDC Public Health Image Library · Janice Carr',
    'JPEG',
    'Visible 2 µm scale bar in source annotation · no machine-readable calibration embedded',
    'https://commons.wikimedia.org/wiki/File:Staphylococcus_aureus_01.jpg',
    {
      path: 'examples/real/staph-aureus-sem.jpg',
      sizeBytes: 1_272_863,
      sha256: 'b51027770e00eb1065bd6e0c83e56265181b28559aee0e6d3ee04778514d8032',
      url: 'https://upload.wikimedia.org/wikipedia/commons/5/57/Staphylococcus_aureus_01.jpg',
      mediaType: 'image/jpeg',
      delivery: 'bundled',
    },
    undefined,
    'CDC / Janice Carr and Matthew J. Arduino, PHIL 6486; public-domain original JPEG opened without resampling or GSF conversion.',
    ['real-data', 'SEM', 'bacteria', 'JPEG', 'threshold', 'connected-components', 'particles'],
    [
      'Open an original JPEG through the scientific codec adapter',
      'Review a bright-object segmentation starting point on clustered cocci',
      'Treat the 2 µm scale bar and instrument legend as source annotation, not measured pixels',
    ],
    [
      workflow(
        'real.staph.components',
        'Count bright cocci',
        'builtin.real-staph-components',
        'script',
        'A reviewed manual threshold and connected-components result opens with the original JPEG.',
      ),
    ],
    [
      {
        id: 'real.staph.source-dimensions',
        level: 'exact',
        description: 'The original JPEG decodes to 2100 by 1630 pixels.',
        value: '2100x1630',
      },
      {
        id: 'real.staph.analysis-visible',
        level: 'product',
        description: 'The opened workspace includes a committed threshold/components graph.',
        value: true,
      },
    ],
    {
      kind: 'connected-components',
      title: 'Bright-cocci segmentation',
      description:
        'Red-channel intensity > 128 with 8-connected labeling. This is a reviewable starting point, not a Staphylococcus cell census. Touching cocci merge; the 2 µm scale bar and instrument legend are source annotations.',
      component: 0,
      threshold: 128,
      mode: 'greater-than',
      connectivity: 8,
      overlay: 'labels',
    },
    {
      ...BUNDLED_BUDGETS,
      maxFirstUsefulTileMilliseconds: 6_000,
    },
  ),
  bundled(
    'zenodo.leica-branching',
    'Branching cell in a Leica Z stack',
    'Follow a faint branch from the bright center to the edge. This single slice keeps the original 8-bit intensities and pixel spacing.',
    'Light microscopy',
    'Leica',
    'NRRD',
    '240.7356164383562 nm/px · local XY origin',
    'https://zenodo.org/records/6606445',
    {
      path: 'examples/real/leica-branching.nrrd',
      sizeBytes: 262462,
      sha256: 'd5f113a504c3becf25c7b6a3964bf4eb97b828197fbca5e969829dc88740c8be',
      mediaType: 'application/octet-stream',
      delivery: 'bundled',
    },
    {
      path: 'examples/real/leica-branching.png',
      sizeBytes: 71316,
      sha256: 'f45651402188b7a46f0108cdefd30e27942647255fdf4862e4997e1d3f506cc5',
      mediaType: 'image/png',
      delivery: 'bundled',
    },
    'Peter Zentis, University of Cologne. Leica lif-file which does not open well with bioformats. Zenodo, doi:10.5281/zenodo.6606445. Extracted one channel and Z plane as NRRD with a grayscale PNG preview.',
    ['real-data', 'Leica', 'LIF', 'microscopy', 'NRRD', 'calibration', 'inspection'],
    [
      'Follow a branch at native resolution',
      'Compare adjacent intensities with the reference values',
    ],
    [
      workflow(
        'real.leica.inspect',
        'Inspect calibrated intensities',
        'builtin.leica-inspection',
        'script',
        'Start at pixel (256, 256) and move right. The four values are 85, 57, 98 and 117.',
      ),
    ],
    [
      {
        id: 'real.leica.center',
        level: 'exact',
        description: 'Four consecutive samples from (256, 256) in the unscaled plane.',
        value: '85,57,98,117',
      },
    ],
    undefined,
    BUNDLED_BUDGETS,
    {
      id: 'CC-BY-4.0',
      name: 'Creative Commons Attribution 4.0 International',
      url: 'https://creativecommons.org/licenses/by/4.0/',
      attribution: 'Peter Zentis, University of Cologne',
      redistribution: 'approved',
      verifiedAt: '2026-12-17',
    },
  ),
  bundled(
    'zenodo.hela-z',
    'HeLa cell section topography',
    'Measure the height range across this 25 × 25 µm scan. In Analysis, open the AFM/SPM surface workspace and set Correction to None. Plan and run the whole plane. Rz is 1.416e-7 m (141.6 nm).',
    's-SNOM topography',
    'attocube Systems GmbH',
    'GSF',
    '83.3333333333 nm/px · height in metres',
    'https://zenodo.org/records/15789575',
    {
      path: 'examples/real/hela-z.gsf',
      sizeBytes: 360_324,
      sha256: '78606caae4d42d2d9cdb00ff7f84251f5f6f9b8cabc0851354dcb9028a2968a8',
      mediaType: 'application/octet-stream',
      delivery: 'bundled',
    },
    {
      path: 'examples/real/hela-z.png',
      sizeBytes: 32_369,
      sha256: '0f72ec2848d53ed2bc06764d7a798e0de6df53f9080fef9cd3f302eeec888d20',
      mediaType: 'image/png',
      delivery: 'bundled',
    },
    'Florina Marxer, Carlos Sanchez-Cano, Marta Gallego, Tomasz Wrobel, Wolfgang J. Parak, Rainer Hillenbrand and Martin Schnell. Zenodo, doi:10.5281/zenodo.15789575. Original Z field with a grayscale preview by Lab.',
    ['real-data', 'HeLa', 'AFM', 'roughness', 'height', 'inspection'],
    [
      'On desktop, point to (144, 81) and (81, 144). The last cursor value is height in metres. The raw heights differ by 7.81 nm.',
      'Compare the RMS deviation Rq (6.230 nm) with the full height range Rz (141.6 nm).',
    ],
    [
      {
        ...workflow(
          'real.hela-z.inspect',
          'Inspect the HeLa height grid',
          'builtin.hela-z-inspection',
          'script',
          'Check the 300 × 300 float32 surface and both axis units before measuring roughness.',
        ),
        expected: HELA_HEIGHT_SPAN,
      },
    ],
    HELA_HEIGHT_SPAN,
    undefined,
    BUNDLED_BUDGETS,
    {
      id: 'CC-BY-4.0',
      name: 'Creative Commons Attribution 4.0 International',
      url: 'https://creativecommons.org/licenses/by/4.0/',
      attribution: 'Florina Marxer and coauthors',
      redistribution: 'approved',
      verifiedAt: '2026-12-20',
    },
  ),
  bundled(
    'cdc.ecoli-sem-jpeg',
    'E. coli colony (original JPEG)',
    'The exact public-domain 700 by 475 CDC SEM JPEG, opened directly through the scientific codec adapter with no format conversion.',
    'SEM (real)',
    'CDC Public Health Image Library · Janice Haney Carr',
    'JPEG',
    'Scale bar visible in source · no machine-readable calibration embedded',
    'https://commons.wikimedia.org/wiki/File:Scanning_electron_micrograph_of_an_E._coli_colony.jpg',
    {
      path: 'examples/real/e-coli-sem.jpg',
      sizeBytes: 64_119,
      sha256: 'b9eec4fab4fd1bf3dbae6d69f9a23f1eb3db59876184e1e7c972b4c6b2314114',
      mediaType: 'image/jpeg',
      delivery: 'bundled',
    },
    undefined,
    'CDC / Janice Haney Carr, PHIL 10071; public-domain original JPEG opened without resampling or scientific-format conversion.',
    ['real-data', 'SEM', 'bacteria', 'JPEG', 'inspection', 'original-file'],
    [
      'Open the exact source JPEG offline',
      'Inspect authentic acquisition annotations',
      'Keep visible scale-bar annotation separate from machine-readable calibration',
    ],
    [
      workflow(
        'real.ecoli.jpeg.inspect',
        'Inspect original JPEG',
        'builtin.original-jpeg-inspection',
        'script',
        'The generic ROI-first workflow keeps the original JPEG unchanged and makes no calibration claim.',
      ),
    ],
    [
      {
        id: 'real.ecoli.jpeg.source-dimensions',
        level: 'exact',
        description: 'The original JPEG decodes to 700 by 475 pixels.',
        value: '700x475',
      },
    ],
  ),
  bundled(
    'nih.hela-cells-3709',
    'Dividing HeLa cells (real EM)',
    'An NIH electron micrograph showing dividing HeLa cells and dense surface ultrastructure, opened as a bounded 1024-pixel grayscale GSF derivative.',
    'Electron microscopy (real)',
    'National Institutes of Health',
    'GSF',
    'No machine-readable calibration embedded · measurements remain in pixels',
    'https://commons.wikimedia.org/wiki/File:HeLa_Cells_Image_3709-PH.jpg',
    {
      path: 'examples/real/hela-cells-3709.gsf',
      sizeBytes: 3_408_144,
      sha256: 'b906ea4fed0f24d9108d67e562dfeebdb7ce1911784d4dcfc860c4689c97f881',
      mediaType: 'application/octet-stream',
      delivery: 'bundled',
    },
    {
      path: 'examples/real/hela-cells-3709.jpg',
      sizeBytes: 355_974,
      sha256: '34d089ecae1e7a7e9afc3b128f4a5f827864945ea1f06f2da8744b05e5af9899',
      mediaType: 'image/jpeg',
      delivery: 'bundled',
    },
    'National Institutes of Health, image 3709-PH; public-domain source image. The GSF file is a Lanczos-resampled 1024 by 832 grayscale intensity derivative.',
    ['real-data', 'electron-microscopy', 'HeLa', 'cell-division', 'inspection'],
    [
      'Navigate a high-resolution real micrograph',
      'Inspect intensity and acquisition metadata boundaries',
      'Create a region before quantitative comparison',
    ],
    [
      workflow(
        'real.hela.inspect',
        'Inspect real micrograph',
        'builtin.real-image-inspection',
        'script',
        'The workflow keeps the opened derivative unchanged and prepares ROI-based inspection.',
      ),
    ],
    [
      {
        id: 'real.hela.source-dimensions',
        level: 'exact',
        description: 'The bounded scientific derivative decodes to 1024 by 832 pixels.',
        value: '1024x832',
      },
    ],
  ),
  bundled(
    'nih.hela-cells-3709-jpeg',
    'Dividing HeLa cells (original JPEG)',
    'The exact public-domain 3260 by 2646 NIH electron micrograph, opened directly as its original JPEG alongside the faster bounded GSF derivative.',
    'Electron microscopy (real)',
    'National Institutes of Health',
    'JPEG',
    'No machine-readable calibration embedded · measurements remain in pixels',
    'https://commons.wikimedia.org/wiki/File:HeLa_Cells_Image_3709-PH.jpg',
    {
      path: 'examples/real/hela-cells-3709.jpg',
      sizeBytes: 355_974,
      sha256: '34d089ecae1e7a7e9afc3b128f4a5f827864945ea1f06f2da8744b05e5af9899',
      mediaType: 'image/jpeg',
      delivery: 'bundled',
    },
    undefined,
    'National Institutes of Health, image 3709-PH; public-domain original JPEG opened without resampling or scientific-format conversion.',
    ['real-data', 'electron-microscopy', 'HeLa', 'cell-division', 'JPEG', 'original-file'],
    [
      'Open the exact full-resolution source JPEG offline',
      'Compare the original file with the bounded GSF derivative',
      'Create a region before quantitative comparison',
    ],
    [
      workflow(
        'real.hela.jpeg.inspect',
        'Inspect original JPEG',
        'builtin.hela-jpeg-inspection',
        'script',
        'The generic ROI-first workflow keeps the original JPEG unchanged and makes no calibration claim.',
      ),
    ],
    [
      {
        id: 'real.hela.jpeg.source-dimensions',
        level: 'exact',
        description: 'The original JPEG decodes to 3260 by 2646 pixels.',
        value: '3260x2646',
      },
    ],
    undefined,
    {
      ...BUNDLED_BUDGETS,
      maxFirstUsefulTileMilliseconds: 15_000,
    },
  ),
  bundled(
    'nci.hhv6-em',
    'HHV-6 virions (real TEM)',
    'An NCI transmission electron micrograph with mature HHV-6 virions and a labeled structural inset, opened as a bounded 1024-pixel grayscale GSF derivative.',
    'TEM (real)',
    'NCI Laboratory of Tumor Cell Biology · Bernard Kramarsky',
    'GSF',
    'No machine-readable calibration embedded · measurements remain in pixels',
    'https://commons.wikimedia.org/wiki/File:HHV-6_-_EM.jpg',
    {
      path: 'examples/real/hhv6-em.gsf',
      sizeBytes: 2_826_476,
      sha256: 'a0fea0629ada12c9022130f5e992c63066938bd38eee854ce2b6006c353c539f',
      mediaType: 'application/octet-stream',
      delivery: 'bundled',
    },
    {
      path: 'examples/real/hhv6-em.jpg',
      sizeBytes: 1_674_628,
      sha256: 'df420ed4c3428c9ae3610fd569331253d7493d97553b5de6fd1a0aa9c10d909e',
      mediaType: 'image/jpeg',
      delivery: 'bundled',
    },
    'Bernard Kramarsky / NCI Laboratory of Tumor Cell Biology, image 2257; public-domain source image. The GSF file is a Lanczos-resampled 1024 by 690 grayscale intensity derivative.',
    ['real-data', 'TEM', 'virus', 'HHV-6', 'histogram'],
    [
      'Inspect authentic TEM contrast',
      'Compare dense virion cores with the bright background',
      'Treat the labeled inset as source annotation rather than measured pixels',
    ],
    [
      workflow(
        'real.hhv6.histogram',
        'Inspect intensity distribution',
        'builtin.real-hhv6-histogram',
        'script',
        'A bounded 64-bin intensity histogram opens with the source.',
      ),
    ],
    [
      {
        id: 'real.hhv6.source-dimensions',
        level: 'exact',
        description: 'The bounded scientific derivative decodes to 1024 by 690 pixels.',
        value: '1024x690',
      },
      {
        id: 'real.hhv6.histogram-samples',
        level: 'exact',
        description: 'The whole-plane histogram covers every decoded pixel.',
        value: 706_560,
      },
    ],
    {
      kind: 'histogram',
      title: 'Whole-plane intensity histogram',
      description:
        'A bounded 64-bin histogram is computed over the first component and shown in Results.',
      component: 0,
    },
  ),
  external(
    'nist.sem-detection-limits',
    'candidate',
    'external',
    'NIST SEM detection limits',
    'Noisy and low-contrast simulated SEM collections with reference masks and metrics.',
    'SEM',
    'ZIP · PNG · CSV',
    'large',
    'https://doi.org/10.18434/mds2-3838',
    [
      {
        path: 'mask_sets.zip',
        sha256: '5925dc95478e2cfc3c9ec54bfef888c7596db35fdf41bb929d6b96b8562ab562',
        mediaType: 'application/zip',
        delivery: 'download',
      },
    ],
    'NIST publishes a SHA-256, but exact bytes, immutable file URL, selected members, and a product redistribution decision remain pending.',
    ['SEM', 'noise', 'contrast', 'ground-truth'],
  ),
  external(
    'zenodo.indentation-masks',
    'candidate',
    'external',
    'SEM indentation marks',
    '1,120 SEM images and ground-truth masks for indentation segmentation.',
    'SEM',
    'TAR.GZ · PNG',
    'very-large',
    'https://doi.org/10.5281/zenodo.7639190',
    [
      {
        path: 'masks.tar.gz',
        sizeBytes: 7_588_350,
        sourceChecksum: 'md5:047f601bdd2b5526fa8c50ea1b4c5f52',
        url: 'https://zenodo.org/api/records/7639190/files/masks.tar.gz/content',
        mediaType: 'application/gzip',
        delivery: 'download',
      },
    ],
    'The record is CC BY 4.0, but Zenodo exposes MD5 only; a representative image/mask pair and SHA-256 are not yet pinned.',
    ['SEM', 'indentation', 'segmentation', 'mask'],
    {
      id: 'CC-BY-4.0',
      name: 'Creative Commons Attribution 4.0 International',
      url: 'https://creativecommons.org/licenses/by/4.0/',
      attribution: 'R. Hadian et al., Indention mark segmentation data, Zenodo 7639190.',
      citation: 'https://doi.org/10.5281/zenodo.7639190',
      redistribution: 'review-required',
      verifiedAt: CORPUS_VERIFICATION_DATE,
    },
  ),
  external(
    'zenodo.tem-cobalt-segmentation',
    'candidate',
    'external',
    'Cobalt-oxide TEM nanoparticles',
    'TEM images and deep-learning segmentation results with 67–86 pm pixel sizes.',
    'TEM',
    'ZIP · image labels',
    'large',
    'https://doi.org/10.5281/zenodo.14927582',
    [
      {
        path: 'Segmented_images.zip',
        sourceChecksum: 'md5:63edc9b44264f8a1397bff806d58eade',
        mediaType: 'application/zip',
        delivery: 'download',
      },
    ],
    'The record has relevant labels, but exact bytes, SHA-256, selected members, and data-specific redistribution review are pending.',
    ['TEM', 'nanoparticles', 'segmentation'],
  ),
  external(
    'zenodo.tio2-particle-masks',
    'candidate',
    'external',
    'Agglomerated TiO2 particles',
    'Electron micrographs, segmentation masks, and particle occlusion classes.',
    'Electron microscopy',
    'ZIP',
    'large',
    'https://doi.org/10.5281/zenodo.4563942',
    [
      {
        path: 'Datasets.zip',
        sourceChecksum: 'md5:e013c146fb7a6904d04b1ecaa47e008a',
        mediaType: 'application/zip',
        delivery: 'download',
      },
    ],
    'A representative image/mask pair, SHA-256, exact bytes, and data license still need verification.',
    ['particles', 'agglomeration', 'mask', 'materials'],
  ),
  external(
    'gwyddion.chip-afm',
    'candidate',
    'external',
    'Gwyddion microchip surface',
    'A compact real GSF surface suitable for metadata, leveling, and roughness workflows.',
    'AFM/SPM',
    'GSF',
    'small',
    'https://gwyddion.net/download.php',
    [
      {
        path: 'chip.gsf',
        sizeBytes: 360_120,
        url: 'https://gwyddion.net/download/data-samples/gsf/chip.gsf',
        mediaType: 'application/octet-stream',
        delivery: 'download',
      },
    ],
    'The exact file and bytes are known, but no data-specific license statement or SHA-256 has been verified.',
    ['AFM', 'GSF', 'surface', 'roughness'],
  ),
  external(
    'empiar.cryo-fib-sem-10870',
    'scheduled',
    'external',
    'Cryo-FIB-SEM Chlamydomonas stack',
    'Thirty-seven 6144 × 4096 TIFF frames with 3.4 nm pixel spacing.',
    'FIB-SEM',
    'TIFF stack',
    'very-large',
    'https://www.ebi.ac.uk/empiar/EMPIAR-10870/',
    [{ path: 'data/*.tif', mediaType: 'image/tiff', delivery: 'download' }],
    'The entry metadata is verified, but an exact small slice subset, file hashes, and normal-CI hosting decision are pending.',
    ['FIB-SEM', 'volume', 'stack', 'registration'],
  ),
  external(
    'empiar.pollen-multimodal-10903',
    'scheduled',
    'external',
    'Pollen HRTEM and FIB-SEM',
    'A multimodal entry with sixteen 2048² HRTEM fields and three calibrated FIB-SEM stacks.',
    'HRTEM · FIB-SEM',
    'TIFF',
    'very-large',
    'https://www.ebi.ac.uk/empiar/EMPIAR-10903/',
    [
      { path: 'data/HRTEM/*.tif', mediaType: 'image/tiff', delivery: 'download' },
      { path: 'data/FIB-SEM/**', mediaType: 'image/tiff', delivery: 'download' },
    ],
    'The entry is scientifically relevant, but exact selected files, hashes, and a bounded hosted subset remain pending.',
    ['HRTEM', 'FFT', 'FIB-SEM', 'volume'],
  ),
  external(
    'openslide.cmu1-aperio',
    'scheduled',
    'external',
    'Aperio CMU-1 whole slide',
    'A CC0 Aperio pyramid used by OpenSlide, suitable for bounded range and multiresolution tests.',
    'Whole-slide pathology',
    'Aperio SVS',
    'large',
    'https://openslide.org/',
    [
      {
        path: 'Aperio/CMU-1.svs',
        sizeBytes: 177_552_579,
        sha256: '00a3d54482cd707abf254fe69dccc8d06b8ff757a1663f1290c23418c480eb30',
        url: 'https://openslide.cs.cmu.edu/download/openslide-testdata/Aperio/CMU-1.svs',
        mediaType: 'image/tiff',
        delivery: 'range',
      },
    ],
    'File identity and CC0 status are verified; scheduled range/CORS qualification and project-controlled immutable hosting remain required.',
    ['Aperio', 'SVS', 'pyramid', 'range'],
    {
      id: 'CC0-1.0',
      name: 'CC0 1.0 Universal',
      url: 'https://creativecommons.org/publicdomain/zero/1.0/',
      attribution: 'OpenSlide test data contributors, CMU-1.svs.',
      redistribution: 'approved',
      verifiedAt: CORPUS_VERIFICATION_DATE,
    },
  ),
  external(
    'future.dm4-4dstem',
    'excluded',
    'external',
    'DM4 / 4D-STEM future coverage',
    'Reserved capability target; no exact redistributable representative record met the corpus gate.',
    '4D-STEM',
    'DM4',
    'very-large',
    'https://www.ebi.ac.uk/empiar/',
    [{ path: 'not-selected', mediaType: 'application/octet-stream', delivery: 'download' }],
    'Excluded until the upstream PureJsImage support boundary and a licensed exact scenario are both defined.',
    ['DM4', '4D-STEM', 'future'],
  ),
]

export const corpusManifest: CorpusManifestV1 = normalizeCorpusManifest({
  schemaVersion: CORPUS_SCHEMA_VERSION,
  generatedAt: '2027-01-01',
  scenarios,
})

export function enabledExampleScenarios(): readonly ExampleScenarioV1[] {
  return corpusManifest.scenarios.filter(({ status }) => status === 'enabled')
}

export function researchExampleScenarios(): readonly ExampleScenarioV1[] {
  return corpusManifest.scenarios.filter(
    ({ status }) => status !== 'enabled' && status !== 'disabled',
  )
}

export interface GeneratedFixtureResolutionV1 {
  readonly scenarioId: string
  readonly generatorId: string
  readonly requiresNetwork: false
  readonly locator: Readonly<{ kind: 'sample'; sampleId: string }>
}

export interface BundledFixtureResolutionV1 {
  readonly scenarioId: string
  readonly requiresNetwork: false
  readonly locator: Readonly<{
    kind: 'bundled'
    path: string
    name: string
    size: number
    sha256: string
    mediaType: string
  }>
}

export type ExampleFixtureResolutionV1 = GeneratedFixtureResolutionV1 | BundledFixtureResolutionV1

export function resolveExampleFixture(scenarioId: string): ExampleFixtureResolutionV1 {
  const scenario = corpusManifest.scenarios.find(({ id }) => id === scenarioId)
  if (scenario === undefined) throw new Error(`Unknown corpus scenario: ${scenarioId}.`)
  if (scenario.status !== 'enabled')
    throw new Error(`Corpus scenario ${scenarioId} is not an enabled fixture.`)
  if (scenario.source.kind === 'generated') {
    return {
      scenarioId,
      generatorId: scenario.source.generatorId,
      requiresNetwork: false,
      locator: { kind: 'sample', sampleId: scenario.source.generatorId },
    }
  }
  if (scenario.source.kind === 'bundled') {
    const file = scenario.source.files[0]
    if (file === undefined || file.sizeBytes === undefined || file.sha256 === undefined)
      throw new Error(`Bundled corpus scenario ${scenarioId} has no exact primary file.`)
    return {
      scenarioId,
      requiresNetwork: false,
      locator: {
        kind: 'bundled',
        path: file.path,
        name: file.path.split('/').at(-1) ?? file.path,
        size: file.sizeBytes,
        sha256: file.sha256,
        mediaType: file.mediaType,
      },
    }
  }
  throw new Error(`Corpus scenario ${scenarioId} is not an offline fixture.`)
}

export function resolveGeneratedFixture(scenarioId: string): GeneratedFixtureResolutionV1 {
  const scenario = corpusManifest.scenarios.find(({ id }) => id === scenarioId)
  if (scenario === undefined) throw new Error(`Unknown corpus scenario: ${scenarioId}.`)
  if (scenario.status !== 'enabled' || scenario.source.kind !== 'generated')
    throw new Error(`Corpus scenario ${scenarioId} is not an enabled generated fixture.`)
  return {
    scenarioId,
    generatorId: scenario.source.generatorId,
    requiresNetwork: false,
    locator: { kind: 'sample', sampleId: scenario.source.generatorId },
  }
}

export interface GeneratedCorpusDescriptor {
  readonly id: typeof GENERATED_CORPUS_ID
  readonly tier: 'generated'
  readonly requiresNetwork: false
}

export function generatedCorpusDescriptor(): GeneratedCorpusDescriptor {
  return { id: GENERATED_CORPUS_ID, tier: 'generated', requiresNetwork: false }
}
