import type { DatasetDescriptor } from '@pji-workbench/contracts'
import {
  createEmptyWorkspace,
  type DatasetReferenceId,
  type SemanticSourceId,
  type SourceIdentityDecision,
  type WorkspaceSnapshot,
} from '@pji-workbench/workspace'
import { describe, expect, it } from 'vitest'
import { openedAgainNote, projectReadNow } from '../src/app/saved-counts.js'

const sourceId = 'source' as SemanticSourceId
const datasetId = 'dataset' as DatasetReferenceId
const WIDTH = 5
const HEIGHT = 4

type Geometry = WorkspaceSnapshot['analysis']['roiSet']['rois'][number]['geometry']
type Identity = WorkspaceSnapshot['sources'][number]['identity']

const identity = (id: string, version: string): Identity => ({
  kind: 'scientific-dataset',
  source: { resourceId: 'scan', contentHash: 'sha256:00' },
  reader: { id, version },
  datasetId: 'image',
})

const updated = (id: string, from = '1.0.0'): SourceIdentityDecision => ({
  kind: 'reader-updated',
  expected: identity(id, from),
  actual: identity(id, '1.1.0'),
  message: 'Another version reads the file now.',
})

/** A scan whose positions grow or fall from row to row. */
const scan = (stepY: number): DatasetDescriptor =>
  ({
    id: 'image',
    identity: identity('purejsimage/jpk', '1.0.0'),
    sampleType: 'float32',
    axes: [
      ['x', WIDTH, 2],
      ['y', HEIGHT, stepY],
    ].map(([id, length, step]) => ({
      id,
      kind: 'space',
      length,
      unit: 'nm',
      coordinates: { type: 'linear', origin: 0, step },
    })),
    components: [{ id: 'value', kind: 'scalar' }],
    levels: [],
    capabilities: {},
  }) as unknown as DatasetDescriptor

function project(...geometries: readonly Geometry[]): WorkspaceSnapshot {
  const empty = createEmptyWorkspace('Scan')
  const plane = { displayAxes: ['x', 'y'], fixedIndices: [] } as const
  return {
    ...empty,
    sources: [{ id: sourceId }] as unknown as WorkspaceSnapshot['sources'],
    datasets: [
      {
        id: datasetId,
        sourceId,
        datasetId: 'image',
        identity: identity('purejsimage/jpk', '1.0.0'),
        descriptor: scan(2),
      },
    ],
    active: { sourceId, datasetReferenceId: datasetId, plane, component: 0 },
    analysis: {
      ...empty.analysis,
      roiSet: {
        schemaVersion: 1,
        rois: geometries.map((geometry, index) => ({
          schemaVersion: 1,
          id: `region-${index}`,
          axisIds: plane.displayAxes,
          fixedIndices: [],
          coordinateSpace: 'pixel',
          geometry,
        })),
      },
    },
  }
}

const geometries = ({ analysis }: WorkspaceSnapshot): readonly Geometry[] =>
  analysis.roiSet.rois.map(({ geometry }) => geometry)

describe('a project whose reader gives the rows in the opposite order now', () => {
  const ROWS_TURNED =
    'This version shows the top line of the scan first, so the rows are in the opposite order now.'

  it('keeps each region on the same samples', () => {
    const saved = project(
      { kind: 'point', point: { x: 2, y: 1 } },
      { kind: 'point', point: { x: 2.5, y: 0.25 } },
      { kind: 'rectangle', x: 1, y: 0, width: 2, height: 3 },
      { kind: 'ellipse', center: { x: 2, y: 1 }, radiusX: 2, radiusY: 1 },
      { kind: 'line-segment', start: { x: 0.5, y: 0.5 }, end: { x: 4.5, y: 2.5 } },
      {
        kind: 'polygon',
        points: [
          { x: 0, y: 0 },
          { x: 4, y: 0 },
          { x: 0, y: 4 },
        ],
      },
    )
    const read = projectReadNow(saved, scan(-2), updated('purejsimage/jpk'))
    const now = geometries(read.snapshot)
    expect(now).toEqual([
      { kind: 'point', point: { x: 2, y: 2 } },
      { kind: 'point', point: { x: 2.5, y: 3.25 } },
      { kind: 'rectangle', x: 1, y: 1, width: 2, height: 3 },
      { kind: 'ellipse', center: { x: 2, y: 3 }, radiusX: 2, radiusY: 1 },
      { kind: 'line-segment', start: { x: 0.5, y: 3.5 }, end: { x: 4.5, y: 1.5 } },
      {
        kind: 'polygon',
        points: [
          { x: 0, y: 4 },
          { x: 4, y: 4 },
          { x: 0, y: 0 },
        ],
      },
    ])
    expect(openedAgainNote(read.changes)).toBe(
      `Another version reads the file now. ${ROWS_TURNED} The saved regions were turned with the image.`,
    )

    // Only once, also when the project is opened again before it was saved.
    const again = projectReadNow(read.snapshot, scan(-2), updated('purejsimage/jpk'))
    expect(geometries(again.snapshot)).toEqual(now)
  })

  it('only says it when a region can lie elsewhere', () => {
    const point = { kind: 'point', point: { x: 2, y: 1 } } as const
    const saved = project(point)
    const other: WorkspaceSnapshot = {
      ...saved,
      analysis: {
        ...saved.analysis,
        roiSet: {
          ...saved.analysis.roiSet,
          rois: saved.analysis.roiSet.rois.map((region) => ({ ...region, axisIds: ['x', 'bias'] })),
        },
      },
    }
    const read = projectReadNow(other, scan(-2), updated('purejsimage/nanonis-3ds'))
    expect(geometries(read.snapshot)).toEqual([point])
    expect(read.changes.slice(1)).toEqual([
      ROWS_TURNED,
      'Regions keep their pixel positions, so check them against the image.',
    ])
    // Version 1.0.0 turned some channels of these files, and the project does not say which.
    const unsure = projectReadNow(saved, scan(-2), updated('purejsimage/nanoscope'))
    expect(geometries(unsure.snapshot)).toEqual([point])
    expect(unsure.changes[1]).toBe(
      'This version shows some scans turned or mirrored, compared to the version before.',
    )
  })

  it('leaves other files alone', () => {
    const saved = project({ kind: 'point', point: { x: 2, y: 1 } })
    for (const [opened, decision] of [
      [scan(-2), updated('purejsimage/gsf')],
      [scan(-2), updated('purejsimage/jpk', '1.1.0')],
      // A file that stores its top line first.
      [scan(2), updated('purejsimage/jpk')],
      [scan(-2), undefined],
    ] as const) {
      const read = projectReadNow(saved, opened, decision)
      expect(read.snapshot).toBe(saved)
      expect(read.changes.join(' ')).not.toContain('opposite order')
    }
  })
})
