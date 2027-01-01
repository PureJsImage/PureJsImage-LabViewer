import type { AnalysisTableColumnPage } from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'
import { shownColumns } from '../src/ResultTable.js'

const column = (name: string, unit: string | undefined, ...values: readonly number[]) =>
  ({
    name,
    kind: 'numeric',
    ...(unit === undefined ? {} : { unit }),
    values,
  }) satisfies AnalysisTableColumnPage

const columnsOf = (...columns: readonly AnalysisTableColumnPage[]) =>
  shownColumns({ offset: 0, rowCount: 2, totalRows: 2, columns })

describe('the columns of a result', () => {
  it('has one unit for a column, and the unit in the head', () => {
    const [width] = columnsOf(column('equivalentCircularDiameter', 'm', 2.685e-8, 5.876e-6))
    expect(width?.unit).toBe('µm')
    expect([2.685e-8, 5.876e-6].map((value) => width?.text(value))).toEqual(['0.02685', '5.876'])
  })

  it('shows a measure once: in the unit of the file, or in pixels without one', () => {
    const names = (...columns: readonly AnalysisTableColumnPage[]) =>
      columnsOf(...columns).map(({ name }) => name)
    expect(
      names(
        column('pixelCount', undefined, 64),
        column('pixelArea', 'pixel²', 64),
        column('pixelPerimeter', 'pixel', 30),
        column('perimeter', 'm', 1e-8),
        column('label', undefined, 1),
      ),
    ).toEqual(['label', 'perimeter', 'pixelArea'])
    expect(names(column('pixelCount', undefined, 64), column('label', undefined, 1))).toEqual([
      'label',
      'pixelCount',
    ])
  })

  it('counts planes from 1, gives angles in degrees and says when a value is missing', () => {
    const [frame, angle] = columnsOf(
      column('frame', undefined, 0, 1),
      column('orientationRadians', 'rad', Math.PI / 2, Number.NaN),
    )
    expect(frame?.text(0)).toBe('1')
    expect(angle?.unit).toBe('°')
    expect(angle?.text(Math.PI / 2)).toBe('90')
    expect(angle?.text(Number.NaN)).toBe('–')
    expect(angle?.text(null)).toBe('–')
  })
})
