import type { PageArea } from '@pji-workbench/contracts'

import { type Choice, type PaperSession, sheetOf } from './paper-session.js'
import {
  areaBetween,
  areaOnScreen,
  cornersOf,
  movedArea,
  type Point,
  shownRegion,
  toScreen,
  toSheet,
} from './sheet.js'

/** CSS pixels. */
const HANDLE_DISTANCE = 9
const DRAG_DISTANCE = 4
const KEY_STEP = 48
/** What a wheel must turn at the end of a page before the next page comes. */
const WHEEL_TO_NEXT_PAGE = 100
/** A moving wheel that reaches the end of a page does not run into the next one. */
const WHEEL_REST_MILLISECONDS = 250

interface Press {
  readonly id: number
  readonly start: Point
  last: Point
  moved: boolean
  readonly act:
    | Readonly<{ kind: 'pan' }>
    | Readonly<{ kind: 'draw'; from: Point }>
    | Readonly<{ kind: 'corner'; fixed: Point; grip: Point }>
    | Readonly<{ kind: 'move'; area: PageArea; from: Point }>
  /** What was chosen before. Escape brings it back. */
  readonly before: Choice | undefined
}

const distance = (one: Point, two: Point) => Math.hypot(one.x - two.x, one.y - two.y)

/** The region that a person can change on the stage. */
export function regionOnStage(session: PaperSession): PageArea | undefined {
  const { stage, choice } = session.getState()
  if (choice?.kind === 'page-region')
    return stage.kind === 'page' && stage.page.page === choice.page ? choice.area : undefined
  return stage.kind === 'picture' && choice?.copy === stage.copy ? choice.region : undefined
}

/** The smallest figure below the pointer. */
function figureAt(session: PaperSession, at: Point) {
  const { stage, contents } = session.getState()
  if (stage.kind !== 'page') return undefined
  let found: { entry: (typeof entries)[number]; copy: number; size: number } | undefined
  const entries = contents?.pictures ?? []
  for (const entry of entries) {
    if (entry.fillsPage) continue
    for (const { page, picture, area } of entry.places) {
      if (page !== stage.page.page) continue
      if (at.x < area.x || at.y < area.y) continue
      if (at.x > area.x + area.width || at.y > area.y + area.height) continue
      const size = area.width * area.height
      if (!found || size < found.size) found = { entry, copy: picture, size }
    }
  }
  return found
}

/** A region in the middle of what the screen shows, half as wide and high. */
function regionInTheMiddle(session: PaperSession): void {
  const { stage, view, screen } = session.getState()
  const sheet = sheetOf(stage)
  const shown = shownRegion(view, screen)
  if (!shown) return
  const unit = sheet.width / view.width
  const [x, y] = [(shown.x + shown.width / 4) * unit, (shown.y + shown.height / 4) * unit]
  session.chooseArea(
    areaBetween(
      sheet,
      { x, y },
      { x: x + (shown.width / 2) * unit, y: y + (shown.height / 2) * unit },
    ),
  )
}

const ARROWS: Readonly<Record<string, Point>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}

/** Mouse, pen, fingers, wheel and keys for the page. Returns a function that lets go of all. */
export function attachPaperInput(canvas: HTMLCanvasElement, session: PaperSession): () => void {
  let press: Press | undefined
  let space = false
  let pinch:
    | { readonly ids: readonly [number, number]; distance: number; middle: Point }
    | undefined
  const touches = new Map<number, Point>()
  const wheel = { movedAt: 0, turned: 0, switchedAt: 0 }

  const ratio = (): number => session.getState().screen.ratio
  const pointOf = (event: MouseEvent): Point => {
    const box = canvas.getBoundingClientRect()
    return { x: (event.clientX - box.left) * ratio(), y: (event.clientY - box.top) * ratio() }
  }
  const onSheet = (at: Point): Point => {
    const { stage, view } = session.getState()
    return toSheet(sheetOf(stage), view, at)
  }

  const cornerAt = (
    at: Point,
  ): { readonly index: number; readonly corners: readonly Point[] } | undefined => {
    const area = regionOnStage(session)
    if (!area) return undefined
    const { stage, view } = session.getState()
    const sheet = sheetOf(stage)
    const corners = cornersOf(area)
    const distances = corners.map((corner) => distance(toScreen(sheet, view, corner), at))
    const nearest = Math.min(...distances)
    return nearest <= HANDLE_DISTANCE * ratio()
      ? { index: distances.indexOf(nearest), corners }
      : undefined
  }
  const insideRegion = (at: Point): PageArea | undefined => {
    const area = regionOnStage(session)
    if (!area) return undefined
    const { stage, view } = session.getState()
    const box = areaOnScreen(sheetOf(stage), view, area)
    return at.x >= box.x && at.y >= box.y && at.x <= box.x + box.width && at.y <= box.y + box.height
      ? area
      : undefined
  }

  const showCursor = (at: Point | undefined): void => {
    const { tool, stage, view } = session.getState()
    let cursor = tool === 'region' ? 'crosshair' : 'grab'
    if (space || press?.act.kind === 'pan') cursor = press ? 'grabbing' : 'grab'
    else if (at) {
      const corner = cornerAt(at)
      if (corner) {
        const falls = corner.index % 2 === 0
        cursor = falls === (view.turn % 180 === 0) ? 'nwse-resize' : 'nesw-resize'
      } else if (tool === 'region' && insideRegion(at)) cursor = 'move'
      else if (tool === 'move' && stage.kind === 'page' && figureAt(session, onSheet(at)))
        cursor = 'zoom-in'
    }
    if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor
  }

  const drop = (): void => {
    if (!press) return
    if (canvas.hasPointerCapture(press.id)) canvas.releasePointerCapture(press.id)
    const { act, moved, before } = press
    press = undefined
    if (act.kind !== 'pan' && moved) session.choose(before)
  }

  const down = (event: PointerEvent): void => {
    const at = pointOf(event)
    canvas.focus({ preventScroll: true })
    if (event.pointerType === 'touch') {
      touches.set(event.pointerId, at)
      const [one, two] = [...touches]
      if (one && two) {
        drop()
        pinch = {
          ids: [one[0], two[0]],
          distance: Math.max(1, distance(one[1], two[1])),
          middle: { x: (one[1].x + two[1].x) / 2, y: (one[1].y + two[1].y) / 2 },
        }
        return
      }
    }
    if (press || (event.button !== 0 && event.button !== 1)) return
    event.preventDefault()
    const { tool, choice, stage } = session.getState()
    let act: Press['act'] = { kind: 'pan' }
    if (event.button === 0 && !space) {
      const corner = cornerAt(at)
      const fixed = corner?.corners[(corner.index + 2) % 4]
      const grip = corner?.corners[corner.index]
      const area = tool === 'region' ? insideRegion(at) : undefined
      if (fixed && grip) {
        const pointer = onSheet(at)
        act = { kind: 'corner', fixed, grip: { x: grip.x - pointer.x, y: grip.y - pointer.y } }
      } else if (area) act = { kind: 'move', area, from: onSheet(at) }
      else if (tool === 'region') {
        const from = onSheet(at)
        const { width, height } = sheetOf(stage)
        act = {
          kind: 'draw',
          from: {
            x: Math.max(0, Math.min(width, from.x)),
            y: Math.max(0, Math.min(height, from.y)),
          },
        }
      }
    }
    press = { id: event.pointerId, start: at, last: at, moved: false, act, before: choice }
    canvas.setPointerCapture(event.pointerId)
    showCursor(at)
  }

  const move = (event: PointerEvent): void => {
    const at = pointOf(event)
    if (touches.has(event.pointerId)) touches.set(event.pointerId, at)
    if (pinch) {
      const [one, two] = pinch.ids.map((id) => touches.get(id))
      if (!one || !two) return
      const wide = Math.max(1, distance(one, two))
      const middle = { x: (one.x + two.x) / 2, y: (one.y + two.y) / 2 }
      session.zoomBy(wide / pinch.distance, middle)
      session.moveBy(middle.x - pinch.middle.x, middle.y - pinch.middle.y)
      pinch.distance = wide
      pinch.middle = middle
      return
    }
    const point = onSheet(at)
    const { stage } = session.getState()
    const sheet = sheetOf(stage)
    const over = point.x >= 0 && point.y >= 0 && point.x < sheet.width && point.y < sheet.height
    session.point(over ? point : undefined)
    if (!press || press.id !== event.pointerId) {
      showCursor(at)
      return
    }
    if (!press.moved && distance(at, press.start) < DRAG_DISTANCE * ratio()) return
    press.moved = true
    const { act } = press
    if (act.kind === 'pan') session.moveBy(at.x - press.last.x, at.y - press.last.y)
    else if (act.kind === 'draw') session.chooseArea(areaBetween(sheet, act.from, point))
    else if (act.kind === 'corner')
      session.chooseArea(
        areaBetween(sheet, act.fixed, { x: point.x + act.grip.x, y: point.y + act.grip.y }),
      )
    else
      session.chooseArea(
        movedArea(sheet, act.area, { x: point.x - act.from.x, y: point.y - act.from.y }),
      )
    press.last = at
  }

  const up = (event: PointerEvent): void => {
    touches.delete(event.pointerId)
    if (pinch?.ids.includes(event.pointerId)) {
      pinch = undefined
      return
    }
    if (!press || press.id !== event.pointerId) return
    const { act, moved } = press
    press = undefined
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
    const at = pointOf(event)
    if (act.kind === 'pan' && !moved && event.button === 0 && !space) {
      const figure = figureAt(session, onSheet(at))
      if (figure) session.chooseFigure(figure.entry, figure.copy)
    }
    showCursor(at)
  }

  const cancelled = (event: PointerEvent): void => {
    touches.delete(event.pointerId)
    pinch = undefined
    if (press?.id === event.pointerId) drop()
  }
  const leave = (): void => session.point(undefined)

  const turnWheel = (event: WheelEvent): void => {
    event.preventDefault()
    const unit = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? canvas.clientHeight : 1
    const [across, along] = [event.deltaX * unit, event.deltaY * unit]
    const { stage } = session.getState()
    if (event.ctrlKey || event.metaKey || stage.kind === 'picture') {
      // A pinch on a touch pad comes as many small steps with the Control key.
      const step = Math.max(-80, Math.min(80, along))
      session.zoomBy(Math.exp(-step * (event.ctrlKey ? 0.006 : 0.003)), pointOf(event))
      return
    }
    const now = performance.now()
    if (session.moveBy(-across * ratio(), -along * ratio())) {
      wheel.movedAt = now
      wheel.turned = 0
      return
    }
    if (now - wheel.movedAt < WHEEL_REST_MILLISECONDS) {
      wheel.movedAt = now
      return
    }
    if (now - wheel.switchedAt < WHEEL_REST_MILLISECONDS) return
    wheel.turned = Math.sign(along) === Math.sign(wheel.turned) ? wheel.turned + along : along
    if (Math.abs(wheel.turned) < WHEEL_TO_NEXT_PAGE) return
    const next = session.pageNumber + Math.sign(wheel.turned)
    wheel.turned = 0
    wheel.switchedAt = now
    if (next >= 1 && next <= session.pageCount) session.showPage(next, { end: along < 0 })
  }

  /** True when the key did something. */
  const act = (event: KeyboardEvent, free: boolean): boolean => {
    const state = session.getState()
    const { stage, screen } = state
    const page = stage.kind === 'page' ? stage.page.page : undefined
    switch (event.key) {
      case 'Escape':
        if (press) drop()
        else if (state.waiting) session.cancelDrawing()
        else if (state.cite.state === 'checking') session.cancelCite()
        else if (stage.kind === 'picture' && free) session.backToPage()
        else return false
        return true
      case 'PageDown':
      case ']':
        if (page === undefined) return false
        session.showPage(page + 1)
        return true
      case 'PageUp':
      case '[':
        if (page === undefined) return false
        session.showPage(page - 1)
        return true
      case 'v':
      case 'V':
        session.setTool('move')
        return true
      case 'r':
      case 'R':
        session.setTool('region')
        return true
      case 'f':
      case 'F':
        session.fit('page')
        return true
      case 'w':
      case 'W':
        session.fit('width')
        return true
      case '1':
        session.fullSize()
        return true
      case '+':
      case '=':
        session.zoomBy(1.25)
        return true
      case '-':
        session.zoomBy(0.8)
        return true
    }
    if (!free) return false
    if (event.key === ' ') {
      space = true
      showCursor(undefined)
      return true
    }
    if (event.key === 'Home' || event.key === 'End') {
      if (page === undefined) return false
      session.showPage(event.key === 'Home' ? 1 : session.pageCount)
      return true
    }
    if (event.key === 'Enter') {
      if (state.tool !== 'region') return false
      regionInTheMiddle(session)
      return true
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (!regionOnStage(session)) return false
      session.removeRegion()
      return true
    }
    const arrow = ARROWS[event.key]
    if (!arrow) return false
    const area = regionOnStage(session)
    if (!event.shiftKey) {
      session.moveBy(-arrow.x * KEY_STEP * screen.ratio, -arrow.y * KEY_STEP * screen.ratio)
      return true
    }
    if (!area) return true
    // One pixel of the screen on a page, in the direction of the key also when the view is turned.
    const { view } = state
    const sheet = sheetOf(stage)
    const unit = sheet.kind === 'page' ? 1 : Math.max(1, view.width / sheet.width)
    const from = toScreen(sheet, view, area)
    const to = toSheet(sheet, view, { x: from.x + arrow.x * unit, y: from.y + arrow.y * unit })
    session.chooseArea(movedArea(sheet, area, { x: to.x - area.x, y: to.y - area.y }))
    return true
  }

  const key = (event: KeyboardEvent): void => {
    const { target } = event
    if (event.defaultPrevented || event.altKey) return
    if (event.ctrlKey || event.metaKey) return
    if (!(target instanceof Element)) return
    // While another file opens, Escape belongs to its "Cancel".
    if (event.key === 'Escape' && document.querySelector('.paper-opening')) return
    if (target.closest('input, textarea, select, [contenteditable], [role="dialog"], [popover]'))
      return
    if (
      target.closest('.paper-strip') &&
      event.key !== 'Escape' &&
      !/^[a-z0-9+=-]$/iu.test(event.key)
    )
      return
    if (!act(event, target === canvas || target === document.body)) return
    event.preventDefault()
    // The image behind the paper listens to the same keys.
    event.stopPropagation()
  }
  const keyUp = (event: KeyboardEvent): void => {
    if (event.key !== ' ' || !space) return
    space = false
    showCursor(undefined)
  }

  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', cancelled)
  canvas.addEventListener('pointerleave', leave)
  canvas.addEventListener('wheel', turnWheel, { passive: false })
  window.addEventListener('keydown', key, { capture: true })
  window.addEventListener('keyup', keyUp)
  let { tool } = session.getState()
  const unsubscribe = session.subscribe(() => {
    const next = session.getState().tool
    if (next === tool) return
    tool = next
    showCursor(undefined)
  })
  showCursor(undefined)
  return () => {
    unsubscribe()
    canvas.removeEventListener('pointerdown', down)
    canvas.removeEventListener('pointermove', move)
    canvas.removeEventListener('pointerup', up)
    canvas.removeEventListener('pointercancel', cancelled)
    canvas.removeEventListener('pointerleave', leave)
    canvas.removeEventListener('wheel', turnWheel)
    window.removeEventListener('keydown', key, { capture: true })
    window.removeEventListener('keyup', keyUp)
  }
}
