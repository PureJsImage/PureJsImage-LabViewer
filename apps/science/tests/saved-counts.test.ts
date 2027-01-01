import type { DatasetDescriptor, DisplayMapping } from '@pji-workbench/contracts'
import { thresholdGraph } from '@pji-workbench/domain-science'
import {
  createEmptyWorkspace,
  type DatasetReferenceId,
  type LayerId,
  type SemanticSourceId,
  type WorkspaceSnapshot,
} from '@pji-workbench/workspace'
import { describe, expect, it } from 'vitest'
import { projectWithValues } from '../src/app/saved-counts.js'

const sourceId = 'source' as SemanticSourceId
const datasetId = 'dataset' as DatasetReferenceId
const identity = { kind: 'application-defined', namespace: 'test', value: 'file' } as const
const selection = { displayAxes: ['y', 'x'], fixedIndices: [] } as const

const file = (storedCounts?: { scale: number; offset: number }): DatasetDescriptor => ({
  id: 'image',
  identity,
  sampleType: storedCounts === undefined ? 'int16' : 'float64',
  axes: [],
  components: [
    storedCounts === undefined
      ? { id: 'value', kind: 'scalar' }
      : { id: 'value', kind: 'scalar', unit: 'nm', storedCounts },
  ],
  levels: [],
  capabilities: {} as DatasetDescriptor['capabilities'],
})

type Graph = WorkspaceSnapshot['analysis']['graph']
const above = (threshold: number, mode: Parameters<typeof thresholdGraph>[0]['mode']): Graph =>
  thresholdGraph({ component: 0, threshold, mode })

function project(descriptor: DatasetDescriptor, graph: Graph, mapping: DisplayMapping) {
  const empty = createEmptyWorkspace('Heights')
  return {
    ...empty,
    datasets: [{ id: datasetId, sourceId, datasetId: 'image', identity, descriptor }],
    active: { sourceId, datasetReferenceId: datasetId, plane: selection, component: 0 },
    layers: [
      {
        id: 'layer' as LayerId,
        datasetReferenceId: datasetId,
        label: 'Heights',
        visible: true,
        opacity: 1,
        mapping,
        palette: 'gray',
      },
    ],
    analysis: { ...empty.analysis, graph },
  } satisfies WorkspaceSnapshot
}

const limits = { mode: 'linear', range: 'manual', minimum: 2, maximum: 12 } as const
const threshold = ({ snapshot }: { snapshot: WorkspaceSnapshot }): unknown =>
  snapshot.analysis.graph.nodes[0]?.parameters

describe('a project that was saved with the counts of a file', () => {
  it('has the same limits in values, and only once', () => {
    const opened = file({ scale: 0.5, offset: 10 })
    const result = projectWithValues(
      project(file(), above(4, 'greater-than-or-equal'), limits),
      opened,
    )
    if (result === undefined) throw new Error('Nothing was converted.')
    expect(threshold(result)).toEqual({ mode: 'greater-or-equal', component: 0, threshold: 12 })
    expect(result.snapshot.layers[0]?.mapping).toMatchObject({ minimum: 11, maximum: 16 })
    expect(result.text).toBe(
      'This project was saved when the Lab showed the stored counts of this file. It shows the values now, in nm. The saved contrast and threshold were converted to values.',
    )
    expect(projectWithValues(result.snapshot, opened)).toBeUndefined()
  })

  it('turns the comparison when a larger count is a smaller value', () => {
    const counts = [-3, 0, 4, 5, 9]
    const rule = { scale: -0.1, offset: 3 }
    const result = projectWithValues(project(file(), above(4, 'greater-than'), limits), file(rule))
    if (result === undefined) throw new Error('Nothing was converted.')
    const { mode, threshold: limit } = threshold(result) as { mode: string; threshold: number }
    expect(mode).toBe('less-than')
    expect(counts.filter((count) => count * rule.scale + rule.offset < limit)).toEqual(
      counts.filter((count) => count > 4),
    )
    const mapping = result.snapshot.layers[0]?.mapping
    expect(mapping?.minimum).toBeCloseTo(1.8)
    expect(mapping?.maximum).toBeCloseTo(2.8)
    expect(result.text).toContain(
      'Larger counts are smaller values here, so bright and dark have changed places.',
    )
  })

  it('takes an analysis out when its limits have no exact form in values', () => {
    const other = above(20, 'greater-than')
    const graph: Graph = {
      ...other,
      nodes: other.nodes.map((node) => ({ ...node, operation: { id: 'other', version: 1 } })),
    }
    const result = projectWithValues(
      project(file(), graph, { mode: 'linear', range: 'auto' }),
      file({ scale: 0.5, offset: 10 }),
    )
    expect(result?.snapshot.analysis.graph.nodes).toEqual([])
    expect(result?.text).toContain('The saved analysis has limits in counts, so it was taken out.')
  })

  it('leaves a project alone that was saved with values, or whose file has no scale', () => {
    const graph = above(20, 'greater-than')
    const scaled = file({ scale: 0.5, offset: 10 })
    expect(projectWithValues(project(scaled, graph, limits), scaled)).toBeUndefined()
    expect(projectWithValues(project(file(), graph, limits), file())).toBeUndefined()
  })
})
