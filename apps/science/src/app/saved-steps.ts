import type {
  AnalysisDryRunResponse,
  OpenedDatasetDescriptor,
  RpcJsonObject,
} from '@pji-workbench/contracts'
import { isRecord } from '@pji-workbench/contracts'
import {
  connectedRegionRule,
  foundObjectsNote,
  operationTitle,
} from '@pji-workbench/domain-science'
import type { WorkspaceMutation, WorkspaceSnapshot } from '@pji-workbench/workspace'
import type { ViewportRoi } from '../ScientificViewport.js'
import { matchesRoiPlane, wholePlaneRoi } from './plane-regions.js'

type AnalysisGraph = WorkspaceSnapshot['analysis']['graph']

const REGION = 'purejsimage.roi'
const regionInput = (graph: AnalysisGraph) =>
  graph.inputs.find(({ valueType }) => valueType.id === REGION)

/**
 * New steps of the project, with a copy of the region that they read. Without it a saved project
 * cannot run them again. A later change of the region does not change a result.
 */
export function stepsMutations(
  graph: AnalysisGraph,
  roi: ViewportRoi | undefined,
): readonly WorkspaceMutation[] {
  const input = regionInput(graph)
  const steps = { kind: 'analysis.set-graph', graph } as const
  if (input === undefined || roi === undefined) return [steps]
  const binding = {
    input: input.name,
    valueType: input.valueType,
    identity: {
      kind: 'application-defined',
      namespace: 'pji-workbench.analysis-region',
      value: roi.id,
    },
    value: { kind: 'inline-json', value: roi as unknown as RpcJsonObject },
  } as const
  return [{ kind: 'analysis.set-binding', input, binding }, steps]
}

/** How the steps of a project that is opened again went. */
export type SavedSteps = Readonly<{ ran: true }> | Readonly<{ ran: false; text: string }>

/** The saved region, the whole image, or nothing when the steps read none. */
export function savedRegion(
  { active, analysis }: WorkspaceSnapshot,
  dataset: OpenedDatasetDescriptor,
): ViewportRoi | undefined {
  const input = regionInput(analysis.graph)
  if (input === undefined) return undefined
  const value: unknown = analysis.bindings.find((binding) => binding.input === input.name)?.value
  // The Worker checks the region before it reads a sample.
  if (isRecord(value) && value['kind'] === 'inline-json') return value['value'] as ViewportRoi
  const selection = active?.plane ?? dataset.selection
  // Projects from before had only the steps. With a region on the image nobody knows what they read.
  if (analysis.roiSet.rois.some((roi) => matchesRoiPlane(roi, selection)))
    throw new Error('The project does not say if they read the whole image or a region.')
  return wholePlaneRoi(dataset, selection)
}

const MOST_NAMES = 3

/** Names the steps and says why there is no result. */
export function stepsNotRun({ nodes }: AnalysisGraph, reason: string): SavedSteps {
  const names = nodes.map(({ label, operation }) => operationTitle(operation.id, label))
  const shown = names.slice(0, MOST_NAMES).join(', ')
  const more = names.length > MOST_NAMES ? ` and ${names.length - MOST_NAMES} more` : ''
  return {
    ran: false,
    text: `The saved steps did not run (${shown}${more}). ${reason} Run them again in the Analysis tab.`,
  }
}

/** The first thing that the Worker found wrong with the steps. */
export function planProblem({ issues }: AnalysisDryRunResponse): string {
  const message = issues[0]?.['message']
  return typeof message === 'string' && message !== ''
    ? message
    : 'They do not fit this image any more.'
}

/** Counted objects lie over the image, as they did when the steps ran first. */
export function overlayOfSteps(
  graph: AnalysisGraph,
): Readonly<{ output: string; tableOutput?: string }> | undefined {
  if (!graph.outputs.some(({ name }) => name === 'labels')) return undefined
  if (foundObjectsNote(graph) !== undefined) return { output: 'labels', tableOutput: 'objects' }
  return connectedRegionRule(graph) === undefined ? undefined : { output: 'labels' }
}
