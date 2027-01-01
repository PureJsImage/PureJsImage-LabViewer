import type { PageArea, PaperPicture } from '@pji-workbench/contracts'
import { Button } from '@pji-workbench/ui'
import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef } from 'react'

import { attachPaperInput } from './paper-input.js'
import { type PaperSession, type PaperState, type SheetImage, sheetOf } from './paper-session.js'
import {
  canTryAgain,
  PAGE_REGION,
  pageProblemText,
  pixelsText,
  STORED_PICTURE,
  sizeText,
} from './paper-words.js'
import { areaOnScreen, cornersOf, type SheetSize, transformOf } from './sheet.js'
import { usePaperState } from './usePaperState.js'

/** From here on single stored pixels show as squares. */
const SQUARES_FROM = 2

function paint(
  canvas: HTMLCanvasElement,
  sheet: SheetSize,
  { view, screen, whole, part }: Pick<PaperState, 'view' | 'screen' | 'whole' | 'part'>,
): void {
  if (canvas.width !== screen.width) canvas.width = screen.width
  if (canvas.height !== screen.height) canvas.height = screen.height
  const context = canvas.getContext('2d')
  if (!context) return
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.save()
  context.setTransform(...transformOf(view))
  const height = sheet.kind === 'page' ? view.height : (sheet.height * view.width) / sheet.width
  context.beginPath()
  context.rect(0, 0, view.width, height)
  context.clip()
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, view.width, height)
  const draw = (image: SheetImage): void => {
    // A page is as wide as the view, so this is 1 and each pixel lies on a pixel of the screen.
    const scale = view.width / image.width
    context.imageSmoothingEnabled =
      scale !== 1 && !(sheet.kind === 'picture' && scale >= SQUARES_FROM)
    context.imageSmoothingQuality = 'high'
    const { x, y, width, height: tall } = image.region
    context.drawImage(image.source, x * scale, y * scale, width * scale, tall * scale)
  }
  if (whole) draw(whole)
  if (part) draw(part)
  context.restore()
}

/** A rectangle over the page, in CSS pixels. */
function useMarks(session: PaperSession) {
  const stage = usePaperState(session, (state) => state.stage)
  const view = usePaperState(session, (state) => state.view)
  const screen = usePaperState(session, (state) => state.screen)
  const sheet = useMemo(() => sheetOf(stage), [stage])
  const boxOf = (area: PageArea): PageArea => {
    const { x, y, width, height } = areaOnScreen(sheet, view, area)
    const { ratio } = screen
    return { x: x / ratio, y: y / ratio, width: width / ratio, height: height / ratio }
  }
  return {
    stage,
    view,
    screen,
    sheet,
    boxOf,
    height: screen.height / screen.ratio,
    width: screen.width / screen.ratio,
  }
}

const styleOf = ({ x, y, width, height }: PageArea): CSSProperties => ({
  left: x,
  top: y,
  width,
  height,
})

const TAG_ROOM = 26
/** As wide as the longest tag. */
const TAG_WIDTH = 190

/** The name of a mark, above or below it. It moves inside when there is no room. */
function Tag({
  below = false,
  box,
  name,
  note,
  room,
}: {
  readonly below?: boolean
  readonly box: PageArea
  readonly name: string
  readonly note?: string
  readonly room: { readonly height: number; readonly width: number }
}) {
  const wanted = below ? box.y + box.height + 6 : box.y - TAG_ROOM
  const top = Math.max(4, Math.min(room.height - TAG_ROOM, wanted))
  const side =
    box.x + TAG_WIDTH > room.width
      ? { right: Math.max(4, room.width - box.x - box.width) }
      : { left: Math.max(4, box.x) }
  return (
    <span className="paper-tag" style={{ ...side, top }}>
      <b>{name}</b>
      {note}
    </span>
  )
}

interface Figure {
  readonly entry: PaperPicture
  readonly copy: number
  readonly area: PageArea
}

/** The stored pictures that a page shows. A scan fills its page and needs no outline. */
export function figuresOn(
  page: number,
  pictures: readonly PaperPicture[] | undefined,
): readonly Figure[] {
  return (pictures ?? []).flatMap((entry) =>
    entry.fillsPage
      ? []
      : entry.places
          .filter((place) => place.page === page)
          .map(({ picture, area }) => ({ entry, copy: picture, area })),
  )
}

function Marks({ session }: { readonly session: PaperSession }) {
  const { boxOf, height, stage, width } = useMarks(session)
  const choice = usePaperState(session, (state) => state.choice)
  const contents = usePaperState(session, (state) => state.contents)
  const citation = usePaperState(session, (state) => state.citation)
  const page = stage.kind === 'page' ? stage.page.page : undefined
  const figures = useMemo(
    () => (page === undefined ? [] : figuresOn(page, contents?.pictures)),
    [contents, page],
  )
  const chosenFigure =
    choice?.kind === 'stored-picture' && page !== undefined
      ? figures.find(({ copy }) => copy === choice.copy)
      : undefined
  const region =
    choice?.kind === 'page-region'
      ? choice.page === page
        ? choice.area
        : undefined
      : stage.kind === 'picture' && choice?.copy === stage.copy
        ? choice.region
        : undefined
  const regionBox = region && boxOf(region)
  const check = citation?.answer.state === 'done' ? citation.answer.check : undefined
  const content = citation?.content
  const cited =
    check === undefined || content === undefined
      ? undefined
      : page !== undefined
        ? content.page === page
          ? check.area
          : undefined
        : stage.kind === 'picture' && content.dataset === stage.copy && check.placeFound
          ? content.place
          : undefined
  const citedBox = cited && boxOf(cited)
  return (
    <div aria-hidden="true" className="paper-marks">
      {figures.map(({ copy, area }) => (
        <span
          className="paper-figure"
          data-chosen={copy === chosenFigure?.copy ? 'true' : undefined}
          data-picture={copy}
          key={copy}
          style={styleOf(boxOf(area))}
        />
      ))}
      {chosenFigure ? (
        <Tag
          box={boxOf(chosenFigure.area)}
          name={STORED_PICTURE}
          note={pixelsText(chosenFigure.entry)}
          room={{ height, width }}
        />
      ) : null}
      {regionBox && region ? (
        <>
          <span className="paper-region" style={styleOf(regionBox)} />
          {cornersOf(regionBox).map(({ x, y }, index) => (
            <span
              className="paper-handle"
              // biome-ignore lint/suspicious/noArrayIndexKey: the corners never change their order.
              key={index}
              style={{ left: x, top: y }}
            />
          ))}
          <Tag
            box={regionBox}
            name={page === undefined ? STORED_PICTURE : PAGE_REGION}
            note={page === undefined ? pixelsText(region) : sizeText(region)}
            room={{ height, width }}
          />
        </>
      ) : null}
      {citedBox && check ? (
        <>
          <span className="paper-cited" data-verdict={check.verdict} style={styleOf(citedBox)} />
          <Tag
            below
            box={citedBox}
            name="Cited place"
            note={
              check.verdict === 'yes'
                ? 'matches'
                : check.verdict === 'no'
                  ? 'does not match'
                  : 'not sure'
            }
            room={{ height, width }}
          />
        </>
      ) : null}
    </div>
  )
}

/** The page or the stored picture, with the chosen place on it. */
export function PageCanvas({ session }: { readonly session: PaperSession }) {
  const room = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { sheet, stage, view, screen } = useMarks(session)
  const whole = usePaperState(session, (state) => state.whole)
  const part = usePaperState(session, (state) => state.part)
  const waiting = usePaperState(session, (state) => state.waiting)
  const settled = usePaperState(session, (state) => state.settled)
  const problem = usePaperState(session, (state) => state.problem)
  const tool = usePaperState(session, (state) => state.tool)

  useLayoutEffect(() => {
    const element = room.current
    if (!element) return
    const resize = (wide: number, high: number): void =>
      session.resize({
        width: Math.round(wide * window.devicePixelRatio),
        height: Math.round(high * window.devicePixelRatio),
        ratio: window.devicePixelRatio,
      })
    const { clientWidth, clientHeight } = element
    resize(clientWidth, clientHeight)
    const observer = new ResizeObserver(() => resize(element.clientWidth, element.clientHeight))
    observer.observe(element)
    // Another screen or the zoom of the browser changes the ratio, and not always the size.
    const again = (): void => resize(element.clientWidth, element.clientHeight)
    window.addEventListener('resize', again)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', again)
    }
  }, [session])

  useLayoutEffect(() => {
    if (canvas.current) paint(canvas.current, sheet, { view, screen, whole, part })
  }, [sheet, view, screen, whole, part])

  useEffect(() => {
    if (canvas.current) return attachPaperInput(canvas.current, session)
    return undefined
  }, [session])

  useEffect(() => {
    // The button that changed between page and picture is gone. The keys go on here.
    if (stage.kind && document.activeElement === document.body)
      canvas.current?.focus({ preventScroll: true })
  }, [stage.kind])

  const name =
    stage.kind === 'page'
      ? `Page ${stage.page.page} of ${session.pageCount}`
      : `${STORED_PICTURE}, ${pixelsText(stage.entry)}`
  return (
    <div
      className="paper-room"
      data-settled={settled}
      data-sheet={`${view.x} ${view.y} ${view.width} ${view.height} ${view.turn}`}
      data-tool={tool}
      data-waiting={waiting}
      ref={room}
    >
      <canvas
        aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight PageUp PageDown Enter Delete"
        aria-label={`${name} of ${session.paper.name}`}
        ref={canvas}
        role="img"
        style={{ width: screen.width / screen.ratio, height: screen.height / screen.ratio }}
        tabIndex={0}
      />
      <Marks session={session} />
      {problem === undefined ? null : (
        <div className="paper-problem" role="alert">
          <p>{pageProblemText(problem)}</p>
          <div className="paper-buttons">
            {canTryAgain(problem) ? (
              <Button onClick={() => session.drawAgain()} variant="primary">
                Try again
              </Button>
            ) : null}
            {stage.kind === 'picture' ? (
              <Button onClick={() => session.backToPage()}>Back to page {stage.page.page}</Button>
            ) : null}
          </div>
        </div>
      )}
      <p className="visually-hidden" role="status">
        {waiting ? '' : name}
      </p>
    </div>
  )
}
