import { describe, expect, it } from 'vitest'
import { citedMark } from '../src/app/center-slots.js'
import { drawMark, drawScaleBar, type ImageMark, type TagBox } from '../src/image-marks.js'

const AREA = { width: 400, height: 300 }

/** A canvas that writes down each line and text with the colors of that moment. */
function recorder() {
  const strokes: { color: unknown; dash: readonly number[] }[] = []
  const texts: { text: string; x: number; y: number; color: unknown; align: string }[] = []
  const boxes: { x: number; y: number; width: number; height: number }[] = []
  let dash: readonly number[] = []
  let handles = 0
  const nothing = () => undefined
  const countHandle = () => {
    handles += 1
  }
  const context = {
    fillStyle: '' as string | CanvasGradient | CanvasPattern,
    strokeStyle: '' as string | CanvasGradient | CanvasPattern,
    font: '',
    lineWidth: 1,
    textAlign: 'left' as CanvasTextAlign,
    textBaseline: 'middle' as CanvasTextBaseline,
    arc: countHandle,
    beginPath: nothing,
    closePath: nothing,
    ellipse: nothing,
    fill: nothing,
    fillRect: nothing,
    lineTo: nothing,
    moveTo: nothing,
    rect: countHandle,
    restore: nothing,
    save: nothing,
    fillText: (text: string, x: number, y: number) =>
      void texts.push({ text, x, y, color: context.fillStyle, align: context.textAlign }),
    measureText: (text: string) => ({ width: text.length * 6 }) as TextMetrics,
    roundRect: (x: number, y: number, width: number, height: number) =>
      void boxes.push({ x, y, width, height }),
    setLineDash: (next: Iterable<number>) => {
      dash = [...next]
    },
    stroke: () => void strokes.push({ color: context.strokeStyle, dash }),
  }
  return { context, strokes, texts, boxes, handles: () => handles }
}

const mark = (input: Partial<ImageMark>): ImageMark => ({
  id: 'mark',
  kind: 'rectangle',
  points: [],
  selected: false,
  style: 'region',
  label: 'Region 1',
  ...input,
})
const CORNERS = [
  { x: 100, y: 100 },
  { x: 180, y: 100 },
  { x: 180, y: 160 },
  { x: 100, y: 160 },
]

describe('marks on the image', () => {
  it('writes the name at the same place before and after the scale bar', () => {
    const canvas = recorder()
    drawMark(canvas.context, mark({}), CORNERS, AREA)
    // The scale centers its text. A canvas that is not restored would keep that.
    drawScaleBar(canvas.context, { worldLength: 40, screenLength: 80, label: '2 nm' }, AREA)
    drawMark(canvas.context, mark({}), CORNERS, AREA)
    const names = canvas.texts.filter(({ text }) => text === 'Region 1')
    expect(names).toHaveLength(2)
    expect(names[1]).toEqual(names[0])
    expect(names[0]?.align).toBe('left')
  })

  it('puts the names of a result beside each other, and leaves out those without room', () => {
    const canvas = recorder()
    const taken: TagBox[] = []
    // Peaks near the middle of a transform, closer together than their names are wide.
    for (let index = 0; index < 12; index += 1) {
      const x = 140 + (index % 4) * 36
      const y = 120 + Math.floor(index / 4) * 30
      const corners = [
        { x, y },
        { x: x + 4, y },
        { x: x + 4, y: y + 4 },
        { x, y: y + 4 },
      ]
      const peak = mark({ label: `d 0.20${index} nm`, style: 'result' })
      drawMark(canvas.context, peak, corners, AREA, taken)
    }
    expect(canvas.boxes.length).toBeGreaterThan(3)
    expect(canvas.boxes.length).toBeLessThan(12)
    // The strongest peak comes first and keeps its usual place.
    expect(canvas.boxes[0]).toMatchObject({ x: 140, y: 94 })
    for (const [index, a] of canvas.boxes.entries())
      for (const b of canvas.boxes.slice(index + 1))
        expect(
          a.x + a.width <= b.x ||
            b.x + b.width <= a.x ||
            a.y + a.height <= b.y ||
            b.y + b.height <= a.y,
        ).toBe(true)

    // Two regions beside each other, whose names are wider than both.
    const regions: TagBox[] = []
    drawMark(canvas.context, mark({ note: 'Mean 956.6 nm' }), CORNERS, AREA, regions)
    const beside = CORNERS.map(({ x, y }) => ({ x: x - 90, y }))
    drawMark(canvas.context, mark({ note: 'Mean 873.6 nm' }), beside, AREA, regions)
    expect(regions.map(({ x, y }) => [x, y])).toEqual([
      [100, 74],
      [10, 166],
    ])

    // The name of a region is never left out. A person gave it.
    const before = canvas.texts.length
    drawMark(canvas.context, mark({}), CORNERS, AREA, [
      { x: 0, y: 0, width: AREA.width, height: AREA.height },
    ])
    expect(canvas.texts.length).toBe(before + 1)
  })

  it('keeps the name of a mark inside the image area', () => {
    for (const [dx, dy] of [
      [-120, -120],
      [390, 290],
      [0, 0],
    ] as const) {
      const canvas = recorder()
      const points = CORNERS.map(({ x, y }) => ({ x: x + dx, y: y + dy }))
      drawMark(canvas.context, mark({ note: 'Mean 953.6 nm' }), points, AREA)
      const [box] = canvas.boxes
      if (box === undefined) throw new Error('The name has no box.')
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(AREA.width)
      expect(box.y + box.height).toBeLessThanOrEqual(AREA.height)
      expect(canvas.texts.map(({ text }) => text)).toEqual(['Region 1', 'Mean 953.6 nm'])
    }
  })

  it('shows only the size while a region is drawn, in pixels below', () => {
    const canvas = recorder()
    const { label: _name, ...drawing } = mark({ note: '1.944 × 1.944 nm', below: '96 × 96 px' })
    drawMark(canvas.context, drawing, CORNERS, AREA)
    expect(canvas.texts.map(({ text, x }) => [text, x])).toEqual([
      ['1.944 × 1.944 nm', 106],
      ['96 × 96 px', 106],
    ])
    const [size, pixels] = canvas.texts
    expect(pixels?.y).toBeGreaterThan(size?.y ?? Number.POSITIVE_INFINITY)
    const [box] = canvas.boxes
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThan(100)
  })

  it('tells a changed place from a region without color alone', () => {
    const region = recorder()
    drawMark(region.context, mark({ selected: true }), CORNERS, AREA)
    const changed = recorder()
    drawMark(changed.context, mark({ style: 'mismatch', label: 'Cited place' }), CORNERS, AREA)
    expect(region.strokes.at(1)?.dash).toEqual([])
    expect(changed.strokes.at(1)?.dash).toEqual([6, 4])
    // Only a region of the project can be changed, so only it has handles.
    expect(region.handles()).toBe(4)
    expect(changed.handles()).toBe(0)
  })

  it('puts the scale bar in the corner at the bottom right', () => {
    const canvas = recorder()
    drawScaleBar(canvas.context, { worldLength: 40, screenLength: 80, label: '2 nm' }, AREA)
    expect(canvas.texts).toHaveLength(1)
    expect(canvas.texts[0]).toMatchObject({ text: '2 nm', x: 400 - 14 - 40 })
  })
})

describe('the place of a citation', () => {
  const place = { bounds: { x: 1, y: 2, width: 3, height: 4 }, note: 'Mean 953.6 nm now' }

  it('has no place before the file was read', () => {
    expect(citedMark(undefined)).toBeUndefined()
    for (const state of ['checking', 'file-needed', 'unreadable', 'newer-format'] as const)
      expect(citedMark({ state })).toBeUndefined()
  })

  it('is confirmed only by a clear yes', () => {
    expect(citedMark({ state: 'yes', place })).toMatchObject({ ...place, confirmed: true })
    expect(citedMark({ state: 'unclear', place })).toMatchObject({ confirmed: false })
    expect(citedMark({ state: 'no', place })).toMatchObject({ confirmed: false })
  })
})
