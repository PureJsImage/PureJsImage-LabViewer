import {
  type AnalysisSeriesExport,
  type AnalysisTableFilter,
  type AnalysisTablePage,
  type AnalysisTableSort,
  formatCount,
  formatValue,
} from '@pji-workbench/contracts'
import { Button, CopyButton } from '@pji-workbench/ui'
import { useEffect, useState } from 'react'
import { settingsText } from './analysis-settings.js'
import { barsOf, type PlotPoint, quantile } from './plot-scale.js'
import { type PlotAxis, ResultPlot } from './ResultPlot.js'
import { ResultTable } from './ResultTable.js'
import { resultNumber, resultUnit, resultWord } from './result-words.js'
import {
  analysisResultHeadline,
  collectionPreviewRows,
  type MaterialsPanelState,
  roughnessMetrics,
  runTime,
} from './results-data.js'

const SIZE_BARS = 16
/** Said by the headline already. */
const COUNTS = new Set(['objectCount', 'peakCount'])
/** Worth a line only when there are some. */
const MISSING = new Set(['invalidInputSamples', 'invalidCount'])
const TABLE_NAMES: Readonly<Record<string, string>> = {
  drift: 'Moves that align the planes',
  objects: 'Object measurements',
  peaks: 'Peaks',
  statistics: 'Numbers per plane',
}

interface Fact {
  readonly label: string
  readonly text: string
  /** All digits, for a copy. */
  readonly copy: string
}

/** The numbers about all of a result, such as the mean area or the roughness. */
function factsOf(state: MaterialsPanelState): readonly Fact[] {
  const { execution, table } = state
  if (execution === undefined) return []
  const roughness = roughnessMetrics(execution)
  // The worker names the unit of an area only in the table.
  const areaUnit = ['physicalArea', 'pixelArea'].flatMap(
    (name) => table?.columns.find((column) => column.name === name)?.unit ?? [],
  )[0]
  return collectionPreviewRows(execution).flatMap(({ label, unit: given, value }) => {
    if (COUNTS.has(label) || (MISSING.has(label) && value === 0)) return []
    const unit = given ?? roughness?.unit ?? (label.endsWith('Area') ? areaUnit : undefined)
    const isShare = label === 'areaFraction'
    return [
      {
        label: resultWord(label),
        text: isShare
          ? `${formatValue(value * 100)} %`
          : Number.isInteger(value) && unit === undefined
            ? formatCount(value)
            : resultNumber(value, unit),
        copy: `${resultWord(label)}\t${isShare ? value * 100 : value}\t${isShare ? '%' : (resultUnit(unit) ?? '')}`.trimEnd(),
      },
    ]
  })
}

function Facts({ facts, label }: { readonly facts: readonly Fact[]; readonly label: string }) {
  return facts.length === 0 ? null : (
    <section aria-label={label} className="result-facts">
      <dl>
        {facts.map(({ label: name, text }) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function numbersOf(series: AnalysisSeriesExport, name: string): readonly (number | null)[] {
  return series.columns.find((column) => column.name === name)?.values ?? []
}

function axisOf(column: Readonly<{ name: string; unit?: string }> | undefined): PlotAxis {
  return {
    name: resultWord(column?.name ?? ''),
    // Without a pixel size, a way through the image is as long as its pixels.
    unit: resultUnit(column?.unit) ?? (column?.name === 'distance' ? 'px' : undefined),
  }
}

function cutNote(series: AnalysisSeriesExport, things: string): string | undefined {
  return series.truncated
    ? `The plot shows the first ${formatCount(series.rowCount)} ${things}. The export has more.`
    : undefined
}

/** How the sizes of all objects are spread. */
function SizePlots({ series }: { readonly series: AnalysisSeriesExport }) {
  const sizes = (series.columns[0]?.values ?? []).filter((value) => value !== null)
  if (sizes.length === 0) return null
  const x = axisOf(series.columns[0])
  return (
    <>
      <ResultPlot
        data={{ kind: 'bars', bars: barsOf(sizes, SIZE_BARS) }}
        note={cutNote(series, 'objects, from small to large')}
        title="Sizes of all objects"
        x={x}
        y={{ name: 'Objects' }}
      />
      <ResultPlot
        data={{
          kind: 'line',
          points: sizes.flatMap((size, index) => {
            const part = series.columns[1]?.values[index]
            return typeof part === 'number' ? [{ x: size, y: part * 100 }] : []
          }),
        }}
        title="Objects up to a size"
        x={x}
        y={{ name: 'Objects', unit: '%' }}
      />
    </>
  )
}

function sizeFacts(series: AnalysisSeriesExport | undefined): readonly Fact[] {
  const sizes = (series?.columns[0]?.values ?? []).filter((value) => value !== null)
  // The list goes from small to large, so a part of it says nothing about the middle.
  if (series === undefined || series.truncated || sizes.length === 0) return []
  const unit = series.columns[0]?.unit
  return (
    [
      ['Smallest diameter', 0],
      ['25 % are below', 0.25],
      ['Median diameter', 0.5],
      ['75 % are below', 0.75],
      ['Largest diameter', 1],
    ] as const
  ).map(([label, part]) => {
    const value = quantile(sizes, part)
    return {
      label,
      text: resultNumber(value, unit),
      copy: `${label}\t${value}\t${resultUnit(unit) ?? ''}`.trimEnd(),
    }
  })
}

function SeriesPlot({
  logarithm,
  name,
  series,
}: {
  readonly logarithm: boolean
  readonly name: string
  readonly series: AnalysisSeriesExport
}) {
  const counts = series.columns.find((column) => column.name === 'count')
  const from = series.columns.find((column) => column.name === 'binMinimum')
  if (counts !== undefined && from !== undefined) {
    const ends = numbersOf(series, 'binMaximum')
    return (
      <ResultPlot
        data={{
          kind: 'bars',
          bars: from.values.flatMap((start, index) => {
            const end = ends[index]
            const count = counts.values[index]
            return typeof start === 'number' && typeof end === 'number' && typeof count === 'number'
              ? [{ from: start, to: end, count }]
              : []
          }),
        }}
        note={cutNote(series, 'bars')}
        title={resultWord(name)}
        x={{ name: name === 'heightHistogram' ? 'Height' : 'Value', unit: resultUnit(from.unit) }}
        y={{ name: 'Samples' }}
      />
    )
  }
  const [xColumn, yColumn] = series.columns
  if (xColumn === undefined || yColumn === undefined) return null
  const points: readonly PlotPoint[] = xColumn.values.flatMap((x, index) =>
    typeof x === 'number' ? [{ x, y: yColumn.values[index] ?? Number.NaN }] : [],
  )
  if (!points.some(({ y }) => Number.isFinite(y))) return null
  return (
    <ResultPlot
      data={{ kind: 'line', points, logarithm }}
      note={cutNote(series, 'points')}
      title={resultWord(name)}
      x={axisOf(xColumn)}
      y={axisOf(yColumn)}
    />
  )
}

function columnNumbers(page: AnalysisTablePage, name: string): readonly unknown[] {
  return page.columns.find((column) => column.name === name)?.values ?? []
}

/** What the rows of a table of planes look like one after the other. */
function PlanePlots({
  output,
  page,
}: {
  readonly output: string
  readonly page: AnalysisTablePage
}) {
  const rows = `plane ${formatCount(page.offset + 1)} to ${formatCount(page.offset + page.rowCount)} of this table`
  const note = page.rowCount < page.totalRows ? `The plot shows ${rows}.` : undefined
  if (output === 'drift') {
    const down = columnNumbers(page, 'offsetY')
    const points = columnNumbers(page, 'offsetX').flatMap((x, index) => {
      const y = down[index]
      return typeof x === 'number' && typeof y === 'number' ? [{ x, y }] : []
    })
    return points.length === 0 ? null : (
      <ResultPlot
        data={{ kind: 'path', points }}
        note={note}
        title="Moves that align the planes"
        x={{ name: 'To the right', unit: 'px' }}
        y={{ name: 'Down', unit: 'px' }}
      />
    )
  }
  const means = columnNumbers(page, 'mean')
  const points = columnNumbers(page, 'frame').flatMap((frame, index) => {
    const mean = means[index]
    return typeof frame === 'number' && typeof mean === 'number' ? [{ x: frame + 1, y: mean }] : []
  })
  return points.length < 2 ? null : (
    <ResultPlot
      data={{ kind: 'line', points: points.toSorted((a, b) => a.x - b.x) }}
      note={note}
      title="Mean of each plane"
      x={{ name: 'Plane' }}
      y={{
        name: 'Mean',
        unit: resultUnit(page.columns.find(({ name }) => name === 'mean')?.unit),
      }}
    />
  )
}

/** Waits until a person has stopped typing, so that each digit is not a request of its own. */
function AreaFilter({ onFilter }: { readonly onFilter: (minimum?: number) => void }) {
  const [text, setText] = useState('')
  const [sent, setSent] = useState('')
  useEffect(() => {
    if (text === sent) return
    const timer = window.setTimeout(() => {
      setSent(text)
      onFilter(text === '' ? undefined : Number(text))
    }, 250)
    return () => window.clearTimeout(timer)
  }, [onFilter, sent, text])
  return (
    <label className="result-filter">
      Area at least
      <input
        aria-label="Area at least, in pixels"
        min={0}
        onChange={({ currentTarget }) => setText(currentTarget.value)}
        type="number"
        value={text}
      />
      px²
    </label>
  )
}

const ENDED = {
  cancelled: 'Cancelled',
  failed: 'This did not work',
  refused: 'This cannot run',
} as const

/** What stands here before there is a result, while one is made, and when a run ended without one. */
function NoResult({
  onCancel,
  onOpenAnalysis,
  state,
}: {
  readonly onCancel: () => void
  readonly onOpenAnalysis: () => void
  readonly state: MaterialsPanelState
}) {
  if (state.busy)
    return (
      <div className="result-state" role="status">
        <strong>Working on it</strong>
        <progress aria-label="Working" className="task-progress" />
        <p>{state.message}</p>
        <div className="task-buttons">
          <Button onClick={onCancel}>Cancel</Button>
        </div>
      </div>
    )
  const reasons = (state.dryRun?.valid === false ? state.dryRun.issues : []).flatMap(
    ({ message }) => (typeof message === 'string' ? [message] : []),
  )
  return (
    <div className="result-state">
      <strong>{state.ended === undefined ? 'No result yet' : ENDED[state.ended]}</strong>
      {reasons.map((reason) => (
        <p key={reason}>{reason}</p>
      ))}
      <p>
        {state.ended === undefined
          ? 'Count particles, measure a surface or look at the values of a region. The result stands here.'
          : state.message}
      </p>
      <div className="task-buttons">
        <Button onClick={onOpenAnalysis}>
          {state.ended === undefined ? 'Open Analysis' : 'Change the settings'}
        </Button>
      </div>
    </div>
  )
}

/** The result of the last analysis: its main number, its plots, and its table. */
export function AnalysisResults({
  filter,
  onCancel,
  onFilter,
  onOpenAnalysis,
  onPage,
  onSelectLabel,
  onSort,
  sort,
  state,
}: {
  readonly filter?: AnalysisTableFilter | undefined
  readonly onCancel: () => void
  readonly onFilter: (column: string, minimum?: number) => void
  readonly onOpenAnalysis: () => void
  readonly onPage: (offset: number) => void
  readonly onSelectLabel: (label?: number) => void
  readonly onSort: (column: string) => void
  readonly sort?: AnalysisTableSort | undefined
  readonly state: MaterialsPanelState
}) {
  const { execution, table } = state
  if (execution === undefined)
    return <NoResult onCancel={onCancel} onOpenAnalysis={onOpenAnalysis} state={state} />
  const output = state.tableOutput ?? 'objects'
  const roughness = roughnessMetrics(execution)
  const facts = factsOf(state)
  const series = state.seriesExports ?? []
  const sizes = series.find(
    ({ name }) => name === 'sizeDistribution' || name === 'distribution',
  )?.data
  const allFacts = [...facts, ...sizeFacts(sizes)]
  const hasPlots =
    series.length > 0 || (table !== undefined && (output === 'drift' || output === 'statistics'))
  const line = [
    state.region,
    state.from === undefined ? '' : settingsText(state.from),
    runTime(execution.elapsedMilliseconds),
  ].filter((part) => part !== undefined && part !== '')
  // The exact numbers of an outline belong to an object, and the table of other things has none.
  const isObjects = output === 'objects'
  const labels = table?.columns.find(({ name }) => name === 'label')?.values
  const isElsewhere =
    state.selectedLabel !== undefined &&
    labels !== undefined &&
    !labels.includes(state.selectedLabel)
  return (
    <div className="results" data-testid="analysis-results">
      <div className="results-summary">
        <strong className="result-count">{analysisResultHeadline(state)}</strong>
        <p className="results-line">
          {state.preview === true ? 'Preview, not saved. ' : ''}
          {line.join(' · ')}
        </p>
        {state.busy ? (
          <p className="results-line" role="status">
            A new result is on its way. This is the last one.
          </p>
        ) : null}
        {state.objectsNote === undefined ? null : (
          <p className="results-line">{state.objectsNote}</p>
        )}
        {state.connectedRegions === undefined ? null : (
          <p className="results-line">
            {state.connectedRegions.note ??
              'A region can hold several things that touch, or a part of one.'}{' '}
            {state.connectedRegions.rule}
          </p>
        )}
        <Facts
          // The headline has the three numbers of the roughness.
          facts={facts.filter(({ label }) => roughness === undefined || !/^R[aqz]$/u.test(label))}
          label={roughness === undefined ? 'Statistics' : 'Heights'}
        />
        <Facts facts={sizeFacts(sizes)} label="Equivalent diameters" />
        {allFacts.length === 0 ? null : (
          <CopyButton label="Copy numbers" text={allFacts.map(({ copy }) => copy).join('\n')} />
        )}
        {execution.outputs.every(({ kind }) => kind === 'dataset') ? (
          <p className="results-line">
            The image area shows it. It is measured like any other image.
          </p>
        ) : null}
      </div>
      {hasPlots ? (
        <div className="results-plots">
          {series.map(({ data, name }) =>
            data === sizes ? (
              <SizePlots key={name} series={data} />
            ) : (
              <SeriesPlot
                key={name}
                logarithm={
                  state.from?.task === 'frequencies' &&
                  state.from.settings.spectrumDisplay === 'log1p'
                }
                name={name}
                series={data}
              />
            ),
          )}
          {table !== undefined && (output === 'drift' || output === 'statistics') ? (
            <PlanePlots output={output} page={table} />
          ) : null}
        </div>
      ) : null}
      {table === undefined ? null : (
        <div className="results-table">
          <div className="results-table__head">
            <h3>{TABLE_NAMES[output] ?? resultWord(output)}</h3>
            {isObjects ? (
              <AreaFilter
                key={execution.resultHandleId}
                onFilter={(minimum) => onFilter('pixelArea', minimum)}
              />
            ) : null}
            {filter === undefined || state.tableRows === undefined ? null : (
              <span>
                {formatCount(table.totalRows)} of {formatCount(state.tableRows)}
              </span>
            )}
          </div>
          {isElsewhere ? (
            <p className="results-line" role="status">
              Object {state.selectedLabel} is marked in the image. Its row is not on this page.
            </p>
          ) : null}
          <ResultTable
            name={TABLE_NAMES[output] ?? resultWord(output)}
            onPage={onPage}
            onSelectLabel={onSelectLabel}
            onSort={onSort}
            page={table}
            selectedLabel={state.selectedLabel}
            sort={sort}
          />
          {output === 'drift' || output === 'statistics' ? (
            <p className="results-line">
              Planes count from 1 here. The column “frame” of the CSV counts from 0.
            </p>
          ) : null}
        </div>
      )}
    </div>
  )
}
