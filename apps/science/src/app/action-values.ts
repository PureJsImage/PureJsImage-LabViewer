import type { ActionAbortSignal, JsonValue } from '@pji-workbench/actions'
import type { AnalysisCatalog, RpcJsonObject } from '@pji-workbench/contracts'
import type { MaterialsPanelState } from '@pji-workbench/domain-science'
import { rpcObject } from '@pji-workbench/workbench-core'
import type { WorkspaceSnapshot, WorkspaceSourceReference } from '@pji-workbench/workspace'
import type { AnalysisGraphOutcome } from './useMeasurements.js'

/** JSON values that actions, scripts and the agent get from the workbench. All are bounded. */
export interface ToolboxOperation {
  readonly id: string
  readonly version: number
  readonly title: string
  readonly inputs: readonly RpcJsonObject[]
  readonly outputs: readonly RpcJsonObject[]
  readonly parameters: RpcJsonObject
}

export function json(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue
}

export function abortSignal(signal: ActionAbortSignal | undefined): AbortSignal | undefined {
  if (
    signal !== undefined &&
    'addEventListener' in signal &&
    typeof (signal as Partial<AbortSignal>).addEventListener === 'function'
  )
    return signal as AbortSignal
  return undefined
}

export function boundedResultSummary(state: MaterialsPanelState): JsonValue {
  const execution = state.execution
  if (execution === undefined)
    return json({ available: false, busy: state.busy, message: state.message ?? 'No result yet.' })
  return json({
    available: true,
    busy: state.busy,
    message: state.message ?? null,
    elapsedMilliseconds: execution.elapsedMilliseconds,
    outputs: execution.outputs.slice(0, 32),
    dryRun:
      state.dryRun === undefined
        ? null
        : {
            valid: state.dryRun.valid,
            issues: state.dryRun.issues.slice(0, 32),
            warnings: state.dryRun.warnings.slice(0, 32),
            plan: state.dryRun.plan,
          },
    table:
      state.table === undefined
        ? null
        : {
            output: state.tableOutput ?? null,
            offset: state.table.offset,
            rowCount: state.table.rowCount,
            totalRows: state.table.totalRows,
            columns: state.table.columns.map(({ name, kind, unit }) => ({
              name,
              kind,
              unit: unit ?? null,
            })),
          },
  })
}

export function boundedOutcomeSummary(outcome: AnalysisGraphOutcome): JsonValue {
  return json({
    status: 'completed',
    message: outcome.message,
    elapsedMilliseconds: outcome.execution.elapsedMilliseconds,
    outputs: outcome.execution.outputs.slice(0, 32),
    dryRun: {
      valid: outcome.dryRun.valid,
      warnings: outcome.dryRun.warnings.slice(0, 32),
      plan: outcome.dryRun.plan,
    },
    table:
      outcome.table === undefined
        ? null
        : {
            output: outcome.tableOutput ?? null,
            rowCount: outcome.table.rowCount,
            totalRows: outcome.table.totalRows,
            columns: outcome.table.columns.map(({ name, kind, unit }) => ({
              name,
              kind,
              unit: unit ?? null,
            })),
          },
  })
}

export function particleCountFromSummary(value: JsonValue): number | undefined {
  const table = rpcObject(rpcObject(value)?.['table'])
  const totalRows = table?.['totalRows']
  return typeof totalRows === 'number' && Number.isSafeInteger(totalRows) ? totalRows : undefined
}

export function modelSourceLocator(locator: WorkspaceSourceReference['locator']): JsonValue {
  switch (locator.kind) {
    case 'sample':
      return { kind: locator.kind, sampleId: locator.sampleId }
    case 'bundled':
      return {
        kind: locator.kind,
        name: locator.name,
        size: locator.size,
        mediaType: locator.mediaType,
        sha256: locator.sha256,
      }
    case 'local':
      return {
        kind: locator.kind,
        name: locator.name,
        size: locator.size,
        lastModified: locator.lastModified,
        companionNames: locator.companionNames.slice(0, 32),
      }
    case 'remote': {
      const url = new URL(locator.url)
      return { kind: locator.kind, origin: url.origin, path: url.pathname.slice(0, 1_024) }
    }
    case 'ome-zarr-remote': {
      const url = new URL(locator.url)
      return {
        kind: locator.kind,
        origin: url.origin,
        path: url.pathname.slice(0, 1_024),
        selectedRootMetadataName: locator.selectedRootMetadataName,
      }
    }
    case 'ome-zarr-directory':
      return {
        kind: locator.kind,
        name: locator.name,
        selectedRootMetadataName: locator.selectedRootMetadataName,
      }
    case 'ome-zarr-zip':
      return {
        kind: locator.kind,
        name: locator.name,
        size: locator.size,
        lastModified: locator.lastModified,
      }
  }
}

export function modelDatasetSummary(dataset: WorkspaceSnapshot['datasets'][number]): JsonValue {
  return json({
    id: dataset.id,
    sourceId: dataset.sourceId,
    datasetId: dataset.datasetId,
    name: dataset.descriptor.name ?? dataset.datasetId,
    axes: dataset.descriptor.axes.map(({ id, name, length, unit }) => ({
      id,
      name: name ?? null,
      length,
      unit: unit ?? null,
    })),
    components: dataset.descriptor.components.map(({ id, name }) => ({
      id,
      name: name ?? null,
    })),
    sampleType: dataset.descriptor.sampleType,
    spatialReference: dataset.descriptor.spatialReference ?? null,
  })
}

export function catalogOperation(
  catalog: AnalysisCatalog | undefined,
  operationId: string,
  operationVersion: number,
): ToolboxOperation | undefined {
  const descriptors = catalog?.capabilities['operationDescriptors']
  if (!Array.isArray(descriptors)) return undefined
  for (const candidate of descriptors) {
    const descriptor = rpcObject(candidate)
    if (
      descriptor?.['id'] !== operationId ||
      descriptor['version'] !== operationVersion ||
      typeof descriptor['title'] !== 'string' ||
      !Array.isArray(descriptor['inputs']) ||
      !Array.isArray(descriptor['outputs'])
    )
      continue
    const inputs: RpcJsonObject[] = []
    const outputs: RpcJsonObject[] = []
    for (const input of descriptor['inputs']) {
      const normalized = rpcObject(input)
      if (normalized === undefined) return undefined
      inputs.push(normalized)
    }
    for (const output of descriptor['outputs']) {
      const normalized = rpcObject(output)
      if (normalized === undefined) return undefined
      outputs.push(normalized)
    }
    const parameters = rpcObject(descriptor['parameters'])
    if (parameters === undefined) return undefined
    return {
      id: operationId,
      version: operationVersion,
      title: descriptor['title'],
      inputs,
      outputs,
      parameters,
    }
  }
  return undefined
}

export const ACTIVE_ACTION_SIGNAL: ActionAbortSignal = {
  aborted: false,
  throwIfAborted: () => undefined,
}
