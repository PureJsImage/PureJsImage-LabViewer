import type { ActionAbortSignal, JsonValue } from '@pji-workbench/actions'
import type {
  AnalysisExecutionResponse,
  AnalysisTableFilter,
  AnalysisTablePage,
  AnalysisTableSort,
} from '@pji-workbench/contracts'
import { frequencyPeakAnnotations } from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { rpcObject } from '@pji-workbench/workbench-core'
import type { WorkspaceSnapshot } from '@pji-workbench/workspace'
import { useCallback, useMemo } from 'react'
import { downloadBlob, MAX_EXPORT_BYTES, MAX_EXPORT_ROWS } from '../features/export.js'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import { abortSignal, json } from './action-values.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { Measurements } from './useMeasurements.js'
import type { Messages } from './useMessages.js'
import type { View } from './useView.js'

/** The result table with its pages, sort order and filter, exports, pins and pipeline steps. */
export function useResults({
  client,
  history,
  measurements,
  messages,
  session,
  view,
}: {
  readonly client: ImagingWorkerClient
  readonly history: WorkspaceHistoryControls
  readonly measurements: Measurements
  readonly messages: Messages
  readonly session: AnalysisSession
  readonly view: View
}) {
  const { applyProjectMutation, historyState } = history
  const workspace = historyState.snapshot
  const { loadTablePage } = measurements
  const { appendLog, setError } = messages
  const {
    activeResult,
    analysisState,
    previewResult,
    setAnalysisState,
    setTableFilter,
    setTableSort,
    tableFilter,
    tableSort,
  } = session
  const { opened } = view

  const showTablePage = useCallback(
    async (
      execution: AnalysisExecutionResponse,
      offset: number,
      filter?: AnalysisTableFilter,
      sort?: AnalysisTableSort,
    ) => {
      const id = execution.resultHandleId
      try {
        const table = await loadTablePage(execution, offset, filter, sort)
        if (table === undefined) return
        setAnalysisState((current) =>
          current.execution?.resultHandleId === id
            ? { ...current, table, tableOffset: table.offset }
            : current,
        )
      } catch (error: unknown) {
        if (activeResult.current === id || previewResult.current === id)
          setError(error instanceof Error ? error.message : 'Failed to load the result table.')
      }
    },
    [loadTablePage, activeResult, previewResult, setAnalysisState, setError],
  )

  const changeTablePage = useCallback(
    (offset: number): void => {
      const execution = analysisState.execution
      if (execution === undefined) return
      void showTablePage(execution, offset)
    },
    [analysisState.execution, showTablePage],
  )

  const changeTableSort = useCallback(
    (column: string): void => {
      const execution = analysisState.execution
      if (execution === undefined) return
      const next: AnalysisTableSort =
        tableSort?.column === column && tableSort.direction === 'ascending'
          ? { column, direction: 'descending' }
          : { column, direction: 'ascending' }
      setTableSort(next)
      void showTablePage(execution, 0, tableFilter, next)
    },
    [analysisState.execution, showTablePage, tableFilter, tableSort, setTableSort],
  )

  const changeTableFilter = useCallback(
    (column: string, minimum?: number): void => {
      const execution = analysisState.execution
      if (execution === undefined) return
      const next = minimum === undefined ? undefined : { column, minimum }
      setTableFilter(next)
      void showTablePage(execution, 0, next, tableSort)
    },
    [analysisState.execution, showTablePage, tableSort, setTableFilter],
  )

  const analysisPageRows = useCallback((page: AnalysisTablePage) => {
    return Array.from({ length: page.rowCount }, (_value, row) =>
      Object.fromEntries(page.columns.map((column) => [column.name, column.values[row] ?? null])),
    )
  }, [])

  const frequencyAnnotations = useMemo(() => {
    if (analysisState.tableOutput !== 'peaks' || analysisState.table === undefined) return []
    return frequencyPeakAnnotations(analysisState.table)
  }, [analysisState.table, analysisState.tableOutput])

  const downloadAnalysis = useCallback(
    async (scope: 'selected' | 'all', format: 'csv' | 'json'): Promise<void> => {
      const execution = analysisState.execution
      if (execution === undefined) return
      if (scope === 'all' && (analysisState.table?.totalRows ?? 0) > MAX_EXPORT_ROWS) {
        setError(
          `Export is limited to ${MAX_EXPORT_ROWS.toLocaleString()} rows. Apply a result filter or export the current page.`,
        )
        return
      }
      const parts: string[] = []
      let exportBytes = 0
      let jsonRowCount = 0
      const appendPart = (part: string): boolean => {
        exportBytes += new TextEncoder().encode(part).byteLength
        if (exportBytes > MAX_EXPORT_BYTES) return false
        parts.push(part)
        return true
      }
      if (analysisState.table === undefined || opened === undefined) {
        const resultOutput = execution.outputs.find(({ kind }) => kind === 'result')
        if (opened !== undefined && resultOutput?.kind === 'result') {
          const series = await client.requestAnalysisSeriesExport({
            datasetHandleId: opened.handleId,
            generation: opened.generation,
            resultHandleId: execution.resultHandleId,
            output: resultOutput.name,
            maxRows: MAX_EXPORT_ROWS,
          })
          if (series.truncated) throw new Error('The result exceeds the series export limit.')
          const headers = series.columns.map(({ name, unit }) =>
            unit === undefined ? name : `${name} (${unit})`,
          )
          const rows = Array.from({ length: series.rowCount }, (_value, row) =>
            Object.fromEntries(
              series.columns.map((column, columnIndex) => [
                headers[columnIndex] ?? column.name,
                column.values[row] ?? null,
              ]),
            ),
          )
          if (format === 'csv') {
            appendPart(`${headers.map((header) => JSON.stringify(header)).join(',')}\n`)
            appendPart(
              `${rows
                .map((row) => headers.map((header) => JSON.stringify(row[header] ?? '')).join(','))
                .join('\n')}\n`,
            )
          } else appendPart(JSON.stringify(rows))
        } else appendPart(JSON.stringify(execution.outputs, null, 2))
      } else {
        const headers = analysisState.table.columns.map(({ name }) => name)
        const collect = (page: AnalysisTablePage): void => {
          const pageRows = analysisPageRows(page)
          if (format === 'csv') {
            if (parts.length === 0) appendPart(`${headers.join(',')}\n`)
            appendPart(
              `${pageRows
                .map((row) => headers.map((header) => JSON.stringify(row[header] ?? '')).join(','))
                .join('\n')}\n`,
            )
          } else {
            if (parts.length === 0) appendPart('[')
            for (const row of pageRows) {
              if (!appendPart(`${jsonRowCount === 0 ? '' : ','}${JSON.stringify(row)}`)) break
              jsonRowCount += 1
            }
          }
        }
        if (scope === 'selected') collect(analysisState.table)
        else {
          let offset = 0
          while (offset < analysisState.table.totalRows) {
            const page = await client.requestAnalysisTablePage({
              datasetHandleId: opened.handleId,
              generation: opened.generation,
              resultHandleId: execution.resultHandleId,
              output: analysisState.tableOutput ?? 'objects',
              offset,
              limit: 200,
              ...(tableFilter === undefined ? {} : { filter: tableFilter }),
              ...(tableSort === undefined ? {} : { sort: tableSort }),
            })
            collect(page)
            if (exportBytes > MAX_EXPORT_BYTES) break
            offset += page.rowCount
            if (page.rowCount === 0) break
          }
        }
        if (format === 'json' && exportBytes <= MAX_EXPORT_BYTES) appendPart(']')
      }
      if (exportBytes > MAX_EXPORT_BYTES) {
        setError(
          'Export exceeded the 16 MiB byte limit. Apply a result filter or export the current page.',
        )
        return
      }
      if (
        activeResult.current !== execution.resultHandleId &&
        previewResult.current !== execution.resultHandleId
      )
        return
      const blob = new Blob(parts, {
        type: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json',
      })
      downloadBlob(blob, `purejsimage-analysis.${format}`)
      appendLog(`Exported ${scope} analysis rows as ${format.toUpperCase()}`)
    },
    [
      analysisPageRows,
      analysisState.execution,
      analysisState.table,
      analysisState.tableOutput,
      appendLog,
      client,
      opened,
      tableFilter,
      tableSort,
      activeResult,
      previewResult,
      setError,
    ],
  )

  const pinAnalysisResult = useCallback((): void => {
    const execution = analysisState.execution
    const first = execution?.outputs[0]
    if (execution === undefined || first === undefined) return
    applyProjectMutation({
      kind: 'result.pin',
      result: {
        id: `result-${crypto.randomUUID()}` as WorkspaceSnapshot['pinnedResults'][number]['id'],
        graphOutput: first.name,
        label: `${first.name} result`,
        kind: first.kind,
        summary: {
          outputCount: execution.outputs.length,
          elapsedMilliseconds: execution.elapsedMilliseconds,
          outputs: execution.outputs.map(({ name, kind }) => ({ name, kind })),
        },
        createdAt: new Date().toISOString(),
      },
    })
  }, [analysisState.execution, applyProjectMutation])

  const selectAnalysisLabel = useCallback(
    (selectedLabel?: number): void => {
      setAnalysisState((current) => ({
        ...current,
        ...(selectedLabel === undefined ? { selectedLabel: undefined } : { selectedLabel }),
      }))
    },
    [setAnalysisState],
  )

  const deletePipelineNode = useCallback(
    (nodeId: string): void => {
      const graph = workspace.analysis.graph
      if (
        graph.nodes.some((node) =>
          node.inputs.some(
            (input) => input.source.kind === 'node' && input.source.nodeId === nodeId,
          ),
        )
      ) {
        setError(
          'Delete downstream analysis steps before deleting this step. The graph is unchanged.',
        )
        return
      }
      applyProjectMutation({
        kind: 'analysis.set-graph',
        graph: {
          ...graph,
          nodes: graph.nodes.filter(({ id }) => id !== nodeId),
          outputs: graph.outputs.filter(
            ({ source }) => source.kind !== 'node' || source.nodeId !== nodeId,
          ),
        },
      })
    },
    [applyProjectMutation, workspace.analysis.graph, setError],
  )

  const readResultPage = useCallback(
    async (input: JsonValue, actionSignal: ActionAbortSignal): Promise<JsonValue> => {
      const request = rpcObject(input)
      const offset = request?.['offset']
      const limit = request?.['limit'] ?? 50
      const execution = analysisState.execution
      const target = opened
      const resultHandleId = activeResult.current
      const output =
        analysisState.tableOutput ??
        execution?.outputs.find(
          (candidate) => candidate.kind === 'result' && candidate.summary['kind'] === 'table',
        )?.name
      if (
        typeof offset !== 'number' ||
        typeof limit !== 'number' ||
        execution === undefined ||
        target === undefined ||
        resultHandleId === undefined ||
        output === undefined
      )
        throw new Error('No pageable analysis table is currently available.')
      const page = await client.requestAnalysisTablePage(
        {
          datasetHandleId: target.handleId,
          generation: target.generation,
          resultHandleId,
          output,
          offset,
          limit,
        },
        abortSignal(actionSignal),
      )
      return json({
        output,
        offset: page.offset,
        rowCount: page.rowCount,
        totalRows: page.totalRows,
        columns: page.columns,
        hasMore: page.offset + page.rowCount < page.totalRows,
      })
    },
    [analysisState.execution, analysisState.tableOutput, client, opened, activeResult],
  )

  return {
    changeTableFilter,
    changeTablePage,
    changeTableSort,
    deletePipelineNode,
    downloadAnalysis,
    frequencyAnnotations,
    pinAnalysisResult,
    readResultPage,
    selectAnalysisLabel,
  } as const
}

export type Results = ReturnType<typeof useResults>
