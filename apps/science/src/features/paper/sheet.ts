import type { PageArea, Region } from '@pji-workbench/contracts'

/** Degrees clockwise that the view turns an upright sheet. */
export type Turn = 0 | 90 | 180 | 270

/** An upright page in points, or a stored picture in pixels. */
export interface SheetSize {
  readonly kind: 'page' | 'picture'
  readonly width: number
  readonly height: number
}

/** The room for the sheet in pixels of the screen, and how many of them one CSS pixel has. */
export interface Screen {
  readonly width: number
  readonly height: number
  readonly ratio: number
}

export interface Point {
  readonly x: number
  readonly y: number
}

/**
 * Where the sheet lies, in pixels of the screen. All numbers are whole. Each drawing has this width
 * or is scaled to it, so that the page and its sharp part lie exactly on each other.
 */
export interface SheetView {
  /** Size of the whole upright sheet. */
  readonly width: number
  readonly height: number
  /** The top left corner of the sheet as it stands on the screen. */
  readonly x: number
  readonly y: number
  readonly turn: Turn
}

/** `page` and `width` stay a fit when the window changes. */
export type FitMode = 'page' | 'width' | 'free'

/** CSS pixels around a sheet that fits. */
const MARGIN = 12
/** CSS pixels around a figure that was clicked. */
const AREA_MARGIN = 28
/** CSS pixels for one point at 100 %. */
const POINT = 96 / 72
const LARGEST_PAGE_ZOOM = 8
const LARGEST_AREA_ZOOM = 4
/** Pixels of the screen for one stored pixel. */
const LARGEST_PICTURE_ZOOM = 32

const between = (value: number, least: number, most: number) =>
  Math.max(least, Math.min(most, value))

/** The library rounds the height of a page in this way. */
export function sheetHeight(sheet: SheetSize, width: number): number {
  return Math.max(1, Math.ceil(sheet.height * (width / sheet.width) - 1e-9))
}

/** The sheet as it stands on the screen. */
export function standing(view: Pick<SheetView, 'width' | 'height' | 'turn'>) {
  return view.turn % 180 === 0
    ? { width: view.width, height: view.height }
    : { width: view.height, height: view.width }
}

/** Width of the upright sheet at 100 %: 96 pixels for an inch, or one pixel for a stored pixel. */
function fullWidth(sheet: SheetSize, screen: Screen): number {
  return sheet.kind === 'page' ? sheet.width * POINT * screen.ratio : sheet.width
}

export function zoomPercent(sheet: SheetSize, view: SheetView, screen: Screen): number {
  return (100 * view.width) / fullWidth(sheet, screen)
}

/** One side: in the middle when it fits, else without an empty edge. */
function placed(at: number, size: number, room: number, margin: number): number {
  if (size <= room - 2 * margin) return Math.floor((room - size) / 2)
  return Math.round(between(at, room - size - margin, margin))
}

/** The same view with the sheet inside the room. */
function inside(view: SheetView, screen: Screen): SheetView {
  const { width, height } = standing(view)
  const margin = Math.round(MARGIN * screen.ratio)
  return {
    ...view,
    x: placed(view.x, width, screen.width, margin),
    y: placed(view.y, height, screen.height, margin),
  }
}

/** The upright width with which a turned sheet stands `wide` pixels wide and at most `high` high. */
function fittingWidth(sheet: SheetSize, turn: Turn, wide: number, high: number): number {
  const [across, down] = turn % 180 === 0 ? [wide, high] : [high, wide]
  let width = Math.max(1, Math.floor(Math.min(across, (down * sheet.width) / sheet.height)))
  // The height is rounded up, so the last pixel can be too much.
  while (width > 1 && sheetHeight(sheet, width) > down) width -= 1
  return width
}

export function fitSheet(
  sheet: SheetSize,
  screen: Screen,
  mode: 'page' | 'width',
  turn: Turn = 0,
): SheetView {
  const room = 2 * Math.round(MARGIN * screen.ratio)
  const width = fittingWidth(
    sheet,
    turn,
    Math.max(1, screen.width - room),
    mode === 'page' ? Math.max(1, screen.height - room) : Number.MAX_SAFE_INTEGER,
  )
  const view = { width, height: sheetHeight(sheet, width), x: 0, y: screen.height, turn }
  return inside(view, screen)
}

function limits(sheet: SheetSize, screen: Screen, turn: Turn): readonly [number, number] {
  const full = fullWidth(sheet, screen)
  const fit = fitSheet(sheet, screen, 'page', turn).width
  return [
    Math.max(1, Math.round(Math.min(full, fit) / 2)),
    Math.round(
      Math.max(fit, full * (sheet.kind === 'page' ? LARGEST_PAGE_ZOOM : LARGEST_PICTURE_ZOOM)),
    ),
  ]
}

/** The point at `at` stays where it is. */
export function zoomSheet(
  sheet: SheetSize,
  view: SheetView,
  screen: Screen,
  width: number,
  at: Point = { x: screen.width / 2, y: screen.height / 2 },
): SheetView {
  const [least, most] = limits(sheet, screen, view.turn)
  const next = Math.round(between(width, Math.min(least, view.width), Math.max(most, view.width)))
  const before = standing(view)
  const resized = { ...view, width: next, height: sheetHeight(sheet, next) }
  const after = standing(resized)
  return inside(
    {
      ...resized,
      x: at.x - ((at.x - view.x) / before.width) * after.width,
      y: at.y - ((at.y - view.y) / before.height) * after.height,
    },
    screen,
  )
}

/** One stored pixel on one pixel of the screen, or a page at 100 %. */
export function fullSize(sheet: SheetSize, view: SheetView, screen: Screen): SheetView {
  return zoomSheet(sheet, view, screen, fullWidth(sheet, screen))
}

export function moveSheet(view: SheetView, screen: Screen, x: number, y: number): SheetView {
  return inside({ ...view, x: view.x + x, y: view.y + y }, screen)
}

/** The same sheet, turned. The point in the middle of the room stays there. */
export function turnSheet(
  sheet: SheetSize,
  view: SheetView,
  screen: Screen,
  turn: Turn,
): SheetView {
  const middle = toSheet(sheet, view, { x: screen.width / 2, y: screen.height / 2 })
  return centered(sheet, { ...view, turn }, screen, middle)
}

function centered(sheet: SheetSize, view: SheetView, screen: Screen, middle: Point): SheetView {
  const at = toScreen(sheet, { ...view, x: 0, y: 0 }, middle)
  return inside({ ...view, x: screen.width / 2 - at.x, y: screen.height / 2 - at.y }, screen)
}

/** A part of the sheet as large as the room allows, with a little of what is around it. */
export function showArea(sheet: SheetSize, screen: Screen, turn: Turn, area: PageArea): SheetView {
  const room = 2 * AREA_MARGIN * screen.ratio
  const [across, down] = turn % 180 === 0 ? [area.width, area.height] : [area.height, area.width]
  const scale = Math.min((screen.width - room) / across, (screen.height - room) / down)
  const [least, most] = limits(sheet, screen, turn)
  const width = Math.round(
    between(
      scale * sheet.width,
      least,
      sheet.kind === 'page' ? fullWidth(sheet, screen) * LARGEST_AREA_ZOOM : most,
    ),
  )
  return centered(sheet, { width, height: sheetHeight(sheet, width), x: 0, y: 0, turn }, screen, {
    x: area.x + area.width / 2,
    y: area.y + area.height / 2,
  })
}

/** From the upright sheet to the screen. */
export function toScreen(sheet: SheetSize, view: SheetView, point: Point): Point {
  const scale = view.width / sheet.width
  const x = point.x * scale
  const y = point.y * scale
  if (view.turn === 90) return { x: view.x + view.height - y, y: view.y + x }
  if (view.turn === 180) return { x: view.x + view.width - x, y: view.y + view.height - y }
  if (view.turn === 270) return { x: view.x + y, y: view.y + view.width - x }
  return { x: view.x + x, y: view.y + y }
}

/** From the screen to pixels of the upright sheet at the width of the view. */
function toUpright(view: SheetView, point: Point): Point {
  const x = point.x - view.x
  const y = point.y - view.y
  if (view.turn === 90) return { x: y, y: view.height - x }
  if (view.turn === 180) return { x: view.width - x, y: view.height - y }
  if (view.turn === 270) return { x: view.width - y, y: x }
  return { x, y }
}

/** From the screen to the upright sheet, in points or stored pixels. */
export function toSheet(sheet: SheetSize, view: SheetView, point: Point): Point {
  const scale = sheet.width / view.width
  const { x, y } = toUpright(view, point)
  return { x: x * scale, y: y * scale }
}

export function areaOnScreen(sheet: SheetSize, view: SheetView, area: PageArea): PageArea {
  const first = toScreen(sheet, view, area)
  const last = toScreen(sheet, view, { x: area.x + area.width, y: area.y + area.height })
  return {
    x: Math.min(first.x, last.x),
    y: Math.min(first.y, last.y),
    width: Math.abs(last.x - first.x),
    height: Math.abs(last.y - first.y),
  }
}

/**
 * The part of the upright sheet that the screen shows, in whole pixels at the width of the view.
 * `around` adds a part of the room on each side, so that a small move needs no new drawing.
 */
export function shownRegion(view: SheetView, screen: Screen, around = 0): Region | undefined {
  const one = toUpright(view, { x: -around * screen.width, y: -around * screen.height })
  const two = toUpright(view, {
    x: (1 + around) * screen.width,
    y: (1 + around) * screen.height,
  })
  const left = Math.max(0, Math.floor(Math.min(one.x, two.x)))
  const top = Math.max(0, Math.floor(Math.min(one.y, two.y)))
  const right = Math.min(view.width, Math.ceil(Math.max(one.x, two.x)))
  const bottom = Math.min(view.height, Math.ceil(Math.max(one.y, two.y)))
  return right > left && bottom > top
    ? { x: left, y: top, width: right - left, height: bottom - top }
    : undefined
}

export function holds(outer: PageArea, inner: PageArea, slack = 0): boolean {
  return (
    inner.x >= outer.x - slack &&
    inner.y >= outer.y - slack &&
    inner.x + inner.width <= outer.x + outer.width + slack &&
    inner.y + inner.height <= outer.y + outer.height + slack
  )
}

/** The numbers for `setTransform`: from pixels of the upright sheet to the screen. */
export function transformOf(
  view: SheetView,
): readonly [number, number, number, number, number, number] {
  if (view.turn === 90) return [0, 1, -1, 0, view.x + view.height, view.y]
  if (view.turn === 180) return [-1, 0, 0, -1, view.x + view.width, view.y + view.height]
  if (view.turn === 270) return [0, -1, 1, 0, view.x, view.y + view.width]
  return [1, 0, 0, 1, view.x, view.y]
}

/** A region between two corners. Regions of a stored picture have whole pixels. */
export function areaBetween(sheet: SheetSize, one: Point, two: Point): PageArea {
  const left = between(Math.min(one.x, two.x), 0, sheet.width)
  const top = between(Math.min(one.y, two.y), 0, sheet.height)
  const right = between(Math.max(one.x, two.x), 0, sheet.width)
  const bottom = between(Math.max(one.y, two.y), 0, sheet.height)
  if (sheet.kind === 'page') return { x: left, y: top, width: right - left, height: bottom - top }
  const x = Math.min(Math.floor(left), sheet.width - 1)
  const y = Math.min(Math.floor(top), sheet.height - 1)
  return {
    x,
    y,
    width: Math.max(1, Math.ceil(right) - x),
    height: Math.max(1, Math.ceil(bottom) - y),
  }
}

/** The region moved as far as the sheet allows. Its size stays. */
export function movedArea(sheet: SheetSize, area: PageArea, by: Point): PageArea {
  const step = sheet.kind === 'page' ? (value: number) => value : Math.round
  return {
    ...area,
    x: between(area.x + step(by.x), 0, sheet.width - area.width),
    y: between(area.y + step(by.y), 0, sheet.height - area.height),
  }
}

/** The corners in reading order of the upright sheet. */
export function cornersOf({ x, y, width, height }: PageArea): readonly Point[] {
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ]
}

const POINTS_IN_INCH = 72
export const millimetres = (points: number) => (points * 25.4) / POINTS_IN_INCH
export const pointsOf = (length: number) => (length * POINTS_IN_INCH) / 25.4
