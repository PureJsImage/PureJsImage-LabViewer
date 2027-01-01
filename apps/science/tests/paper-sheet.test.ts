import { describe, expect, it } from 'vitest'

import {
  areaBetween,
  areaOnScreen,
  fitSheet,
  fullSize,
  millimetres,
  movedArea,
  moveSheet,
  pointsOf,
  type Screen,
  type SheetSize,
  sheetHeight,
  showArea,
  shownRegion,
  standing,
  type Turn,
  toScreen,
  toSheet,
  transformOf,
  turnSheet,
  zoomPercent,
  zoomSheet,
} from '../src/features/paper/sheet.js'

const letter: SheetSize = { kind: 'page', width: 612, height: 792 }
const odd: SheetSize = { kind: 'page', width: 595.28, height: 841.89 }
const picture: SheetSize = { kind: 'picture', width: 2220, height: 1521 }
const small: Screen = { width: 874, height: 664, ratio: 1 }
const fine: Screen = { width: 1748, height: 1328, ratio: 2 }
const turns: readonly Turn[] = [0, 90, 180, 270]

describe('the sheet on the screen', () => {
  it('shows the whole page in the middle and the whole width from the top', () => {
    const page = fitSheet(letter, small, 'page')
    expect(page.height).toBeLessThanOrEqual(640)
    expect(page.height).toBeGreaterThan(636)
    expect(Math.abs(page.x + page.width / 2 - 437)).toBeLessThanOrEqual(1)
    const width = fitSheet(letter, small, 'width')
    expect(width).toMatchObject({ width: 850, x: 12, y: 12 })
    expect(zoomPercent(letter, width, small)).toBeCloseTo(104.17, 1)
  })

  it('turned pages fit too', () => {
    for (const sheet of [letter, odd, picture])
      for (const screen of [small, fine])
        for (const turn of turns) {
          const size = standing(fitSheet(sheet, screen, 'page', turn))
          expect(size.width).toBeLessThanOrEqual(screen.width - 24 * screen.ratio)
          expect(size.height).toBeLessThanOrEqual(screen.height - 24 * screen.ratio)
          const wide = standing(fitSheet(sheet, screen, 'width', turn))
          expect(wide.width).toBeLessThanOrEqual(screen.width - 24 * screen.ratio)
          expect(wide.width).toBeGreaterThan(screen.width - 24 * screen.ratio - 3)
        }
  })

  it('has whole numbers at each zoom, so that drawings lie exactly on each other', () => {
    let view = fitSheet(odd, fine, 'page')
    for (const factor of [1.1, 1.37, 2.2, 0.61, 1.9, 3.3]) {
      view = zoomSheet(odd, view, fine, view.width * factor, { x: 311, y: 517 })
      view = moveSheet(view, fine, -33.4, -18.7)
      for (const value of [view.x, view.y, view.width, view.height])
        expect(Number.isInteger(value)).toBe(true)
      expect(view.height).toBe(sheetHeight(odd, view.width))
      const part = shownRegion(view, fine)
      expect(part).toBeDefined()
      if (!part) continue
      expect(part.x + part.width).toBeLessThanOrEqual(view.width)
      expect(part.y + part.height).toBeLessThanOrEqual(view.height)
    }
  })

  it('keeps the point below the pointer when it zooms', () => {
    const at = { x: 500, y: 300 }
    for (const turn of turns) {
      const before = fitSheet(letter, small, 'width', turn)
      const point = toSheet(letter, before, at)
      const after = zoomSheet(letter, before, small, before.width * 2.5, at)
      const now = toScreen(letter, after, point)
      expect(Math.abs(now.x - at.x)).toBeLessThan(1.5)
      expect(Math.abs(now.y - at.y)).toBeLessThan(1.5)
    }
  })

  it('has limits for the zoom and no empty edge', () => {
    const view = fitSheet(letter, small, 'page')
    const near = zoomSheet(letter, view, small, 1e9)
    expect(zoomPercent(letter, near, small)).toBeCloseTo(800, 0)
    const far = zoomSheet(letter, near, small, 1)
    expect(far.width).toBeGreaterThan(200)
    const pushed = moveSheet(near, small, 1e6, -1e6)
    expect(pushed.x).toBe(12)
    expect(pushed.y).toBe(small.height - near.height - 12)
  })

  it('knows 1:1 for a page and for stored pixels', () => {
    const page = fullSize(letter, fitSheet(letter, fine, 'page'), fine)
    expect(page.width).toBe(1632)
    expect(zoomPercent(letter, page, fine)).toBe(100)
    const stored = fullSize(picture, fitSheet(picture, fine, 'page'), fine)
    expect(stored).toMatchObject({ width: 2220, height: 1521 })
  })

  it('goes to the screen and back in each turn', () => {
    for (const turn of turns) {
      const view = fitSheet(odd, small, 'width', turn)
      const point = { x: 123.4, y: 456.7 }
      const back = toSheet(odd, view, toScreen(odd, view, point))
      expect(back.x).toBeCloseTo(point.x, 6)
      expect(back.y).toBeCloseTo(point.y, 6)
      // The canvas must put the same point at the same place.
      const [a, b, c, d, e, f] = transformOf(view)
      const scale = view.width / odd.width
      const [u, v] = [point.x * scale, point.y * scale]
      const place = toScreen(odd, view, point)
      expect(a * u + c * v + e).toBeCloseTo(place.x, 6)
      expect(b * u + d * v + f).toBeCloseTo(place.y, 6)
    }
  })

  it('turns around the middle of the room', () => {
    const view = zoomSheet(letter, fitSheet(letter, small, 'page'), small, 2400)
    const middle = { x: small.width / 2, y: small.height / 2 }
    const point = toSheet(letter, view, middle)
    const turned = toScreen(letter, turnSheet(letter, view, small, 90), point)
    expect(Math.abs(turned.x - middle.x)).toBeLessThan(1.5)
    expect(Math.abs(turned.y - middle.y)).toBeLessThan(1.5)
  })

  it('shows a figure as large as the room allows, and a tiny logo not larger than 400 %', () => {
    const figure = { x: 43.2, y: 282.33, width: 532.8, height: 364.99 }
    for (const turn of turns) {
      const view = showArea(letter, small, turn, figure)
      const box = areaOnScreen(letter, view, figure)
      expect(box.x).toBeGreaterThanOrEqual(12)
      expect(box.y).toBeGreaterThanOrEqual(12)
      expect(box.x + box.width).toBeLessThanOrEqual(small.width - 12)
      expect(box.y + box.height).toBeLessThanOrEqual(small.height - 12)
      expect(Math.max(box.width / small.width, box.height / small.height)).toBeGreaterThan(0.9)
    }
    const logo = showArea(letter, small, 0, { x: 36, y: 342, width: 9, height: 12 })
    expect(zoomPercent(letter, logo, small)).toBeCloseTo(400, 0)
  })

  it('draws a little more than the screen shows, but never more than the page', () => {
    const view = zoomSheet(letter, fitSheet(letter, small, 'page'), small, 3264)
    const shown = shownRegion(view, small)
    const wider = shownRegion(view, small, 0.25)
    expect(shown).toMatchObject({ width: 874, height: 664 })
    expect(wider?.width).toBe(874 + 2 * 219)
    const corner = moveSheet(view, small, 1e6, 1e6)
    expect(shownRegion(corner, small, 0.25)).toMatchObject({ x: 0, y: 0 })
    expect(shownRegion({ ...view, x: -99_999 }, small)).toBeUndefined()
  })
})

describe('a region', () => {
  it('stays on the page', () => {
    const area = areaBetween(letter, { x: 500, y: 700 }, { x: 9999, y: -5 })
    expect(area).toEqual({ x: 500, y: 0, width: 112, height: 700 })
    expect(movedArea(letter, area, { x: 50, y: 500 })).toEqual({ ...area, x: 500, y: 92 })
    expect(movedArea(letter, area, { x: -0.5, y: 0 }).x).toBe(499.5)
  })

  it('has whole pixels in a stored picture', () => {
    expect(areaBetween(picture, { x: 10.4, y: 20.6 }, { x: 30.1, y: 20.9 })).toEqual({
      x: 10,
      y: 20,
      width: 21,
      height: 1,
    })
    const last = areaBetween(picture, { x: 2220, y: 1521 }, { x: 2220, y: 1521 })
    expect(last).toEqual({ x: 2219, y: 1520, width: 1, height: 1 })
    expect(movedArea(picture, last, { x: -3.4, y: 7 })).toEqual({ ...last, x: 2216 })
  })

  it('has a size in millimetres', () => {
    expect(millimetres(72)).toBe(25.4)
    expect(pointsOf(25.4)).toBe(72)
  })
})
