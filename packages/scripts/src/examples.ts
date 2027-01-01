import {
  type AnalysisScriptDocumentV1,
  type AnalysisScriptTestV1,
  type RecipeDocumentV1,
  recipeContentIntegrity,
  type ScriptCapability,
  scriptContentIntegrity,
} from '@pji-workbench/plugin-sdk'

export interface BuiltInScriptStudioExampleV1 {
  readonly id: string
  readonly title: string
  readonly summary: string
  readonly artifact: AnalysisScriptDocumentV1 | RecipeDocumentV1
  readonly tests: readonly AnalysisScriptTestV1[]
}

async function script(
  id: string,
  title: string,
  description: string,
  source: string,
  fixtureId: string,
  requestedCapabilities: readonly ScriptCapability[],
  expected: AnalysisScriptTestV1['expected'],
): Promise<BuiltInScriptStudioExampleV1> {
  const tests: readonly AnalysisScriptTestV1[] = [
    {
      id: `${id}.generated`,
      title: `${title} generated fixture`,
      fixtureId,
      expected,
    },
  ]
  const content = {
    schemaVersion: 1 as const,
    kind: 'analysis-script' as const,
    id,
    title,
    description,
    language: 'typescript' as const,
    source,
    manifest: {
      scriptApiVersion: 1 as const,
      requestedCapabilities,
      pureJsImageCompatibility: '^4.0.0',
      workbenchCompatibility: '^0.0.0',
      entrypoint: 'main' as const,
      deterministic: true,
    },
    tests,
  }
  return {
    id,
    title,
    summary: description,
    artifact: { ...content, integrity: await scriptContentIntegrity(content) },
    tests,
  }
}

// Each gallery action selects one fixture in Script Studio. Keep the two identities distinct.
function jpegInspection(
  id: string,
  title: string,
  fixtureId: string,
): Promise<BuiltInScriptStudioExampleV1> {
  return script(
    id,
    title,
    'Plans an ROI-first inspection of the active original JPEG without inventing calibration absent from the source file.',
    `import { lab } from '@lab/api'

export async function main() {
  const plan = await lab.analysis.dryRun({ workflow: 'roi-inspection', calibrated: false })
  return { workflow: 'original-jpeg-inspection', calibrated: false, plan }
}

globalThis.__scriptMain = main
`,
    fixtureId,
    ['analysis.dry-run'],
    { workflow: 'original-jpeg-inspection', calibrated: false },
  )
}

function describeDataset(
  id: string,
  title: string,
  description: string,
  fixtureId: string,
  datasetId: string,
  sampleType: string,
  axes: readonly Readonly<{ id: string; length: number; unit?: string }>[],
): Promise<BuiltInScriptStudioExampleV1> {
  return script(
    id,
    title,
    description,
    `import { lab } from '@lab/api'

export async function main() {
  const image = await lab.datasets.describe({ datasetId: '${datasetId}' })
  return { sampleType: image.sampleType, axes: image.axes }
}

globalThis.__scriptMain = main
`,
    fixtureId,
    ['dataset.read-descriptor'],
    { sampleType, axes: axes.map((axis) => ({ ...axis })) },
  )
}

export async function createBuiltInScriptStudioExamples(): Promise<
  readonly BuiltInScriptStudioExampleV1[]
> {
  const recipeContent = {
    schemaVersion: 1 as const,
    kind: 'recipe' as const,
    id: 'builtin.particle-count-recipe',
    version: '1.0.0',
    title: 'Particle count recipe',
    description: 'A declarative threshold, watershed, and particle-measurement graph proposal.',
    operations: [
      {
        actionId: 'analysis.graph.request-execute',
        actionVersion: 1,
        input: {
          graph: {
            schemaVersion: 1,
            preset: 'particle-count',
            steps: ['threshold', 'watershed', 'measure-particles'],
          },
        },
      },
    ],
    requestedCapabilities: ['analysis.execute'] as const,
    compatibility: { pureJsImage: '^4.0.0', workbench: '^0.0.0' },
  }
  const recipe: RecipeDocumentV1 = {
    ...recipeContent,
    integrity: await recipeContentIntegrity(recipeContent),
  }
  const recipeTests: readonly AnalysisScriptTestV1[] = [
    {
      id: 'builtin.particle-count-recipe.generated',
      title: 'Particle graph remains explicit and versioned',
      fixtureId: 'generated.calibrated-particles',
      expected: { operationCount: 1, actionId: 'analysis.graph.request-execute' },
    },
  ]
  return [
    {
      id: recipe.id,
      title: recipe.title,
      summary: recipe.description ?? '',
      artifact: recipe,
      tests: recipeTests,
    },
    await script(
      'builtin.watershed-particles',
      'Watershed particle script',
      'Plans shared segmentation and watershed separation without bypassing execution approval.',
      `import { lab } from '@lab/api'

export async function main() {
  const plan = await lab.analysis.dryRun({
    graph: {
      schemaVersion: 1,
      inputs: [{ name: 'source', valueType: { id: 'purejsimage.scientific.dataset', version: 1 } }],
      nodes: [
        {
          id: 'threshold',
          operation: { id: 'purejsimage.analysis.threshold', version: 1 },
          inputs: [{ port: 'dataset', source: { kind: 'input', input: 'source' } }],
          parameters: { mode: 'greater-than', component: 0, threshold: 128 },
        },
        {
          id: 'watershed',
          operation: { id: 'pji-workbench.materials.segmentation.watershed', version: 1 },
          inputs: [{ port: 'dataset', source: { kind: 'node', nodeId: 'threshold', output: 'dataset' } }],
          parameters: { displayAxes: ['y', 'x'], fixedIndices: [], component: 0, minimumPeakDistance: 3 },
        },
      ],
      outputs: [{ name: 'mask', source: { kind: 'node', nodeId: 'watershed', output: 'dataset' } }],
    },
  })
  return { workflow: 'watershed-particles', planned: true, plan }
}

globalThis.__scriptMain = main
`,
      'generated.touching-particles',
      ['analysis.dry-run'],
      { workflow: 'watershed-particles', planned: true },
    ),
    await script(
      'builtin.fft-radial-profile',
      'FFT radial-profile script',
      'Plans the calibrated FFT workspace and its radial-profile result.',
      `import { lab } from '@lab/api'

export async function main() {
  const plan = await lab.analysis.dryRun({ workflow: 'fft-radial-profile', radialBins: 128, calibrated: true, fixtureId: 'generated.periodic-lattice' })
  return { workflow: 'fft-radial-profile', radialBins: 128, plan }
}

globalThis.__scriptMain = main
`,
      'generated.periodic-lattice',
      ['analysis.dry-run'],
      { workflow: 'fft-radial-profile', radialBins: 128 },
    ),
    await script(
      'builtin.afm-level-roughness',
      'AFM leveling and roughness script',
      'Plans first-order leveling followed by documented Ra, Rq, and Rz measurement.',
      `import { lab } from '@lab/api'

export async function main() {
  const plan = await lab.analysis.dryRun({ workflow: 'afm-level-roughness', correction: 'first-order-plane', metrics: ['Ra', 'Rq', 'Rz'], fixtureId: 'generated.afm-tilted-surface' })
  return { workflow: 'afm-level-roughness', correction: 'first-order-plane', plan }
}

globalThis.__scriptMain = main
`,
      'generated.afm-tilted-surface',
      ['analysis.dry-run'],
      { workflow: 'afm-level-roughness', correction: 'first-order-plane' },
    ),
    await script(
      'builtin.real-ecoli-components',
      'Real E. coli segmentation review',
      'Documents the bounded threshold and connected-components preset applied to the bundled CDC SEM image.',
      `import { lab } from '@lab/api'

export async function main() {
  const plan = await lab.analysis.dryRun({ workflow: 'connected-components', threshold: 46260, mode: 'greater-than', connectivity: 8, component: 0, fixtureId: 'cdc.ecoli-sem' })
  return { workflow: 'real-ecoli-components', threshold: 46260, connectivity: 8, plan }
}

globalThis.__scriptMain = main
`,
      'cdc.ecoli-sem',
      ['analysis.dry-run'],
      { workflow: 'real-ecoli-components', threshold: 46_260, connectivity: 8 },
    ),
    await script(
      'builtin.real-staph-components',
      'Real S. aureus JPEG segmentation review',
      'Documents the bounded threshold and connected-components preset applied to the original CDC Staphylococcus SEM JPEG.',
      `import { lab } from '@lab/api'

export async function main() {
  const plan = await lab.analysis.dryRun({ workflow: 'connected-components', threshold: 128, mode: 'greater-than', connectivity: 8, component: 0, fixtureId: 'cdc.staph-aureus-sem' })
  return { workflow: 'real-staph-components', threshold: 128, connectivity: 8, plan }
}

globalThis.__scriptMain = main
`,
      'cdc.staph-aureus-sem',
      ['analysis.dry-run'],
      { workflow: 'real-staph-components', threshold: 128, connectivity: 8 },
    ),
    await script(
      'builtin.real-image-inspection',
      'Real micrograph inspection',
      'Plans an ROI-first inspection without inventing calibration absent from the source file.',
      `import { lab } from '@lab/api'

export async function main() {
  const plan = await lab.analysis.dryRun({ workflow: 'roi-inspection', calibrated: false, fixtureId: 'nih.hela-cells-3709' })
  return { workflow: 'real-image-inspection', calibrated: false, plan }
}

globalThis.__scriptMain = main
`,
      'nih.hela-cells-3709',
      ['analysis.dry-run'],
      { workflow: 'real-image-inspection', calibrated: false },
    ),
    await script(
      'builtin.leica-inspection',
      'Leica intensity inspection',
      'Inspect the four pixels starting at (256, 256) in the calibrated Leica plane.',
      `import { lab } from '@lab/api'

export async function main() {
  const region = { x: 256, y: 256, width: 4, height: 1 }
  const plan = await lab.analysis.dryRun({ workflow: 'roi-inspection', calibrated: true, fixtureId: 'zenodo.leica-branching', region })
  return { workflow: 'leica-inspection', reference: [85, 57, 98, 117], plan }
}

globalThis.__scriptMain = main
`,
      'zenodo.leica-branching',
      ['analysis.dry-run'],
      { workflow: 'leica-inspection', reference: [85, 57, 98, 117] },
    ),
    await script(
      'builtin.hela-z-inspection',
      'HeLa topography grid',
      'Check the surface dimensions and axis units before measuring raw heights.',
      `import { lab } from '@lab/api'

export async function main() {
  const surface = await lab.datasets.describe({ datasetId: 'surface' })
  return {
    sampleType: surface.sampleType,
    axes: surface.axes,
    samples: surface.axes[0].length * surface.axes[1].length
  }
}

globalThis.__scriptMain = main
`,
      'zenodo.hela-z',
      ['dataset.read-descriptor'],
      {
        sampleType: 'float32',
        axes: [
          { id: 'x', length: 300, unit: 'm' },
          { id: 'y', length: 300, unit: 'm' },
        ],
        samples: 90_000,
      },
    ),
    await jpegInspection(
      'builtin.original-jpeg-inspection',
      'Original JPEG inspection',
      'cdc.ecoli-sem-jpeg',
    ),
    await jpegInspection(
      'builtin.hela-jpeg-inspection',
      'HeLa JPEG inspection',
      'nih.hela-cells-3709-jpeg',
    ),
    await script(
      'builtin.real-hhv6-histogram',
      'Real TEM intensity histogram',
      'Documents the bounded whole-plane histogram applied to the bundled HHV-6 TEM image.',
      `import { lab } from '@lab/api'

export async function main() {
  const plan = await lab.analysis.dryRun({ workflow: 'histogram', bins: 64, component: 0, fixtureId: 'nci.hhv6-em' })
  return { workflow: 'real-hhv6-histogram', bins: 64, component: 0, plan }
}

globalThis.__scriptMain = main
`,
      'nci.hhv6-em',
      ['analysis.dry-run'],
      { workflow: 'real-hhv6-histogram', bins: 64, component: 0 },
    ),
    await script(
      'builtin.stack-mean-projection',
      'Stack mean-projection script',
      'Plans a mean projection along the generated eight-plane drifting stack.',
      `import { lab } from '@lab/api'

export async function main() {
  const plan = await lab.analysis.dryRun({ workflow: 'stack-mean-projection', mode: 'mean', fixtureId: 'generated.drifting-stack' })
  return { workflow: 'stack-mean-projection', frames: 8, plan }
}

globalThis.__scriptMain = main
`,
      'generated.drifting-stack',
      ['analysis.dry-run'],
      { workflow: 'stack-mean-projection', frames: 8 },
    ),
    await script(
      'builtin.batch-measurement',
      'Batch measurement script',
      'Requests a bounded local batch recipe proposal with per-item isolation.',
      `import { lab } from '@lab/api'

export async function main() {
  const proposal = await lab.analysis.requestBatch({ recipeId: 'builtin.particle-count-recipe', concurrency: 2, target: 'selected-local-items', fixtureId: 'generated.batch-particles' })
  return { workflow: 'batch-measurement', concurrency: 2, proposal }
}

globalThis.__scriptMain = main
`,
      'generated.batch-particles',
      ['analysis.execute'],
      { workflow: 'batch-measurement', concurrency: 2 },
    ),
    await describeDataset(
      'builtin.gold-inspection',
      'Gold micrograph check',
      'Check the sample type, axis lengths and unit of the gold micrograph.',
      'sytwu.gold-hrtem',
      'surface',
      'float32',
      [
        { id: 'x', length: 768, unit: 'm' },
        { id: 'y', length: 768, unit: 'm' },
      ],
    ),
    await describeDataset(
      'builtin.grid-inspection',
      'Height grid check',
      'Check the sample type and axis lengths of the height map. It has no lateral unit.',
      'rankl.keysight-grid',
      'height',
      'float64',
      [
        { id: 'x', length: 256 },
        { id: 'y', length: 256 },
      ],
    ),
    await describeDataset(
      'builtin.titan-inspection',
      'Titan cube check',
      'Check the sample type, axis lengths and units of the ALMA cube.',
      'cordiner.titan-ch3cn',
      'hdu-0',
      'float32',
      [
        { id: 'x', length: 51, unit: 'deg' },
        { id: 'y', length: 51, unit: 'deg' },
        { id: 'axis-3', length: 131, unit: 'Hz' },
      ],
    ),
    await describeDataset(
      'builtin.tubulin-inspection',
      'Tubulin stack check',
      'Check the sample type, axis lengths and units of the confocal stack.',
      'morone.tubulin',
      'series-0',
      'uint8',
      [
        { id: 'x', length: 256, unit: 'µm' },
        { id: 'y', length: 256, unit: 'µm' },
        { id: 'z', length: 26, unit: 'µm' },
      ],
    ),
  ]
}
