import type { AnalysisDryRunResponse, OpenedDatasetDescriptor } from '@pji-workbench/contracts'
import {
  connectedComponentsGraph,
  DEFAULT_PARTICLE_WORKFLOW,
  particleAnalysisGraph,
  thresholdGraph,
} from '@pji-workbench/domain-science'
import type { WorkspaceSnapshot } from '@pji-workbench/workspace'
import {
  applyWorkspaceCommand,
  createEmptyWorkspace,
  workspaceCommand,
} from '@pji-workbench/workspace'
import { describe, expect, it } from 'vitest'
import { PARTICLE_WHOLE_PLANE_ID } from '../src/app/plane-regions.js'
import {
  overlayOfSteps,
  planProblem,
  savedRegion,
  stepsMutations,
  stepsNotRun,
} from '../src/app/saved-steps.js'
import type { ViewportRoi } from '../src/ScientificViewport.js'

const selection = { displayAxes: ['x', 'y'], fixedIndices: [], resolutionLevel: 0 } as const
const dataset = {
  selection,
  dataset: {
    axes: [
      { id: 'x', length: 60 },
      { id: 'y', length: 40 },
    ],
  },
} as unknown as OpenedDatasetDescriptor
const roi = {
  schemaVersion: 1,
  id: 'r1',
  name: 'Rectangle 1',
  axisIds: ['x', 'y'],
  fixedIndices: [],
  coordinateSpace: 'pixel',
  geometry: { kind: 'rectangle', x: 1, y: 2, width: 3, height: 4 },
} as unknown as ViewportRoi
const particles = particleAnalysisGraph({
  ...DEFAULT_PARTICLE_WORKFLOW,
  component: 0,
  selection,
} as Parameters<typeof particleAnalysisGraph>[0])
const regions = connectedComponentsGraph({
  component: 0,
  threshold: 5,
  mode: 'greater-than',
  selection,
  connectivity: 8,
})
const threshold = thresholdGraph({ component: 0, threshold: 5, mode: 'greater-than' })

const run = (
  snapshot: WorkspaceSnapshot,
  graph: WorkspaceSnapshot['analysis']['graph'],
  region?: ViewportRoi,
): WorkspaceSnapshot =>
  stepsMutations(graph, region).reduce(
    (current, mutation) =>
      applyWorkspaceCommand(
        current,
        workspaceCommand(current, 'c', '1970-01-01T00:00:00.000Z', mutation),
      ).snapshot,
    snapshot,
  )

describe('the steps of a saved project', () => {
  const empty = createEmptyWorkspace()

  it('keep the region that they read, also after the region is gone', () => {
    const counted = run(empty, particles, roi)
    expect(counted.analysis.graph).toEqual(particles)
    expect(counted.analysis.roiSet.rois).toEqual([])
    expect(savedRegion(counted, dataset)).toEqual(roi)
    // The next steps read no region, and nothing of the old ones stays.
    const next = run(counted, regions)
    expect(next.analysis.bindings).toEqual([])
    expect(savedRegion(next, dataset)).toBeUndefined()
  })

  it('read the whole image in a project from before, unless it has a region', () => {
    const before: WorkspaceSnapshot = {
      ...empty,
      analysis: { ...empty.analysis, graph: particles },
    }
    expect(savedRegion(before, dataset)).toMatchObject({
      id: PARTICLE_WHOLE_PLANE_ID,
      geometry: { kind: 'rectangle', x: 0, y: 0, width: 60, height: 40 },
    })
    const withRegion = {
      ...before,
      analysis: { ...before.analysis, roiSet: { schemaVersion: 1, rois: [roi] } },
    } as WorkspaceSnapshot
    expect(() => savedRegion(withRegion, dataset)).toThrow(
      'The project does not say if they read the whole image or a region.',
    )
  })

  it('are named with a reason when they do not run', () => {
    expect(stepsNotRun(threshold, 'Why.')).toEqual({
      ran: false,
      text: 'The saved steps did not run (Threshold). Why. Run them again in the Analysis tab.',
    })
    const { text } = stepsNotRun(particles, 'Why.') as { text: string }
    expect(text).toMatch(
      /^The saved steps did not run \([^,]+, [^,]+, [^,]+ and \d+ more\)\. Why\./u,
    )
    const plan = (issues: AnalysisDryRunResponse['issues']) =>
      planProblem({ valid: false, issues, warnings: [], plan: null })
    expect(plan([{ message: 'Component 9 does not exist.' }])).toBe('Component 9 does not exist.')
    expect(plan([])).toBe('They do not fit this image any more.')
  })

  it('draw counted objects over the image, and show a new image alone', () => {
    expect(overlayOfSteps(particles)).toEqual({ output: 'labels', tableOutput: 'objects' })
    expect(overlayOfSteps(regions)).toEqual({ output: 'labels' })
    expect(overlayOfSteps(threshold)).toBeUndefined()
  })
})
