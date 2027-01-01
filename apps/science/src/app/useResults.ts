import type { ActionAbortSignal, JsonValue } from '@pji-workbench/actions'
import {
  type AnalysisExecutionResponse,
  type AnalysisTableFilter,
  type AnalysisTablePage,
  type AnalysisTableSort,
  formatCount,
} from '@pji-workbench/contracts'
import {
  analysisPageRows,
  analysisResultHeadline,
  analysisTableCopyText,
  frequencyPeakAnnotations,
  settingsOfGraph,
  settingsText,
  TABLE_PAGE_ROWS,
} from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { rpcObject } from '@pji-workbench/workbench-core'
import type { WorkspaceSnapshot } from '@pji-workbench/workspace'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { downloadBlob, exportName, MAX_EXPORT_BYTES, MAX_EXPORT_ROWS } from '../features/export.js'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import { abortSignal, json } from './action-values.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { Measurements } from './useMeasurements.js'
import type { Messages } from './useMessages.js'
import type { View } from './useView.js'

/** The Worker sends at most this many rows at once. */
const MOST_PAGE_ROWS = 200

/** Always the same list. The image is drawn again from the start when it gets another one. */
const NO_PEAKS: ReturnType<typeof frequencyPeakAnnotations> = []

/** The name of a column in an exported file: "perimeter (nm)". */
const nameWithUnit = ({ name, unit }: Readonly<{ name: string; unit?: string }>): string =>
  unit === undefined ? name : `${name} (${unit})`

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
  const { loadResultParts, loadTablePage } = measurements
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
  const { opened, source } = view

  const showTablePage = useCallback(
    async (
      execution: AnalysisExecutionResponse,
      offset: number,
      filter: AnalysisTableFilter | undefined,
      sort: AnalysisTableSort | undefined,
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
          setError(error instanceof Error ? error.message : 'The table could not be read.')
      }
    },
    [loadTablePage, activeResult, previewResult, setAnalysisState, setError],
  )

  // A project that is opened again brings its result without the table and the plots.
  const completedResult = useRef<string>(undefined)
  useEffect(() => {
    const { busy, execution, seriesExports, table } = analysisState
    if (execution === undefined || busy || opened === undefined) return
    const id = execution.resultHandleId
    if (completedResult.current === id) return
    completedResult.current = id
    if (table !== undefined || seriesExports !== undefined) return
    const from = analysisState.from ?? settingsOfGraph(workspace.analysis.graph)
    loadResultParts(execution).then(
      (parts) =>
        setAnalysisState((current) =>
          current.execution?.resultHandleId === id
            ? { ...current, ...parts, ...(from === undefined ? {} : { from }) }
            : current,
        ),
      (error: unknown) => {
        if (activeResult.current === id)
          setError(error instanceof Error ? error.message : 'The table could not be read.')
      },
    )
  }, [
    activeResult,
    analysisState,
    loadResultParts,
    opened,
    setAnalysisState,
    setError,
    workspace.analysis.graph,
  ])

  const changeTablePage = useCallback(
    (offset: number): void => {
      const execution = analysisState.execution
      if (execution === undefined) return
      void showTablePage(execution, offset, tableFilter, tableSort)
    },
    [analysisState.execution, showTablePage, tableFilter, tableSort],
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

  const frequencyAnnotations = useMemo(() => {
    if (analysisState.tableOutput !== 'peaks' || analysisState.table === undefined) return NO_PEAKS
    return frequencyPeakAnnotations(analysisState.table)
  }, [analysisState.table, analysisState.tableOutput])

  const downloadAnalysis = useCallback(
    async (scope: 'selected' | 'all', format: 'csv' | 'json'): Promise<void> => {
      const execution = analysisState.execution
      if (execution === undefined) return
      if (scope === 'all' && (analysisState.table?.totalRows ?? 0) > MAX_EXPORT_ROWS) {
        setError(
          `An export can have ${formatCount(MAX_EXPORT_ROWS)} rows. Leave out small objects with the filter, or save this page only.`,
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
          if (series.truncated) throw new Error('The result has too many rows for one file.')
          const headers = series.columns.map(nameWithUnit)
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
            if (parts.length === 0) appendPart(`${page.columns.map(nameWithUnit).join(',')}\n`)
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
          'The export is larger than 16 MiB. Leave out small objects with the filter, or save this page only.',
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
      downloadBlob(blob, exportName(source?.source.name, `results.${format}`))
      appendLog(`Saved ${scope === 'all' ? 'all rows' : 'one page'} as ${format.toUpperCase()}`)
    },
    [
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
      source?.source.name,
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
        label: analysisResultHeadline(analysisState),
        kind: first.kind,
        summary: {
          outputCount: execution.outputs.length,
          elapsedMilliseconds: execution.elapsedMilliseconds,
          outputs: execution.outputs.map(({ name, kind }) => ({ name, kind })),
          // Words for a person. A number alone does not say how it was made.
          ...(analysisState.region === undefined ? {} : { region: analysisState.region }),
          ...(analysisState.from === undefined
            ? {}
            : { settings: settingsText(analysisState.from) }),
        },
        createdAt: new Date().toISOString(),
      },
    })
    appendLog('Kept the result in the project')
  }, [analysisState, appendLog, applyProjectMutation])

  const copyTablePage = useCallback((): void => {
    if (analysisState.table === undefined) return
    navigator.clipboard.writeText(analysisTableCopyText(analysisState.table)).then(
      () => appendLog('Copied this page of the table'),
      () => setError('The browser did not allow the copy.'),
    )
  }, [analysisState.table, appendLog, setError])

  const selectAnalysisLabel = useCallback(
    (selectedLabel?: number): void => {
      setAnalysisState((current) => ({
        ...current,
        ...(selectedLabel === undefined ? { selectedLabel: undefined } : { selectedLabel }),
      }))
    },
    [setAnalysisState],
  )

  /** An object that was clicked in the image. Its row can be on another page of the table. */
  const pickInImage = useCallback(
    (label?: number): void => {
      selectAnalysisLabel(label)
      const { execution, table, tableOutput } = analysisState
      if (
        label === undefined ||
        execution === undefined ||
        table === undefined ||
        opened === undefined ||
        tableOutput === undefined ||
        // The Worker takes one filter at a time. The table says that the row is not here.
        tableFilter !== undefined ||
        table.columns.find(({ name }) => name === 'label')?.values.includes(label) !== false
      )
        return
      const request = {
        datasetHandleId: opened.handleId,
        generation: opened.generation,
        resultHandleId: execution.resultHandleId,
        output: tableOutput,
        offset: 0,
        limit: 1,
      }
      const { column, direction } = tableSort ?? { column: 'label', direction: 'ascending' }
      const find = async (): Promise<void> => {
        const own = await client.requestAnalysisTablePage({
          ...request,
          filter: { column: 'label', minimum: label, maximum: label },
        })
        const value = own.columns.find(({ name }) => name === column)?.values[0]
        if (typeof value !== 'number') return
        // Rows with the same value are in the order of their labels.
        const upTo = await client.requestAnalysisTablePage({
          ...request,
          filter: {
            column,
            ...(direction === 'ascending' ? { maximum: value } : { minimum: value }),
          },
        })
        const same = await client.requestAnalysisTablePage({
          ...request,
          filter: { column, minimum: value, maximum: value },
          limit: MOST_PAGE_ROWS,
          columns: ['label'],
        })
        const place = same.columns[0]?.values.indexOf(label) ?? -1
        if (place < 0) return
        const row = upTo.totalRows - same.totalRows + place
        await showTablePage(execution, row - (row % TABLE_PAGE_ROWS), undefined, tableSort)
      }
      // The object is marked in the image in any case.
      find().catch(() => undefined)
    },
    [analysisState, client, opened, selectAnalysisLabel, showTablePage, tableFilter, tableSort],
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
        setError('A later step needs this one. Delete the later step first.')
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
    copyTablePage,
    deletePipelineNode,
    downloadAnalysis,
    frequencyAnnotations,
    pickInImage,
    pinAnalysisResult,
    readResultPage,
    selectAnalysisLabel,
  } as const
}

export type Results = ReturnType<typeof useResults>
