import type {
  AnalysisDryRunResponse,
  AnalysisExecutionResponse,
  AnalysisSeriesExport,
  AnalysisTablePage,
  RpcJsonObject,
} from '@pji-workbench/contracts'
import { formatCount } from '@pji-workbench/contracts'
import type { WorkspaceSnapshot } from '@pji-workbench/workspace'
import type { AnalysisTaskId, ResultSettings } from './analysis-settings.js'
import { resultNumber, resultUnit } from './result-words.js'

export interface MaterialsPanelState {
  readonly busy: boolean
  readonly message?: string
  /** Why there is no result, when a run ended without one. */
  readonly ended?: 'cancelled' | 'failed' | 'refused'
  readonly dryRun?: AnalysisDryRunResponse
  readonly execution?: AnalysisExecutionResponse
  readonly table?: AnalysisTablePage
  readonly tableOutput?: string
  /** The rows of the whole table. A filter shows fewer. */
  readonly tableRows?: number
  /** One of the peaks is the center of the transform, which is no wave. */
  readonly hasCenter?: true
  readonly distribution?: AnalysisSeriesExport
  readonly seriesExports?: readonly Readonly<{
    name: string
    data: AnalysisSeriesExport
  }>[]
  readonly tableOffset: number
  readonly selectedLabel?: number | undefined
  /** Set when the objects are all regions past a threshold, so they are not counted particles. */
  readonly connectedRegions?: Readonly<{ rule: string; note?: string }>
  /** What the counted objects are, and that a person must look at them. */
  readonly objectsNote?: string
  /** The question that the message is about. */
  readonly task?: AnalysisTaskId
  /** The settings that made the result. */
  readonly from?: ResultSettings
  /** The name of the region that was read. */
  readonly region?: string
  /** A result that is not kept as a step of the project. */
  readonly preview?: boolean
  /** What a preview covers. It is here again when the preview is closed. */
  readonly beneath?: MaterialsPanelState
}

function asRecord(value: unknown): RpcJsonObject | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RpcJsonObject)
    : undefined
}

export function analysisPageRows(
  page: AnalysisTablePage,
): readonly Readonly<Record<string, number | boolean | string | null>>[] {
  return Array.from({ length: page.rowCount }, (_value, row) =>
    Object.fromEntries(page.columns.map((column) => [column.name, column.values[row] ?? null])),
  )
}

export function analysisTableCopyText(page: AnalysisTablePage): string {
  const header = page.columns
    .map((column) => (column.unit === undefined ? column.name : `${column.name} (${column.unit})`))
    .join('\t')
  const rows = analysisPageRows(page).map((row) =>
    page.columns.map((column) => String(row[column.name] ?? '')).join('\t'),
  )
  return [header, ...rows].join('\n')
}

/** The center of a transform: the mean of the image, and not a wave in it. */
export function isCenterPeak(row: ReturnType<typeof analysisPageRows>[number]): boolean {
  const { frequencyX, frequencyY, radialFrequency } = row
  return radialFrequency === 0 || (frequencyX === 0 && frequencyY === 0)
}

const MAX_FREQUENCY_PEAK_LABELS = 8

export function frequencyPeakAnnotations(
  page: AnalysisTablePage,
): readonly Readonly<{ x: number; y: number; label: string }>[] {
  const dUnit = page.columns.find(({ name }) => name === 'dSpacing')?.unit
  const frequencyUnit = page.columns.find(({ name }) => name === 'radialFrequency')?.unit
  const annotations: { x: number; y: number; label: string }[] = []
  const labeledKeys = new Set<string>()
  const labeledPoints: { x: number; y: number }[] = []
  for (const row of analysisPageRows(page)) {
    const x = row['x']
    const y = row['y']
    if (typeof x !== 'number' || typeof y !== 'number') continue
    const radial = row['radialFrequency']
    if (isCenterPeak(row)) continue
    const dSpacing = row['dSpacing']
    const key =
      typeof dSpacing === 'number' && Number.isFinite(dSpacing)
        ? `d:${dSpacing.toPrecision(3)}`
        : typeof radial === 'number' && Number.isFinite(radial)
          ? `f:${radial.toPrecision(3)}`
          : `p:${annotations.length}`
    const tooClose = labeledPoints.some((point) => Math.hypot(point.x - x, point.y - y) < 28)
    const label =
      labeledKeys.has(key) || tooClose
        ? ''
        : typeof dSpacing === 'number' && Number.isFinite(dSpacing)
          ? `d=${dSpacing.toPrecision(3)}${dUnit === undefined ? '' : ` ${dUnit}`}`
          : typeof radial === 'number' && Number.isFinite(radial)
            ? `${radial.toPrecision(3)}${frequencyUnit === undefined ? '' : ` ${frequencyUnit}`}`
            : `Peak ${annotations.length + 1}`
    if (label !== '') {
      labeledKeys.add(key)
      labeledPoints.push({ x, y })
    }
    annotations.push({ x, y, label })
    if (annotations.length >= MAX_FREQUENCY_PEAK_LABELS) break
  }
  return annotations
}

function previewScalar(
  preview: RpcJsonObject | undefined,
  name: string,
): Readonly<{ value: number; unit?: string }> | undefined {
  const field = asRecord(preview?.[name])
  const value = field?.['preview']
  if (field === undefined || typeof value !== 'number' || !Number.isFinite(value)) return undefined
  const unit = typeof field['unit'] === 'string' ? field['unit'] : undefined
  return unit === undefined ? { value } : { value, unit }
}

export function roughnessMetrics(
  execution: AnalysisExecutionResponse,
): Readonly<{ ra: number; rq: number; rz: number; unit?: string }> | undefined {
  const output = execution.outputs.find(
    (item) => item.kind === 'result' && item.name === 'roughness',
  )
  if (output?.kind !== 'result') return undefined
  const preview = asRecord(output.summary['preview'])
  const ra = previewScalar(preview, 'Ra')
  const rq = previewScalar(preview, 'Rq')
  const rz = previewScalar(preview, 'Rz')
  if (ra === undefined || rq === undefined || rz === undefined) return undefined
  const metadata = asRecord(output.summary['metadata'])
  const reportedUnit =
    rq.unit ??
    ra.unit ??
    rz.unit ??
    (typeof metadata?.['zUnit'] === 'string' ? metadata['zUnit'] : undefined)
  const unit = resultUnit(reportedUnit)
  return unit === undefined
    ? { ra: ra.value, rq: rq.value, rz: rz.value }
    : { ra: ra.value, rq: rq.value, rz: rz.value, unit }
}

export function formatRoughnessHeadline(execution: AnalysisExecutionResponse): string | undefined {
  const metrics = roughnessMetrics(execution)
  if (metrics === undefined) return undefined
  const { ra, rq, rz, unit } = metrics
  return `Rq ${resultNumber(rq, unit)} · Ra ${resultNumber(ra, unit)} · Rz ${resultNumber(rz, unit)}`
}

export function collectionPreviewRows(
  execution: AnalysisExecutionResponse,
): readonly Readonly<{ label: string; value: number; unit?: string }>[] {
  const result = execution.outputs.find(
    (item) =>
      item.kind === 'result' &&
      (item.name === 'statistics' || item.summary['kind'] === 'collection'),
  )
  if (result?.kind !== 'result') return []
  const preview = asRecord(result.summary['preview'])
  if (preview === undefined) return []
  return Object.entries(preview).flatMap(([label, field]) => {
    const record = asRecord(field)
    const value = record?.['preview']
    if (record === undefined || typeof value !== 'number' || !Number.isFinite(value)) return []
    const unit = typeof record['unit'] === 'string' ? record['unit'] : undefined
    return unit === undefined ? [{ label, value }] : [{ label, value, unit }]
  })
}

/** The time of a run, such as "62 ms" or "1.3 s". */
export function runTime(milliseconds: number): string {
  return milliseconds < 999.5
    ? `${Math.max(1, Math.round(milliseconds))} ms`
    : `${(milliseconds / 1000).toFixed(1)} s`
}

export function analysisResultHeadline(state: MaterialsPanelState): string {
  const execution = state.execution
  if (execution === undefined) return ''
  const table = state.table
  const rows = state.tableRows ?? table?.totalRows ?? 0
  const objectTable = state.tableOutput === undefined || state.tableOutput === 'objects'
  if (table !== undefined && objectTable)
    return state.connectedRegions === undefined
      ? `${formatCount(rows)} ${rows === 1 ? 'object' : 'objects'} found`
      : `${formatCount(rows)} connected ${rows === 1 ? 'region' : 'regions'}`
  if (table !== undefined && state.tableOutput === 'peaks') {
    const peaks = state.hasCenter === true ? rows - 1 : rows
    return `${formatCount(peaks)} ${peaks === 1 ? 'peak' : 'peaks'}`
  }
  if (table !== undefined && state.from?.task === 'stack')
    return `${formatCount(rows)} ${rows === 1 ? 'plane' : 'planes'} ${state.tableOutput === 'drift' ? 'aligned' : 'measured'}`
  const roughness = formatRoughnessHeadline(execution)
  if (roughness !== undefined) return roughness
  if (
    execution.outputs.some(
      (output) => output.kind === 'result' && output.summary['kind'] === 'histogram',
    )
  )
    return 'Histogram'
  const scalars = collectionPreviewRows(execution)
  const mean = scalars.find(({ label }) => label === 'mean')
  if (mean !== undefined) return `Mean ${resultNumber(mean.value, mean.unit)}`
  if (execution.outputs.some(({ name }) => name === 'profile')) return 'Line profile'
  return execution.outputs.every(({ kind }) => kind === 'dataset')
    ? 'New image'
    : `${execution.outputs.length} ${execution.outputs.length === 1 ? 'result' : 'results'}`
}

export function shouldShowResultPreview(
  execution: AnalysisExecutionResponse,
  seriesExports: MaterialsPanelState['seriesExports'],
): boolean {
  const result = execution.outputs.find((output) => output.kind === 'result')
  if (result?.kind !== 'result') return false
  return !seriesExports?.some(({ name }) => name === result.name)
}

export function readablePipeline(graph: WorkspaceSnapshot['analysis']['graph']): readonly Readonly<{
  id: string
  label: string
  version: number
  parameters: unknown
}>[] {
  return graph.nodes.map((node) => ({
    id: node.id,
    label: node.label ?? node.operation.id,
    version: node.operation.version,
    parameters: node.parameters,
  }))
}
