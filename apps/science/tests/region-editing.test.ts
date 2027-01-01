import { describe, expect, it } from 'vitest'
import {
  corneredRegion,
  drawnRegion,
  moveRegionHandle,
  type RegionGeometry,
  regionHandles,
} from '../src/region-editing.js'

const image = { width: 100, height: 80 }

describe('region editing', () => {
  it('puts rectangles on whole pixels inside the image', () => {
    expect(drawnRegion('rectangle', { x: 10.4, y: 20.6 }, { x: 30.5, y: 5.2 }, image)).toEqual({
      kind: 'rectangle',
      x: 10,
      y: 5,
      width: 21,
      height: 16,
    })
    expect(drawnRegion('rectangle', { x: -20, y: -3 }, { x: 500, y: 500 }, image)).toEqual({
      kind: 'rectangle',
      x: 0,
      y: 0,
      width: 100,
      height: 80,
    })
    // A very small movement still takes one pixel, also at the last edge.
    expect(drawnRegion('rectangle', { x: 99.8, y: 79.7 }, { x: 99.9, y: 79.9 }, image)).toEqual({
      kind: 'rectangle',
      x: 99,
      y: 79,
      width: 1,
      height: 1,
    })
    expect(drawnRegion('rectangle', { x: 120, y: 5 }, { x: 140, y: 20 }, image)).toBeUndefined()
    expect(drawnRegion('point', { x: 120, y: 5 }, { x: 120, y: 5 }, image)).toBeUndefined()
  })

  it('keeps the opposite corner when a corner moves', () => {
    const rectangle: RegionGeometry = { kind: 'rectangle', x: 10, y: 20, width: 30, height: 40 }
    expect(
      [0, 1, 2, 3].map((handle) =>
        moveRegionHandle(rectangle, handle, { x: 25.2, y: 35.4 }, image),
      ),
    ).toEqual([
      { kind: 'rectangle', x: 25, y: 35, width: 15, height: 25 },
      { kind: 'rectangle', x: 10, y: 35, width: 15, height: 25 },
      { kind: 'rectangle', x: 10, y: 20, width: 15, height: 15 },
      { kind: 'rectangle', x: 25, y: 20, width: 15, height: 15 },
    ])
  })

  it('keeps the opposite side when a side of an ellipse moves', () => {
    const ellipse: RegionGeometry = {
      kind: 'ellipse',
      center: { x: 50, y: 40 },
      radiusX: 20,
      radiusY: 10,
    }
    const handles = regionHandles(ellipse)
    for (const [handle, target] of [
      [0, { x: 10, y: 0 }],
      [1, { x: 0, y: 10 }],
      [2, { x: 90, y: 0 }],
      [3, { x: 0, y: 70 }],
    ] as const) {
      const moved = regionHandles(moveRegionHandle(ellipse, handle, target, image))
      const opposite = (handle + 2) % 4
      const axis = handle % 2 === 0 ? 'x' : 'y'
      expect(moved[handle]?.[axis]).toBeCloseTo(target[axis])
      expect(moved[opposite]?.[axis]).toBeCloseTo(handles[opposite]?.[axis] ?? Number.NaN)
      const other = axis === 'x' ? 'y' : 'x'
      expect(moved[handle]?.[other]).toBeCloseTo(handles[handle]?.[other] ?? Number.NaN)
    }
  })

  it('moves one corner of a line, polyline and polygon', () => {
    const points = [
      { x: 1, y: 2 },
      { x: 30, y: 4 },
      { x: 20, y: 50 },
    ]
    for (const kind of ['polyline', 'polygon'] as const)
      expect(moveRegionHandle({ kind, points }, 1, { x: 200, y: 7 }, image)).toEqual({
        kind,
        points: [points[0], { x: 100, y: 7 }, points[2]],
      })
    const line: RegionGeometry = {
      kind: 'line-segment',
      start: { x: 1, y: 1 },
      end: { x: 9, y: 9 },
    }
    expect(moveRegionHandle(line, 1, { x: 5, y: 2 }, image)).toEqual({
      ...line,
      end: { x: 5, y: 2 },
    })
  })

  it('shows a polygon as a line until it has three corners', () => {
    const corners = [
      { x: 1, y: 1 },
      { x: 9, y: 1 },
      { x: 5, y: 9 },
    ]
    expect(corneredRegion('polygon', corners.slice(0, 2), image).kind).toBe('polyline')
    expect(corneredRegion('polygon', corners, image)).toEqual({ kind: 'polygon', points: corners })
    expect(corneredRegion('polyline', corners, image)).toEqual({
      kind: 'polyline',
      points: corners,
    })
  })
})
