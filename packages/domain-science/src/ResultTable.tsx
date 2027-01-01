import {
  type AnalysisTableColumnPage,
  type AnalysisTablePage,
  type AnalysisTableSort,
  displayScale,
  formatCount,
  formatNumber,
} from '@pji-workbench/contracts'
import { Button, Icon } from '@pji-workbench/ui'
import { useEffect, useRef } from 'react'
import { resultUnit, resultWord } from './result-words.js'
import { analysisPageRows, isCenterPeak } from './results-data.js'

const DEGREES = 180 / Math.PI
/** What a person looks for first. Every other column follows in the order of the file. */
const FIRST = [
  'label',
  'id',
  'frame',
  'physicalArea',
  'equivalentCircularDiameter',
  'majorAxis',
  'minorAxis',
  'aspectRatio',
  'circularity',
  'solidity',
  'perimeter',
  'intensityMean',
  'dSpacing',
  'radialFrequency',
  'magnitude',
]
/** The same measure a second time, in pixels. */
const IN_PIXELS: Readonly<Record<string, string>> = {
  pixelEquivalentCircularDiameter: 'equivalentCircularDiameter',
  pixelMajorAxis: 'majorAxis',
  pixelMinorAxis: 'minorAxis',
  pixelOrientationRadians: 'orientationRadians',
  pixelPerimeter: 'perimeter',
}

interface ShownColumn {
  readonly name: string
  readonly title: string
  readonly unit?: string | undefined
  readonly text: (value: number | boolean | string | null | undefined) => string
}

/** One unit for a column, so that the numbers below it can be compared. */
function shownColumn(column: AnalysisTableColumnPage): ShownColumn {
  const { name, values } = column
  const title = resultWord(name)
  if (column.kind === 'boolean')
    return { name, title, text: (value) => (value === true ? 'yes' : value === false ? 'no' : '–') }
  const numbers = values.filter((value) => typeof value === 'number')
  // A number of a thing, not a measure of it.
  if (name === 'label' || name === 'id' || name === 'count')
    return { name, title, text: (value) => (typeof value === 'number' ? formatCount(value) : '–') }
  // Planes count from 1, as in the bar above the image.
  if (name === 'frame')
    return { name, title, text: (value) => (typeof value === 'number' ? `${value + 1}` : '–') }
  const unit = resultUnit(column.unit)
  const scale =
    unit === 'rad'
      ? { factor: DEGREES, unit: '°' }
      : unit === 'm' || unit === 'm²'
        ? displayScale(unit, Math.max(0, ...numbers.map(Math.abs)))
        : { factor: 1, unit }
  return {
    name,
    title,
    unit: scale.unit,
    text: (value) =>
      typeof value === 'number' && Number.isFinite(value)
        ? formatNumber(value * scale.factor)
        : typeof value === 'string'
          ? value
          : '–',
  }
}

export function shownColumns(page: AnalysisTablePage): readonly ShownColumn[] {
  const unitOf = (name: string | undefined) =>
    resultUnit(page.columns.find((column) => column.name === name)?.unit)
  const place = ({ name }: AnalysisTableColumnPage): number => {
    const index = FIRST.indexOf(name)
    return index === -1 ? FIRST.length : index
  }
  const has = (column: string): boolean => page.columns.some(({ name }) => name === column)
  const calibrated = has('physicalArea')
  return page.columns
    .filter(({ name }) => {
      // The area in pixels is the number of pixels.
      if (name === 'pixelCount') return !has('pixelArea')
      const same = IN_PIXELS[name]
      return same === undefined || calibrated || unitOf(same) === undefined
    })
    .toSorted((a, b) => place(a) - place(b))
    .map(shownColumn)
}

/** The numbers of each object, peak or plane. A click on a row shows its object in the image. */
export function ResultTable({
  name,
  onPage,
  onSelectLabel,
  onSort,
  page,
  selectedLabel,
  sort,
}: {
  /** What the rows are, for a screen reader. */
  readonly name: string
  readonly onPage: (offset: number) => void
  readonly onSelectLabel: (label?: number) => void
  readonly onSort: (column: string) => void
  readonly page: AnalysisTablePage
  readonly selectedLabel?: number | undefined
  readonly sort?: AnalysisTableSort | undefined
}) {
  const selected = useRef<HTMLButtonElement>(null)
  // An object that was picked in the image comes into sight.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page can hold the selected row.
  useEffect(() => {
    if (selectedLabel !== undefined)
      selected.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [page, selectedLabel])
  const columns = shownColumns(page)
  const last = page.offset + page.rowCount
  return (
    <>
      <section aria-label={name} className="result-table">
        <table>
          <thead>
            <tr>
              {columns.map((column) => {
                const direction = sort?.column === column.name ? sort.direction : undefined
                return (
                  <th aria-sort={direction ?? 'none'} key={column.name} scope="col">
                    <button onClick={() => onSort(column.name)} type="button">
                      <span>{column.title}</span>
                      {column.unit === undefined ? null : <small> ({column.unit})</small>}
                      <span className="result-table__sort" data-direction={direction}>
                        <Icon name="down" size={12} />
                      </span>
                    </button>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {analysisPageRows(page).map((row, index) => {
              const value = row['label']
              const label = typeof value === 'number' ? value : undefined
              const isSelected = label !== undefined && label === selectedLabel
              return (
                <tr
                  data-selected={isSelected ? 'true' : undefined}
                  data-linked={label === undefined ? undefined : 'true'}
                  key={label ?? page.offset + index}
                  onClick={
                    label === undefined
                      ? undefined
                      : () => onSelectLabel(isSelected ? undefined : label)
                  }
                >
                  {columns.map((column) => (
                    <td key={column.name}>
                      {column.name === 'label' && label !== undefined ? (
                        <button
                          aria-label={`Show object ${label} in the image`}
                          aria-pressed={isSelected}
                          onClick={(event) => {
                            event.stopPropagation()
                            onSelectLabel(isSelected ? undefined : label)
                          }}
                          ref={isSelected ? selected : undefined}
                          type="button"
                        >
                          {column.text(row[column.name])}
                        </button>
                      ) : column.name === 'dSpacing' && isCenterPeak(row) ? (
                        'center'
                      ) : (
                        column.text(row[column.name])
                      )}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
        {page.totalRows === 0 ? <p>No rows. The filter leaves out all of them.</p> : null}
      </section>
      {page.totalRows <= page.rowCount ? null : (
        <nav aria-label="Pages of the table" className="result-pages">
          <Button
            disabled={page.offset === 0}
            onClick={() => onPage(Math.max(0, page.offset - TABLE_PAGE_ROWS))}
          >
            Previous
          </Button>
          <span>
            {formatCount(page.offset + 1)} to {formatCount(last)} of {formatCount(page.totalRows)}
          </span>
          <Button disabled={last >= page.totalRows} onClick={() => onPage(last)}>
            Next
          </Button>
        </nav>
      )}
    </>
  )
}

/** How many rows a page of a table has. */
export const TABLE_PAGE_ROWS = 50
