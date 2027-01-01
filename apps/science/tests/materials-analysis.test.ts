import type {
  AnalysisExecutionResponse,
  AnalysisTablePage,
  PlaneSelection,
} from '@pji-workbench/contracts'
import {
  analysisPageRows,
  analysisResultHeadline,
  analysisTableCopyText,
  appendDatasetAnalysisGraph,
  connectedComponentsGraph,
  connectedRegionRule,
  DEFAULT_PARTICLE_WORKFLOW,
  formatBatchSourceIdentity,
  formatRoughnessHeadline,
  foundObjectsNote,
  frequencyPeakAnnotations,
  lineProfileGraph,
  particleAnalysisGraph,
  shouldShowResultPreview,
  statisticsGraph,
  surfaceProfileEndpoints,
  thresholdGraph,
} from '@pji-workbench/domain-science'
import { describe, expect, it } from 'vitest'

const selection: PlaneSelection = {
  displayAxes: ['x', 'y'],
  fixedIndices: [],
  resolutionLevel: 0,
}

describe('materials analysis UI contracts', () => {
  it('builds public-operation graphs without display mapping inputs', () => {
    const threshold = thresholdGraph({ component: 2, threshold: 17, mode: 'greater-than' })
    expect(threshold.nodes[0]).toMatchObject({
      operation: { id: 'purejsimage.analysis.threshold', version: 1 },
      parameters: { component: 2, threshold: 17, mode: 'greater-than' },
    })
    expect(JSON.stringify(threshold)).not.toContain('mapping')
    expect(
      connectedComponentsGraph({
        component: 2,
        threshold: 17,
        mode: 'greater-than',
        selection,
        connectivity: 8,
      }).nodes,
    ).toHaveLength(2)
    expect(statisticsGraph(selection, 0).inputs.map(({ name }) => name)).toEqual([
      'source',
      'selection',
    ])
  })

  it('attaches a line profile to a multi-output FFT graph through the magnitude dataset', () => {
    const fft = {
      schemaVersion: 1 as const,
      inputs: [{ name: 'source', valueType: { id: 'purejsimage.scientific.dataset', version: 1 } }],
      nodes: [
        {
          id: 'materials-fft-workspace',
          label: '2D FFT workspace',
          operation: { id: 'pji-workbench.materials.frequency.fft2d', version: 1 },
          inputs: [{ port: 'dataset', source: { kind: 'input' as const, input: 'source' } }],
          parameters: {},
        },
      ],
      outputs: [
        {
          name: 'magnitude',
          source: { kind: 'node' as const, nodeId: 'materials-fft-workspace', output: 'magnitude' },
        },
        {
          name: 'peaks',
          source: { kind: 'node' as const, nodeId: 'materials-fft-workspace', output: 'peaks' },
        },
      ],
    }
    const attached = appendDatasetAnalysisGraph(fft, lineProfileGraph(selection, 0), 'magnitude')
    expect(attached.outputs.map(({ name }) => name)).toEqual(['magnitude', 'profile'])
    expect(attached.nodes.some(({ id }) => id === 'profile')).toBe(true)
  })

  it('materializes only the current page when totalRows is 100,000', () => {
    const page: AnalysisTablePage = {
      offset: 49_950,
      rowCount: 50,
      totalRows: 100_000,
      columns: [
        {
          name: 'label',
          kind: 'numeric',
          values: Array.from({ length: 50 }, (_value, index) => 49_951 + index),
        },
      ],
    }
    const visible = analysisPageRows(page)
    expect(visible).toHaveLength(50)
    expect(visible[0]).toEqual({ label: 49_951 })
    expect(analysisTableCopyText(page).split('\n')).toHaveLength(51)
    expect(JSON.stringify(page).length).toBeLessThan(2_000)
  })

  it('omits the DC beam-center peak and labels remaining peaks with d-spacing', () => {
    const page: AnalysisTablePage = {
      offset: 0,
      rowCount: 3,
      totalRows: 3,
      columns: [
        { name: 'x', kind: 'numeric', values: [128, 160, 96] },
        { name: 'y', kind: 'numeric', values: [128, 128, 128] },
        { name: 'radialFrequency', kind: 'numeric', unit: '1/nm', values: [0, 0.125, 0.125] },
        { name: 'frequencyX', kind: 'numeric', values: [0, 0.125, -0.125] },
        { name: 'frequencyY', kind: 'numeric', values: [0, 0, 0] },
        { name: 'dSpacing', kind: 'numeric', unit: 'nm', values: [Number.NaN, 8, 8] },
      ],
    }
    expect(frequencyPeakAnnotations(page)).toEqual([
      { x: 160, y: 128, label: 'd=8.00 nm' },
      { x: 96, y: 128, label: '' },
    ])
  })

  it('hides the coarse result preview when a real series plot already exists', () => {
    const execution: AnalysisExecutionResponse = {
      resultHandleId: 'profile-result' as AnalysisExecutionResponse['resultHandleId'],
      outputs: [
        {
          kind: 'result',
          name: 'profile',
          summary: { kind: 'profile', preview: { value: [1, 2, 3] } },
        },
      ],
      provenance: {},
      elapsedMilliseconds: 12,
    }
    expect(
      shouldShowResultPreview(execution, [
        { name: 'profile', data: { rowCount: 3, truncated: false, columns: [] } },
      ]),
    ).toBe(false)
    expect(shouldShowResultPreview(execution, undefined)).toBe(true)
  })

  it('formats statistics as a mean headline instead of a raw JSON dump', () => {
    const execution: AnalysisExecutionResponse = {
      resultHandleId: 'stats-result' as AnalysisExecutionResponse['resultHandleId'],
      outputs: [
        {
          kind: 'result',
          name: 'statistics',
          summary: {
            kind: 'collection',
            preview: {
              count: { preview: 4 },
              mean: { preview: 8.5, unit: 'a.u.' },
              minimum: { preview: 1 },
              maximum: { preview: 16 },
            },
          },
        },
      ],
      provenance: {},
      elapsedMilliseconds: 8,
    }
    expect(
      analysisResultHeadline({
        busy: false,
        tableOffset: 0,
        execution,
      }),
    ).toBe('Mean 8.500 a.u.')
  })

  it('formats AFM roughness as the results headline', () => {
    const execution: AnalysisExecutionResponse = {
      resultHandleId: 'surface-result' as AnalysisExecutionResponse['resultHandleId'],
      outputs: [
        { kind: 'dataset', name: 'corrected', descriptor: {} },
        {
          kind: 'result',
          name: 'roughness',
          summary: {
            kind: 'collection',
            preview: {
              Ra: { preview: 1.25, unit: 'nm' },
              Rq: { preview: 1.5, unit: 'nm' },
              Rz: { preview: 4, unit: 'nm' },
            },
          },
        },
      ],
      provenance: {},
      elapsedMilliseconds: 40,
    }
    expect(formatRoughnessHeadline(execution)).toBe('Rq 1.500 nm · Ra 1.250 nm · Rz 4 nm')
    expect(
      analysisResultHeadline({
        busy: false,
        tableOffset: 0,
        execution,
      }),
    ).toBe('Rq 1.500 nm · Ra 1.250 nm · Rz 4 nm')
  })

  it('names connected regions and their threshold, and keeps the name of counted particles', () => {
    const regions = connectedComponentsGraph({
      component: 0,
      threshold: 46_260,
      mode: 'greater-than',
      selection,
      connectivity: 8,
    })
    expect(connectedRegionRule(regions)).toBe('Threshold: greater than 46\u2009260.')
    expect(
      connectedRegionRule(
        connectedComponentsGraph({
          component: 0,
          threshold: 1.35e-6,
          mode: 'less-than-or-equal',
          selection,
          connectivity: 4,
        }),
      ),
    ).toBe('Threshold: less than or equal to 0.00000135.')
    // Two limits that select different pixels never read the same.
    const rule = (threshold: number) =>
      connectedRegionRule(
        connectedComponentsGraph({
          component: 0,
          threshold,
          mode: 'greater-than',
          selection,
          connectivity: 8,
        }),
      )
    expect(rule(0.3)).toBe('Threshold: greater than 0.3.')
    expect(rule(0.1 * 3)).toBe('Threshold: greater than 0.30000000000000004.')
    // The particle workflow filters and measures the regions, so its objects are not plain regions.
    expect(
      connectedRegionRule({
        ...regions,
        outputs: [
          { name: 'objects', source: { kind: 'node', nodeId: 'threshold', output: 'objects' } },
        ],
      }),
    ).toBeUndefined()
    expect(connectedRegionRule(statisticsGraph(selection, 0))).toBeUndefined()
  })

  it('says what the objects of a count are, and never that they are particles', () => {
    const note = (settings: Partial<typeof DEFAULT_PARTICLE_WORKFLOW>) =>
      foundObjectsNote(
        particleAnalysisGraph({
          ...DEFAULT_PARTICLE_WORKFLOW,
          ...settings,
          component: 0,
          selection,
        }),
      )
    const look = 'Look at the image to see if each one is a particle.'
    expect(note({})).toBe(`Connected bright pixels above the threshold. ${look}`)
    expect(note({ polarity: 'dark' })).toBe(`Connected dark pixels below the threshold. ${look}`)
    expect(note({ watershed: true })).toBe(
      `Connected bright pixels above the threshold, split where two seem to touch. ${look}`,
    )
    // "My own values" are two limits, and bright means between them.
    expect(note({ thresholdMethod: 'manual' })).toBe(
      `Connected pixels between the two values. ${look}`,
    )
    expect(note({ thresholdMethod: 'manual', polarity: 'dark' })).toBe(
      `Connected pixels outside of the two values. ${look}`,
    )
    expect(foundObjectsNote(statisticsGraph(selection, 0))).toBeUndefined()

    const table = {
      columns: [],
      rowCount: 0,
      totalRows: 571,
      offset: 0,
    } as unknown as AnalysisTablePage
    const execution = { resultHandleId: 'r', outputs: [], warnings: [], elapsedMilliseconds: 8 }
    const headline = (tableRows: number) =>
      analysisResultHeadline({
        busy: false,
        tableOffset: 0,
        execution: execution as unknown as AnalysisExecutionResponse,
        table,
        tableRows,
      })
    expect(headline(571)).toBe('571 objects found')
    expect(headline(1)).toBe('1 object found')
  })

  it('shortens batch source identities to a filename or reader label', () => {
    expect(formatBatchSourceIdentity('local-file:batch-a.gsf:12384:1')).toBe('batch-a.gsf')
    expect(
      formatBatchSourceIdentity(
        JSON.stringify({
          kind: 'scientific-dataset',
          reader: { id: 'purejsimage/gsf', version: '1.0.0' },
          resources: [{ id: 'batch-a.gsf' }],
        }),
      ),
    ).toBe('batch-a.gsf · gsf')
  })

  it('defaults the AFM height profile to the included rectangle, not a 256-pixel corner', () => {
    expect(surfaceProfileEndpoints(1024, 768)).toEqual({
      profileX0: 0,
      profileY0: 0,
      profileX1: 1023,
      profileY1: 767,
    })
    expect(surfaceProfileEndpoints(1024, 768, { x: 10, y: 20, width: 200, height: 80 })).toEqual({
      profileX0: 10,
      profileY0: 20,
      profileX1: 209,
      profileY1: 99,
    })
  })
})
