import { describe, expect, it } from 'vitest'

import {
  calculateScaleBar,
  constrainCamera,
  fitCameraToBounds,
  hitTest,
  panCamera,
  planVisibleTileRegions,
  resizeCamera,
  screenToWorld,
  translateCamera,
  worldToScreen,
  zoomCameraAtScreenPoint,
} from '../src/index.js'

const imageBounds = { x: 0, y: 0, width: 2_048, height: 1_536 }
const viewport = { width: 1_000, height: 700 }

describe('camera math', () => {
  it('translates without mutating the input point', () => {
    const point = { x: 4, y: -2 }
    expect(translateCamera(point, { x: 3, y: 5 })).toEqual({ x: 7, y: 3 })
    expect(point).toEqual({ x: 4, y: -2 })
  })

  it('round trips between world and screen coordinates', () => {
    const camera = { center: { x: 640, y: 480 }, zoom: 1.75 }
    const world = { x: 812, y: 293 }
    expect(screenToWorld(worldToScreen(world, camera, viewport), camera, viewport)).toEqual(world)
  })

  it('fits bounds with padding and keeps the image centered', () => {
    const camera = fitCameraToBounds(imageBounds, viewport, 50)
    expect(camera.center).toEqual({ x: 1_024, y: 768 })
    expect(camera.zoom).toBeCloseTo(600 / 1_536)
  })

  it('keeps the world point under the cursor stable while zooming', () => {
    const camera = fitCameraToBounds(imageBounds, viewport)
    const pointer = { x: 720, y: 250 }
    const before = screenToWorld(pointer, camera, viewport)
    const next = zoomCameraAtScreenPoint(camera, pointer, 1.5, viewport, imageBounds)
    expect(screenToWorld(pointer, next, viewport).x).toBeCloseTo(before.x)
    expect(screenToWorld(pointer, next, viewport).y).toBeCloseTo(before.y)
  })

  it('constrains pan, zoom, and resize to the image limits', () => {
    const camera = { center: { x: 1_024, y: 768 }, zoom: 1 }
    const panned = panCamera(camera, { x: 100_000, y: 100_000 }, viewport, imageBounds)
    expect(panned.center).toEqual({ x: 500, y: 350 })
    expect(constrainCamera({ center: camera.center, zoom: 500 }, imageBounds, viewport).zoom).toBe(
      64,
    )
    expect(
      resizeCamera(camera, viewport, { width: 3_000, height: 2_000 }, imageBounds).center,
    ).toEqual({ x: 1_024, y: 768 })
  })

  it('chooses a stable calibrated scale bar', () => {
    expect(
      calculateScaleBar({ center: { x: 0, y: 0 }, zoom: 2 }, { unitsPerPixel: 0.5, unit: 'nm' }),
    ).toEqual({ worldLength: 40, screenLength: 80, label: '20 nm' })
    expect(
      calculateScaleBar({ center: { x: 0, y: 0 }, zoom: 64 }, { unitsPerPixel: 1e-6, unit: 'm' }),
    ).toEqual({ worldLength: 1, screenLength: 64, label: '1 µm' })
    const label = (unitsPerPixel: number, unit: string) =>
      calculateScaleBar({ center: { x: 0, y: 0 }, zoom: 1 }, { unitsPerPixel, unit }).label
    expect(label(50, 'nm')).toBe('5 µm')
    expect(label(5e-8, 'm')).toBe('5 µm')
    expect(label(1000, 'nm')).toBe('100 µm')
    expect(label(1e-12, 'm')).toBe('100 pm')
    expect(label(0.01, '1/nm')).toBe('1 1/nm')
    expect(label(1e-5, 'degree')).toBe('2″')
  })

  it('gives the scale bar a round length in the unit of its label', () => {
    for (const unit of ['deg', 'arcmin', 'arcsec', 'nm', 'µm', 'm', 'px', '1/nm']) {
      for (let exponent = -9; exponent <= 3; exponent += 0.37) {
        const unitsPerPixel = 10 ** exponent
        const bar = calculateScaleBar({ center: { x: 0, y: 0 }, zoom: 3 }, { unitsPerPixel, unit })
        // The first digits of the label, without zeros and the decimal point.
        const digits = bar.label.match(/^[\d.\u2009]+/u)?.[0].replace(/[0.\u2009]/gu, '')
        expect(['1', '2', '5'], `${bar.label} for ${unitsPerPixel} ${unit}`).toContain(digits)
        expect(bar.screenLength).toBeLessThanOrEqual(120.001)
        expect(bar.screenLength).toBeGreaterThan(40)
      }
    }
  })

  it('draws the bar as long as its label says', () => {
    // One pixel of the Titan example is 0.025 seconds of arc.
    const bar = calculateScaleBar(
      { center: { x: 0, y: 0 }, zoom: 10 },
      { unitsPerPixel: 0.025 / 3600, unit: 'deg' },
    )
    expect(bar.label).toBe('0.2″')
    expect(bar.worldLength).toBeCloseTo(8, 9)
    expect(bar.screenLength).toBeCloseTo(80, 8)
  })

  it('hit tests the highest priority overlapping overlay', () => {
    const camera = { center: { x: 100, y: 100 }, zoom: 2 }
    const result = hitTest({ x: 500, y: 350 }, camera, viewport, [
      { id: 'image', bounds: { x: 0, y: 0, width: 200, height: 200 }, priority: 0 },
      { id: 'roi-1', bounds: { x: 80, y: 80, width: 40, height: 40 }, priority: 2 },
    ])
    expect(result).toEqual({ id: 'roi-1', worldPoint: { x: 100, y: 100 } })
  })

  it('plans only visible tiles plus one bounded prefetch margin', () => {
    const regions = planVisibleTileRegions(
      { x: 0, y: 0, width: 4_096, height: 3_072 },
      { x: 1_024, y: 768, width: 600, height: 420 },
      256,
      1,
    )
    expect(regions.length).toBeLessThan(30)
    expect(regions[0]).toMatchObject({ priority: 'visible' })
    expect(Math.max(...regions.map(({ width, height }) => width * height))).toBeLessThanOrEqual(
      256 * 256,
    )
    expect(regions.every(({ x, y }) => x >= 768 && y >= 512)).toBe(true)
  })

  it('clips edge tiles without requesting outside the image', () => {
    expect(
      planVisibleTileRegions(
        { x: 0, y: 0, width: 300, height: 280 },
        { x: 250, y: 240, width: 50, height: 40 },
        256,
        0,
      ),
    ).toEqual(
      expect.arrayContaining([
        {
          column: 0,
          row: 0,
          x: 0,
          y: 0,
          width: 256,
          height: 256,
          priority: 'visible',
        },
        {
          column: 1,
          row: 0,
          x: 256,
          y: 0,
          width: 44,
          height: 256,
          priority: 'visible',
        },
        {
          column: 0,
          row: 1,
          x: 0,
          y: 256,
          width: 256,
          height: 24,
          priority: 'visible',
        },
        {
          column: 1,
          row: 1,
          x: 256,
          y: 256,
          width: 44,
          height: 24,
          priority: 'visible',
        },
      ]),
    )
  })
})
