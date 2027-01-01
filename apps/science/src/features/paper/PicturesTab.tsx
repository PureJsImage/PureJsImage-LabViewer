import type { PaperPicture } from '@pji-workbench/contracts'
import { formatCount } from '@pji-workbench/contracts'
import { Button } from '@pji-workbench/ui'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { PaperThumbnail } from './PaperThumbnail.js'
import type { PaperSession } from './paper-session.js'
import { canTryAgain, NO_PICTURES, pagesText, pictureText, problemText } from './paper-words.js'
import { usePaperState } from './usePaperState.js'

const ROW = 64

const scrollerOf = (element: HTMLElement | null): HTMLElement | undefined =>
  element?.closest<HTMLElement>('.paper-scroll') ?? undefined

/** Every stored picture once, also those that no page shows. */
export function PicturesTab({ session }: { readonly session: PaperSession }) {
  const contents = usePaperState(session, (state) => state.contents)
  const failed = usePaperState(session, (state) => state.contentsFailed)
  const stage = usePaperState(session, (state) => state.stage)
  const list = useRef<HTMLUListElement>(null)
  const [range, setRange] = useState({ first: 0, count: 12 })
  const pictures = contents?.pictures ?? []
  const open = stage.page.page

  // A paper can have 2000 pictures. Only the rows on the screen exist.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the list appears with the contents.
  useLayoutEffect(() => {
    const scroller = scrollerOf(list.current)
    if (!scroller) return
    const measure = (): void => {
      const top =
        (list.current?.getBoundingClientRect().top ?? 0) - scroller.getBoundingClientRect().top
      const first = Math.max(0, Math.floor(-top / ROW))
      const count = Math.ceil(scroller.clientHeight / ROW) + 1
      setRange((now) => (now.first === first && now.count === count ? now : { first, count }))
    }
    measure()
    scroller.addEventListener('scroll', measure, { passive: true })
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    return () => {
      scroller.removeEventListener('scroll', measure)
      observer.disconnect()
    }
  }, [contents])

  const shown = pictures.slice(range.first, range.first + range.count)
  /** The copy on the open page, or the first one. */
  const copyOf = ({ picture, places }: PaperPicture): number =>
    (places.find(({ page }) => page === open) ?? places[0])?.picture ?? picture
  const wanted = shown.map(copyOf).join(' ')
  useEffect(() => {
    session.wantPictures(wanted === '' ? [] : wanted.split(' ').map(Number))
  }, [session, wanted])

  if (failed !== undefined)
    return (
      <div className="paper-block">
        <p>The list of stored pictures could not be made.</p>
        <p className="paper-note">{problemText(failed)}</p>
        {canTryAgain(failed) ? (
          <div className="paper-buttons">
            <Button onClick={() => session.drawAgain()}>Try again</Button>
          </div>
        ) : null}
      </div>
    )
  if (!contents)
    return (
      <div className="paper-block">
        <p className="paper-note" role="status">
          Looking for stored pictures…
        </p>
      </div>
    )
  const incomplete = contents.pages.filter((page) => page.incomplete !== undefined).length
  return (
    <div className="paper-block">
      {pictures.length === 0 ? (
        <p>{NO_PICTURES}</p>
      ) : (
        <p className="paper-note">
          {formatCount(pictures.length)} stored {pictures.length === 1 ? 'picture' : 'pictures'}.
          Each one is listed once.
        </p>
      )}
      {contents.repaired ? (
        <p className="paper-note">
          This PDF was damaged and the library repaired it. Pages and pictures can be missing.
        </p>
      ) : null}
      {incomplete === 0 ? null : (
        <p className="paper-note">
          {incomplete === 1 ? 'One page' : `${formatCount(incomplete)} pages`} could not be read
          completely. Pictures can be missing here.
        </p>
      )}
      <ul className="paper-pictures" ref={list} style={{ height: pictures.length * ROW }}>
        {shown.map((entry, index) => {
          const copy = copyOf(entry)
          const current = stage.kind === 'picture' && stage.copy === copy
          return (
            <li key={entry.picture} style={{ top: (range.first + index) * ROW }}>
              <button
                aria-current={current ? 'true' : undefined}
                onClick={() => session.showPicture(entry, copy)}
                type="button"
              >
                <PaperThumbnail
                  className="paper-picture__drawing"
                  picture={copy}
                  session={session}
                />
                <span>
                  <strong>{pagesText(entry)}</strong>
                  <span>{pictureText(entry)}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {contents.omitted === 0 ? null : (
        <p className="paper-note">
          {formatCount(contents.omitted)} more pictures are not in this list.
        </p>
      )}
    </div>
  )
}
