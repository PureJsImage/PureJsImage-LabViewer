import { describe, expect, it } from 'vitest'
import { shownBottomTab } from '../src/app/usePanels.js'
import { parameterText } from '../src/features/pipeline/Steps.js'

describe('the steps behind a result', () => {
  it('writes the settings of a step as words', () => {
    expect(parameterText({ threshold: 128, mode: 'above', minimumArea: 4, axes: ['x', 'y'] })).toBe(
      'threshold 128, mode above, minimum area 4, axes ["x","y"]',
    )
    expect(parameterText({})).toBe('')
    expect(parameterText(undefined)).toBe('')
  })

  it('shows a tab for each name that an older project can have', () => {
    expect(
      (['pipeline', 'history', 'log', 'results', 'profile', 'histogram'] as const).map(
        shownBottomTab,
      ),
    ).toEqual(['pipeline', 'pipeline', 'pipeline', 'results', 'results', 'results'])
  })
})
