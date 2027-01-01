import { type DatasetDescriptor, type DisplayMapping, isRecord } from '@pji-workbench/contracts'
import { ANALYSIS_OPERATIONS } from '@pji-workbench/domain-science'
import type { SourceIdentityDecision, WorkspaceSnapshot } from '@pji-workbench/workspace'
import { projectWithTurnedRows } from './saved-rows.js'
import type { SavedSteps } from './saved-steps.js'

type AnalysisGraph = WorkspaceSnapshot['analysis']['graph']
type Rule = Readonly<{ scale: number; offset: number }>

/** What a comparison becomes when larger counts are smaller values. */
const TURNED: Readonly<Record<string, string>> = {
  'greater-than': 'less-than',
  'greater-or-equal': 'less-or-equal',
  'less-than': 'greater-than',
  'less-or-equal': 'greater-or-equal',
}

/** These have no number in the unit of the samples. */
const FREE_OF_VALUES: ReadonlySet<string> = new Set([
  ANALYSIS_OPERATIONS.connectedComponents,
  ANALYSIS_OPERATIONS.statistics,
  ANALYSIS_OPERATIONS.histogram,
  ANALYSIS_OPERATIONS.lineProfile,
])

/**
 * Before version 0.34 the Lab showed the stored counts of a file that has a scale, and a project
 * from that time has its contrast and its threshold in counts. This gives the same project with the
 * same limits in the values of the file, and a text that says so. What has no exact form in values is
 * left out. Undefined when nothing has to change.
 */
export function projectWithValues(
  snapshot: WorkspaceSnapshot,
  opened: DatasetDescriptor,
): Readonly<{ snapshot: WorkspaceSnapshot; text: string }> | undefined {
  const id = snapshot.active?.datasetReferenceId
  const saved = snapshot.datasets.find((dataset) => dataset.id === id)
  if (
    saved === undefined ||
    saved.descriptor.components.some(({ storedCounts }) => storedCounts !== undefined) ||
    opened.components.every(
      ({ storedCounts: rule }) => rule === undefined || (rule.scale === 1 && rule.offset === 0),
    )
  )
    return undefined

  const [first] = opened.components
  const rule = opened.components.every(
    ({ storedCounts }) => JSON.stringify(storedCounts) === JSON.stringify(first?.storedCounts),
  )
    ? first?.storedCounts
    : undefined
  const layer = snapshot.layers.find(({ datasetReferenceId }) => datasetReferenceId === id)
  const mapping = layer && mappingInValues(layer.mapping, rule)
  const { graph } = snapshot.analysis
  const converted = graphInValues(graph, rule)

  const facts = [
    `This project was saved when the Lab showed the stored counts of this file. It shows the values now${first?.unit === undefined ? '' : `, in ${first.unit}`}.`,
  ]
  const changed = [
    ...(layer !== undefined && mapping !== layer.mapping && mapping?.range === 'manual'
      ? ['contrast']
      : []),
    ...(converted !== undefined && converted !== graph ? ['threshold'] : []),
  ]
  if (changed.length > 0)
    facts.push(
      `The saved ${changed.join(' and ')} ${changed.length === 1 ? 'was' : 'were'} converted to values.`,
    )
  if (layer?.mapping.range === 'manual' && mapping?.range === 'auto')
    facts.push('The saved contrast was in counts, so the contrast is automatic now.')
  if (converted === undefined)
    facts.push(
      'The saved analysis has limits in counts, so it was taken out. Run it again. The saved project still has it until you save.',
    )
  // The file gives its values with a negative scale, so what was bright as a count is dark now.
  if (rule !== undefined && rule.scale < 0)
    facts.push('Larger counts are smaller values here, so bright and dark have changed places.')
  return {
    text: facts.join(' '),
    snapshot: {
      ...snapshot,
      // With the new description the project is not converted a second time.
      datasets: snapshot.datasets.map((dataset) =>
        dataset.id === id ? { ...dataset, descriptor: opened } : dataset,
      ),
      layers: snapshot.layers.map((item) =>
        item === layer && mapping !== undefined ? { ...item, mapping } : item,
      ),
      analysis: {
        ...snapshot.analysis,
        graph: converted ?? { schemaVersion: 1, inputs: [], nodes: [], outputs: [] },
      },
    },
  }
}

/** A saved project that fits what the reader gives now, and what was changed for that. */
export interface ProjectReadNow {
  readonly snapshot: WorkspaceSnapshot
  /** Sentences for the person. Empty when everything is as it was saved. */
  readonly changes: readonly string[]
}

export function projectReadNow(
  snapshot: WorkspaceSnapshot,
  opened: DatasetDescriptor,
  identity: SourceIdentityDecision | undefined,
): ProjectReadNow {
  const turned = projectWithTurnedRows(snapshot, opened, identity)
  // Both compare the saved description of the file with the new one, so both get the saved one.
  const inValues = projectWithValues(snapshot, opened)
  const read = inValues?.snapshot ?? snapshot
  const isUpdated = identity?.kind === 'reader-updated'
  return {
    snapshot:
      turned?.hasTurnedRegions !== true
        ? read
        : {
            ...read,
            datasets: turned.snapshot.datasets,
            analysis: { ...read.analysis, roiSet: turned.snapshot.analysis.roiSet },
          },
    changes: [
      ...(isUpdated ? [identity.message] : []),
      ...(turned === undefined ? [] : [turned.text]),
      ...(isUpdated && turned?.hasTurnedRegions !== true && snapshot.analysis.roiSet.rois.length > 0
        ? ['Regions keep their pixel positions, so check them against the image.']
        : []),
      ...(inValues === undefined ? [] : [inValues.text]),
    ],
  }
}

/**
 * What a person must know when a saved project is not read as it was saved. `steps` is missing while
 * they run, and when the project has none.
 */
export function openedAgainNote(
  changes: readonly string[],
  steps?: SavedSteps,
): string | undefined {
  const notes = [
    ...changes,
    ...(steps === undefined
      ? []
      : !steps.ran
        ? [steps.text]
        : changes.length > 0
          ? ['The saved steps ran again.']
          : []),
  ]
  return notes.length === 0 ? undefined : notes.join(' ')
}

function mappingInValues(mapping: DisplayMapping, rule: Rule | undefined): DisplayMapping {
  const { maximum, minimum, range } = mapping
  if (range === 'auto') return mapping
  if (rule === undefined || minimum === undefined || maximum === undefined)
    return { mode: 'linear', range: 'auto' }
  const ends = [minimum, maximum].map((count) => count * rule.scale + rule.offset)
  return { ...mapping, minimum: Math.min(...ends), maximum: Math.max(...ends) }
}

/** The same graph when it has no limit in counts, and undefined when it has one without exact form. */
function graphInValues(graph: AnalysisGraph, rule: Rule | undefined): AnalysisGraph | undefined {
  let changed = false
  const nodes: AnalysisGraph['nodes'][number][] = []
  for (const node of graph.nodes) {
    if (FREE_OF_VALUES.has(node.operation.id)) {
      nodes.push(node)
      continue
    }
    const parameters: unknown = node.parameters
    if (
      rule === undefined ||
      node.operation.id !== ANALYSIS_OPERATIONS.threshold ||
      // A threshold of another result is not in counts of the file.
      node.inputs.some(({ source }) => source.kind !== 'input') ||
      !isRecord(parameters)
    )
      return undefined
    const { component, mode, threshold, ...others } = parameters
    const turned = TURNED[String(mode)]
    if (
      typeof component !== 'number' ||
      typeof mode !== 'string' ||
      typeof threshold !== 'number' ||
      turned === undefined ||
      Object.keys(others).length > 0
    )
      return undefined
    // The Worker makes a value from a count in the same way, so equal counts stay equal.
    nodes.push({
      ...node,
      parameters: {
        mode: rule.scale < 0 ? turned : mode,
        component,
        threshold: threshold * rule.scale + rule.offset,
      },
    })
    changed = true
  }
  return changed ? { ...graph, nodes } : graph
}
