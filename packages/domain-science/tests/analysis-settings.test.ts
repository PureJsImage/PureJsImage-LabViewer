import { describe, expect, it } from 'vitest'
import { estimateOf } from '../src/analysis-fields.js'
import {
  DEFAULT_PARTICLE_WORKFLOW,
  DEFAULT_SURFACE_WORKSPACE,
  defaultStack,
  settingsOfGraph,
  settingsText,
} from '../src/analysis-settings.js'
import { connectedComponentsGraph, histogramGraph } from '../src/analysis-workflows.js'
import { operationTitle, parameterRows, parameterValue } from '../src/operation-words.js'
import { runTime } from '../src/results-data.js'

const selection = {
  displayAxes: ['x', 'y'] as const,
  fixedIndices: [],
  resolutionLevel: 0,
}

describe('the way back from a result to its settings', () => {
  it('finds the threshold in the steps of an example or a saved project', () => {
    const graph = connectedComponentsGraph({
      component: 0,
      threshold: 110,
      mode: 'less-than-or-equal',
      connectivity: 4,
      selection,
    })
    expect(settingsOfGraph(graph)).toEqual({
      task: 'regions',
      settings: { threshold: 110, mode: 'less-than-or-equal', connectivity: 4 },
    })
    expect(settingsOfGraph(histogramGraph(selection, 0))).toEqual({ task: 'values' })
  })

  it('says nothing about steps that it does not know', () => {
    const graph = connectedComponentsGraph({
      component: 0,
      threshold: 110,
      mode: 'greater-than',
      connectivity: 8,
      selection,
    })
    const [first] = graph.nodes
    if (first === undefined) throw new Error('The graph has no steps.')
    const other = { ...first, id: 'other', operation: { ...first.operation, id: 'lab.other' } }
    expect(settingsOfGraph({ ...graph, nodes: [other, ...graph.nodes] })).toBeUndefined()
    expect(settingsOfGraph({ ...graph, nodes: [] })).toBeUndefined()
  })

  it('says the settings in a few words', () => {
    expect(settingsText({ task: 'particles', settings: DEFAULT_PARTICLE_WORKFLOW })).toBe(
      'Bright, Automatic (Otsu), at least 64 px',
    )
    expect(
      settingsText({
        task: 'particles',
        settings: { ...DEFAULT_PARTICLE_WORKFLOW, polarity: 'dark', watershed: true },
      }),
    ).toBe('Dark, Automatic (Otsu), at least 64 px, touching ones separated')
    expect(settingsText({ task: 'surface', settings: DEFAULT_SURFACE_WORKSPACE })).toBe(
      'Plane (tilt) subtracted',
    )
    // Planes count from 1, as in the bar under the image.
    expect(
      settingsText({
        task: 'stack',
        settings: {
          ...defaultStack({
            id: 'z',
            kind: 'space',
            length: 26,
            coordinates: { type: 'index', start: 0 },
          }),
          mode: 'max',
        },
      }),
    ).toBe('Maximum, planes 1 to 26')
  })
})

describe('the words of a step', () => {
  it('has a title for a known operation and keeps the title of another one', () => {
    expect(operationTitle('purejsimage.analysis.threshold', 'x')).toBe('Threshold')
    expect(operationTitle('lab.unknown', 'Other operation')).toBe('Other operation')
  })

  it('shows settings in words and leaves out the place', () => {
    expect(
      parameterRows({ component: 1, roiX: 3, mode: 'greater-or-equal', fillHoles: true }),
    ).toEqual([
      { name: 'component', label: 'Channel', value: '2' },
      { name: 'mode', label: 'Comparison', value: 'greater than or equal' },
      { name: 'fillHoles', label: 'Fill holes', value: 'yes' },
    ])
    expect(parameterValue([1, 'crop-overlap', false])).toBe('1, cut off, no')
    // The same words as in the form.
    expect(parameterRows({ method: 'otsu', noDataPolicy: 'background', sauvolaK: 0.2 })).toEqual([
      { name: 'method', label: 'Method', value: 'Otsu' },
      { name: 'noDataPolicy', label: 'Missing samples are', value: 'background' },
      { name: 'sauvolaK', label: 'Sensitivity k', value: '0.2' },
    ])
  })
})

describe('the time of a run', () => {
  it('has no more digits than a person needs', () => {
    expect([0.2, 62.4, 999.4, 1281.6, 62_000].map(runTime)).toEqual([
      '1 ms',
      '62 ms',
      '999 ms',
      '1.3 s',
      '62.0 s',
    ])
  })
})

describe('what an analysis needs', () => {
  const dryRun = (plan: Parameters<typeof estimateOf>[0]['plan']) =>
    estimateOf({ valid: true, issues: [], warnings: [], plan })

  it('gives the memory, and the time only when a person has to wait', () => {
    const total = { peakWorkingBytes: 327_000_000, computeMilliseconds: 80 }
    expect(dryRun({ totalEstimate: total })).toEqual({
      kind: 'ready',
      text: 'Needs about 327 MB of memory.',
    })
    expect(dryRun({ totalEstimate: { ...total, computeMilliseconds: 12_300 } })).toEqual({
      kind: 'ready',
      text: 'Needs about 327 MB of memory. It takes 12 s or longer.',
    })
    expect(dryRun(null)).toEqual({ kind: 'ready', text: '' })
  })

  it('gives the first reason, not what follows from it', () => {
    const refused = (...messages: readonly string[]) =>
      estimateOf({
        valid: false,
        issues: messages.map((message) => ({ message })),
        warnings: [],
        plan: null,
      })
    expect(refused('The image is too large.', 'Unknown source node: fft')).toEqual({
      kind: 'refused',
      reasons: ['The image is too large.'],
    })
    expect(refused()).toEqual({
      kind: 'refused',
      reasons: ['These settings do not fit this image.'],
    })
  })
})
