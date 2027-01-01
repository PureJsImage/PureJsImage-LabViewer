import type { DatasetDescriptor, PlaneSelection } from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'
import {
  atLevel,
  axesOfLevel,
  inFullImage,
  levelGrid,
} from '../src/features/measure/image-level.js'

type Axis = DatasetDescriptor['axes'][number]
type Level = DatasetDescriptor['levels'][number]

const linear = (origin: number, step: number): Axis['coordinates'] => ({
  type: 'linear',
  origin,
  step,
})
const axis = (id: string, length: number, coordinates: Axis['coordinates']): Axis => ({
  id,
  kind: 'space',
  length,
  coordinates,
  ...(coordinates.type === 'linear' ? { unit: 'µm' } : {}),
})
const level = (number: number, x: number, y: number, step?: readonly [number, number]): Level => ({
  level: number,
  axisLengths: [
    { axisId: 'x', length: x },
    { axisId: 'y', length: y },
  ],
  ...(step === undefined
    ? {}
    : {
        axisCoordinates: [
          { axisId: 'x', coordinates: linear(...step) },
          { axisId: 'y', coordinates: linear(...step) },
        ],
      }),
})
const plane = (resolutionLevel: number): PlaneSelection => ({
  displayAxes: ['x', 'y'],
  fixedIndices: [],
  resolutionLevel,
})

const file = {
  axes: [axis('x', 16, linear(0, 0.5)), axis('y', 16, linear(0, 0.5))],
  levels: [level(0, 16, 16, [0, 0.5]), level(1, 8, 8, [0.25, 1]), level(2, 4, 4, [0, 2])],
}

describe('resolution levels', () => {
  it('needs nothing for the full image', () => {
    expect(levelGrid(file, plane(0))).toBeUndefined()
    // The result of an analysis has no level 7.
    expect(levelGrid(file, plane(7))).toBeUndefined()
    const region = { kind: 'point', point: { x: 1, y: 2 } } as const
    expect(atLevel(region, undefined)).toBe(region)
    expect(inFullImage(region, undefined)).toBe(region)
  })

  it.each([1, 2])('puts the edges of level %i on the edges of the full image', (number) => {
    const grid = levelGrid(file, plane(number))
    const factor = 2 ** number
    expect(grid?.across).toEqual({ scale: factor, offset: 0, length: 16 })
    if (grid === undefined) return
    const [x] = axesOfLevel(file.axes, ['x', 'y'], grid)
    // The middle of the first pixel: half a pixel of the level from the edge at -0.25 µm.
    expect(x?.coordinates).toEqual(linear(-0.25 + factor / 4, factor / 2))
  })

  it('follows a translation that is not half a pixel', () => {
    // The level was made from every second pixel, and not from blocks.
    const thinned = { ...file, levels: [level(0, 16, 16), level(1, 8, 8, [0.1, 1])] }
    const grid = levelGrid(thinned, plane(1))
    expect(grid?.across.offset).toBeCloseTo(-0.3, 12)
  })

  it('uses the sizes when the file has no step for a level, or one that cannot be right', () => {
    const noUnit = {
      axes: [axis('x', 257, { type: 'index' }), axis('y', 100, { type: 'index' })],
      levels: [level(0, 257, 100), level(1, 128, 50), level(2, 40, 50)],
    }
    expect(levelGrid(noUnit, plane(1))).toMatchObject({
      across: { scale: 2, offset: 0 },
      down: { scale: 2, offset: 0 },
    })
    expect(levelGrid(noUnit, plane(2))?.across.scale).toBeCloseTo(6.425, 12)
    const wrong = { ...file, levels: [level(0, 16, 16), level(1, 8, 8, [0, 0.5])] }
    expect(levelGrid(wrong, plane(1))?.across).toEqual({ scale: 2, offset: 0, length: 16 })
    const far = { ...file, levels: [level(0, 16, 16), level(1, 8, 8, [40, 1])] }
    expect(levelGrid(far, plane(1))?.across).toEqual({ scale: 2, offset: 0, length: 16 })
  })

  it('brings each shape to the full image and back', () => {
    const grid = levelGrid(file, plane(1))
    for (const [shown, full] of [
      [
        { kind: 'point', point: { x: 1.5, y: 2 } },
        { kind: 'point', point: { x: 3, y: 4 } },
      ],
      [
        { kind: 'line-segment', start: { x: 0, y: 1 }, end: { x: 2.5, y: 1 } },
        { kind: 'line-segment', start: { x: 0, y: 2 }, end: { x: 5, y: 2 } },
      ],
      [
        {
          kind: 'polygon',
          points: [
            { x: 1, y: 1 },
            { x: 3, y: 1 },
            { x: 2, y: 2.5 },
          ],
        },
        {
          kind: 'polygon',
          points: [
            { x: 2, y: 2 },
            { x: 6, y: 2 },
            { x: 4, y: 5 },
          ],
        },
      ],
      [
        { kind: 'rectangle', x: 1, y: 2, width: 3, height: 4 },
        { kind: 'rectangle', x: 2, y: 4, width: 6, height: 8 },
      ],
      [
        { kind: 'ellipse', center: { x: 3, y: 2 }, radiusX: 1.5, radiusY: 1 },
        { kind: 'ellipse', center: { x: 6, y: 4 }, radiusX: 3, radiusY: 2 },
      ],
    ] as const) {
      expect(inFullImage(shown, grid)).toEqual(full)
      expect(atLevel(full, grid)).toEqual(shown)
    }
  })

  it('keeps the whole image inside of the full image, and edges on whole pixels', () => {
    const odd = {
      axes: [axis('x', 15, { type: 'index' }), axis('y', 15, { type: 'index' })],
      levels: [level(0, 15, 15), level(1, 8, 8)],
    }
    expect(
      inFullImage({ kind: 'rectangle', x: 1, y: 0, width: 7, height: 8 }, levelGrid(odd, plane(1))),
    ).toEqual({ kind: 'rectangle', x: 2, y: 0, width: 13, height: 15 })
  })

  it('does not move the edges that a person leaves alone', () => {
    const grid = levelGrid(file, plane(1))
    const before = { kind: 'rectangle', x: 3, y: 3, width: 8, height: 6 } as const
    // At this level the edges are at 1.5, 1.5, 5.5 and 4.5. Only the lower right corner moved.
    expect(
      inFullImage({ kind: 'rectangle', x: 2, y: 2, width: 5, height: 4 }, grid, before),
    ).toEqual({ kind: 'rectangle', x: 3, y: 3, width: 11, height: 9 })
    const line = { kind: 'line-segment', start: { x: 1 / 3, y: 5 }, end: { x: 9, y: 9 } } as const
    const shown = atLevel(line, grid)
    if (shown.kind !== 'line-segment') throw new Error('not a line')
    expect(inFullImage({ ...shown, end: { x: 5, y: 5 } }, grid, line)).toEqual({
      ...line,
      end: { x: 10, y: 10 },
    })
  })
})
