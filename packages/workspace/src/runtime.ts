import type { AnalysisSemanticIdentity } from 'purejsimage/analysis'

import type {
  WorkspaceDatasetReference,
  WorkspaceSelection,
  WorkspaceSnapshot,
  WorkspaceSourceReference,
} from './model.js'
import { sourceLocatorRequiresRebind } from './model.js'
import { deterministicJson } from './serialization.js'
import { semanticIdentityEqual } from './validation.js'

export type SourceIdentityDecision =
  | Readonly<{ kind: 'match' }>
  | Readonly<{
      /** The same file, read by another version of the same reader. */
      kind: 'reader-updated'
      expected: AnalysisSemanticIdentity
      actual: AnalysisSemanticIdentity
      message: string
    }>
  | Readonly<{
      kind: 'mismatch'
      expected: AnalysisSemanticIdentity
      actual: AnalysisSemanticIdentity
      message: string
    }>

/** Compare the identity saved with a project with the identity of the opened source. */
export function sourceIdentityDecision(
  expected: AnalysisSemanticIdentity,
  actual: AnalysisSemanticIdentity,
): SourceIdentityDecision {
  if (semanticIdentityEqual(expected, actual)) return { kind: 'match' }
  if (
    expected.kind === 'scientific-dataset' &&
    actual.kind === 'scientific-dataset' &&
    expected.reader.id === actual.reader.id &&
    semanticIdentityEqual({ ...expected, reader: actual.reader }, actual)
  )
    return {
      kind: 'reader-updated',
      expected,
      actual,
      message: `This project was saved with version ${expected.reader.version} of the reader ${expected.reader.id}. Version ${actual.reader.version} reads the file now. Results are calculated again. Regions keep their pixel positions, so check them against the image.`,
    }
  return {
    kind: 'mismatch',
    expected,
    actual,
    message: 'The selected source does not match the identity saved with this project.',
  }
}

export interface WorkspaceRuntimePort {
  materialize(
    source: WorkspaceSourceReference,
    dataset: WorkspaceDatasetReference,
    selection: WorkspaceSelection,
    signal: AbortSignal,
  ): Promise<AnalysisSemanticIdentity>
  releaseSource(sourceId: WorkspaceSourceReference['id']): Promise<void>
  cancelObsoleteAnalysis(reason: string): Promise<void>
}

export interface WorkspaceRuntimeReconciliation {
  readonly status: 'ready' | 'needs-rebind' | 'identity-mismatch' | 'no-active-dataset'
  readonly identity?: SourceIdentityDecision
  readonly source?: WorkspaceSourceReference
}

export class WorkspaceRuntimeReconciler {
  #controller: AbortController | undefined

  constructor(readonly port: WorkspaceRuntimePort) {}

  /** `signal` stops reading the source. Another call stops it as well. */
  async reconcile(
    previous: WorkspaceSnapshot | undefined,
    current: WorkspaceSnapshot,
    signal?: AbortSignal,
  ): Promise<WorkspaceRuntimeReconciliation> {
    this.#controller?.abort(new DOMException('Superseded workspace revision', 'AbortError'))
    const controller = new AbortController()
    this.#controller = controller
    const previousGraph =
      previous === undefined ? undefined : deterministicJson(previous.analysis.graph)
    const currentGraph = deterministicJson(current.analysis.graph)
    if (previousGraph !== undefined && previousGraph !== currentGraph) {
      await this.port.cancelObsoleteAnalysis('The semantic analysis graph changed.')
    }
    if (previous !== undefined) {
      const currentSourceIds = new Set(current.sources.map(({ id }) => id))
      for (const source of previous.sources) {
        if (!currentSourceIds.has(source.id)) await this.port.releaseSource(source.id)
      }
    }
    if (current.active === undefined) return { status: 'no-active-dataset' }
    const source = current.sources.find(({ id }) => id === current.active?.sourceId)
    const dataset = current.datasets.find(({ id }) => id === current.active?.datasetReferenceId)
    if (source === undefined || dataset === undefined) return { status: 'no-active-dataset' }
    if (sourceLocatorRequiresRebind(source.locator) && !source.bound) {
      return { status: 'needs-rebind', source }
    }
    const actual = await this.port.materialize(
      source,
      dataset,
      current.active,
      signal === undefined ? controller.signal : AbortSignal.any([controller.signal, signal]),
    )
    const identity = sourceIdentityDecision(source.identity, actual)
    return {
      status: identity.kind === 'mismatch' ? 'identity-mismatch' : 'ready',
      source,
      identity,
    }
  }

  cancel(): void {
    this.#controller?.abort(new DOMException('Runtime reconciliation cancelled', 'AbortError'))
    this.#controller = undefined
  }
}
