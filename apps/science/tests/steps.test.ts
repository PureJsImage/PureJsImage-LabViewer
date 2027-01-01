import { parameterRows } from '@pji-workbench/domain-science'
import { describe, expect, it } from 'vitest'
import { shownBottomTab } from '../src/app/usePanels.js'

describe('the steps behind a result', () => {
  it('writes the settings of a step as words', () => {
    expect(
      parameterRows({
        component: 1,
        displayAxes: ['x', 'y'],
        threshold: 128,
        mode: 'greater-than',
        minimumArea: 4,
        fillHoles: true,
      }).map(({ label, value }) => `${label}: ${value}`),
    ).toEqual([
      'Channel: 2',
      'Threshold: 128',
      'Comparison: greater than',
      'Minimum area: 4',
      'Fill holes: yes',
    ])
    expect(parameterRows({})).toEqual([])
    expect(parameterRows(undefined)).toEqual([])
  })

  it('shows a tab for each name that an older project can have', () => {
    expect(
      (['pipeline', 'history', 'log', 'results', 'profile', 'histogram'] as const).map(
        shownBottomTab,
      ),
    ).toEqual(['pipeline', 'pipeline', 'pipeline', 'results', 'results', 'results'])
  })
})
