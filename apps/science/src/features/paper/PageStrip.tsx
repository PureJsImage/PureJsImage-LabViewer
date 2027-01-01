import type { PaperPictures } from '@pji-workbench/contracts'
import { type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { PaperThumbnail } from './PaperThumbnail.js'
import { type PaperSession, THUMBNAIL_WIDTH } from './paper-session.js'
import { usePaperState } from './usePaperState.js'

const LARGEST_HEIGHT = 168
const LABEL_HEIGHT = 22
const GAP = 8
const EDGE = 8

interface Row {
  readonly page: number
  readonly top: number
  readonly width: number
  readonly height: number
}

function rowsOf(session: PaperSession): readonly Row[] {
  let top = EDGE
  return session.paper.pages.map(({ page, width, height }) => {
    const scale = Math.min(THUMBNAIL_WIDTH / width, LARGEST_HEIGHT / height)
    const row = {
      page,
      top,
      width: Math.max(12, Math.round(width * scale)),
      height: Math.max(12, Math.round(height * scale)),
    }
    top += row.height + LABEL_HEIGHT + GAP
    return row
  })
}

/** Position of the first row that ends below `y`. */
function firstBelow(rows: readonly Row[], y: number): number {
  let low = 0
  let high = rows.length - 1
  while (low < high) {
    const middle = (low + high) >> 1
    const row = rows[middle]
    if (row && row.top + row.height + LABEL_HEIGHT < y) low = middle + 1
    else high = middle
  }
  return low
}

function countPictures(contents: PaperPictures | undefined): ReadonlyMap<number, number> {
  const counts = new Map<number, number>()
  for (const { places, fillsPage } of contents?.pictures ?? []) {
    if (fillsPage) continue
    for (const page of new Set(places.map((place) => place.page)))
      counts.set(page, (counts.get(page) ?? 0) + 1)
  }
  return counts
}

/** The pages at the left. A paper can have hundreds, so only those on the screen exist. */
export function PageStrip({ session }: { readonly session: PaperSession }) {
  const strip = useRef<HTMLElement>(null)
  const current = usePaperState(session, ({ stage }) => stage.page.page)
  const contents = usePaperState(session, (state) => state.contents)
  const rows = useMemo(() => rowsOf(session), [session])
  const counts = useMemo(() => countPictures(contents), [contents])
  const [shown, setShown] = useState({ top: 0, height: 600 })
  const last = rows.at(-1)

  useLayoutEffect(() => {
    const element = strip.current
    if (!element) return
    const measure = (): void =>
      setShown({ top: element.scrollTop, height: Math.max(1, element.clientHeight) })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const first = firstBelow(rows, shown.top)
  const visible = rows.slice(first).filter(({ top }) => top < shown.top + shown.height)
  const open = rows[current - 1]
  // The open page is the one stop for the Tab key, so it exists also outside the window.
  const drawn =
    open && !visible.includes(open)
      ? [...visible, open].sort((one, two) => one.page - two.page)
      : visible

  const wanted = visible.map(({ page }) => page).join(' ')
  useEffect(() => {
    session.wantThumbnails(wanted === '' ? [] : wanted.split(' ').map(Number))
  }, [session, wanted])

  // biome-ignore lint/correctness/useExhaustiveDependencies: only another page moves the strip.
  useLayoutEffect(() => {
    const element = strip.current
    if (!element || !open) return
    const bottom = open.top + open.height + LABEL_HEIGHT + GAP
    if (open.top - EDGE < element.scrollTop) element.scrollTop = open.top - EDGE
    else if (bottom > element.scrollTop + element.clientHeight)
      element.scrollTop = bottom - element.clientHeight
  }, [current])

  const moveByKey = (event: KeyboardEvent<HTMLElement>): void => {
    const next =
      event.key === 'ArrowDown'
        ? current + 1
        : event.key === 'ArrowUp'
          ? current - 1
          : event.key === 'Home'
            ? 1
            : event.key === 'End'
              ? rows.length
              : undefined
    if (next === undefined) return
    event.preventDefault()
    session.showPage(next)
    requestAnimationFrame(() =>
      strip.current?.querySelector<HTMLButtonElement>('[aria-current="page"]')?.focus(),
    )
  }

  return (
    <nav
      aria-label="Pages"
      className="paper-strip"
      onKeyDown={moveByKey}
      onScroll={(event) => {
        const { scrollTop, clientHeight } = event.currentTarget
        setShown({ top: scrollTop, height: clientHeight })
      }}
      ref={strip}
    >
      <ul style={{ height: last ? last.top + last.height + LABEL_HEIGHT + EDGE : 0 }}>
        {drawn.map(({ page, top, width, height }) => {
          const count = counts.get(page) ?? 0
          const label = count === 0 ? '' : `, ${count} ${count === 1 ? 'picture' : 'pictures'}`
          return (
            <li key={page} style={{ top }}>
              <button
                aria-current={page === current ? 'page' : undefined}
                aria-label={`Page ${page}${label}`}
                onClick={() => session.showPage(page)}
                tabIndex={page === current ? 0 : -1}
                type="button"
              >
                <span className="paper-strip__sheet" style={{ width, height }}>
                  <PaperThumbnail className="paper-strip__drawing" page={page} session={session} />
                </span>
                <span className="paper-strip__label">
                  {page}
                  {label}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
