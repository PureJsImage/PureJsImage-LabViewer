import { describe, expect, it } from 'vitest'
import { KEY_HELP } from '../src/app/key-help.js'
import { imageKey } from '../src/app/keys.js'
import { moveRegion, regionInTheMiddle } from '../src/region-editing.js'

const press = (key: string, held: Partial<Parameters<typeof imageKey>[0]> = {}) =>
  imageKey({ key, ctrlKey: false, metaKey: false, altKey: false, ...held })

describe('single keys for the image', () => {
  it('choose a tool, zoom, go through the planes and close the spectrum', () => {
    expect(['v', 'p', 'L', 'r', 'e', 'g'].map((key) => press(key))).toEqual(
      ['select', 'point', 'line', 'rectangle', 'ellipse', 'polygon'].map((tool) => ({
        kind: 'tool',
        tool,
      })),
    )
    expect(press('+')).toEqual({ kind: 'zoom', factor: 1.25 })
    expect(press('-')).toEqual({ kind: 'zoom', factor: 0.8 })
    expect(press(']')).toEqual(press('PageDown'))
    expect(press('[')).toEqual({ kind: 'plane', step: -1 })
    expect(press('s')).toEqual({ kind: 'close-spectrum' })
  })

  it('leave every key with Ctrl, Alt or the command key to the program', () => {
    for (const held of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }])
      for (const key of ['v', 'p', 's', '+']) expect(press(key, held)).toBeUndefined()
    expect(press('x')).toBeUndefined()
  })

  it('stand in the help, each one once in its group', () => {
    for (const { keys } of KEY_HELP)
      expect(new Set(keys.map(([key]) => key)).size).toBe(keys.length)
  })
})

const image = { width: 100, height: 80 }

describe('regions without a mouse', () => {
  it('move as a whole and stop at the edge of the image', () => {
    const box = { kind: 'rectangle', x: 90, y: 1, width: 9, height: 10 } as const
    expect(moveRegion(box, { x: 1, y: -1 }, image)).toEqual({ ...box, x: 91, y: 0 })
    expect(moveRegion(box, { x: 5, y: -5 }, image)).toEqual({ ...box, x: 91, y: 0 })
    const point = { kind: 'point', point: { x: 99, y: 5 } } as const
    expect(moveRegion(point, { x: 1, y: 0 }, image)).toEqual(point)
    expect(moveRegion(point, { x: -1, y: 1 }, image)).toEqual({
      kind: 'point',
      point: { x: 98, y: 6 },
    })
    expect(
      moveRegion(
        { kind: 'ellipse', center: { x: 10, y: 10 }, radiusX: 10, radiusY: 5 },
        { x: -1, y: 1 },
        image,
      ),
    ).toEqual({ kind: 'ellipse', center: { x: 10, y: 11 }, radiusX: 10, radiusY: 5 })
    const points = [
      { x: 0, y: 0 },
      { x: 4, y: 4 },
    ]
    expect(moveRegion({ kind: 'polyline', points }, { x: 1, y: 1 }, image)).toEqual({
      kind: 'polyline',
      points: [
        { x: 1, y: 1 },
        { x: 5, y: 5 },
      ],
    })
  })

  it('start in the middle of what is on the screen', () => {
    const view = { x: 20, y: 0, width: 80, height: 80 }
    expect(regionInTheMiddle('rectangle', view, image)).toEqual({
      kind: 'rectangle',
      x: 50,
      y: 30,
      width: 20,
      height: 20,
    })
    expect(regionInTheMiddle('point', view, image)).toEqual({
      kind: 'point',
      point: { x: 60, y: 40 },
    })
    expect(regionInTheMiddle('line', view, image)).toMatchObject({
      start: { x: 50, y: 40 },
      end: { x: 70, y: 40 },
    })
    expect(regionInTheMiddle('polygon', view, image)).toMatchObject({ kind: 'polygon' })
    expect(regionInTheMiddle('ellipse', view, image)).toMatchObject({ kind: 'ellipse' })
    expect(regionInTheMiddle('select', view, image)).toBeUndefined()
  })
})
