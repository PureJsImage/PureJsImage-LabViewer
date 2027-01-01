import { formatCount } from '@pji-workbench/contracts'
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'

import { PageCanvas } from './PageCanvas.js'
import type { PaperComparison } from './paper-comparison.js'
import { pageOf } from './paper-session.js'
import type { SecondImage } from './second-image.js'

/** The whole picture of the other file. The outline is the part that the paper shows. */
function SecondPicture({
  image: { height, name, picture, width },
  part,
}: {
  readonly image: SecondImage
  readonly part: Readonly<{ x: number; y: number; width: number; height: number }> | undefined
}) {
  const frame = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    frame.current?.prepend(picture)
    return () => picture.remove()
  }, [picture])
  return (
    <div
      aria-label={`${name}, ${formatCount(width)} × ${formatCount(height)} px`}
      className="paper-second"
      ref={frame}
      role="img"
      style={{ '--paper-second': width / height } as CSSProperties}
    >
      {part ? (
        <span
          className="paper-second__part"
          style={{
            left: `${(part.x / width) * 100}%`,
            top: `${(part.y / height) * 100}%`,
            width: `${(part.width / width) * 100}%`,
            height: `${(part.height / height) * 100}%`,
          }}
        />
      ) : null}
    </div>
  )
}

/** The page alone, or beside the picture of another file. */
export function ComparedStage({ comparison }: { readonly comparison: PaperComparison }) {
  const { session } = comparison
  const compared = useSyncExternalStore(comparison.subscribe, comparison.getState)
  const shown = compared.state === 'shown' ? compared : undefined
  const room = useRef<HTMLDivElement>(null)

  useEffect(() => () => comparison.stop(), [comparison])

  useLayoutEffect(() => {
    const element = room.current?.querySelector('.paper-room')
    if (!shown || !element) return
    // The page has less room now. The chosen place fills it.
    const ratio = window.devicePixelRatio
    session.resize({
      width: Math.round(element.clientWidth * ratio),
      height: Math.round(element.clientHeight * ratio),
      ratio,
    })
    const { choice } = session.getState()
    const page = pageOf(choice)
    if (choice?.kind === 'page-region' && page !== undefined)
      session.showPage(page, { area: choice.area })
  }, [session, shown])

  useEffect(() => {
    if (!shown) return
    const stop = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      comparison.stop()
    }
    window.addEventListener('keydown', stop)
    return () => window.removeEventListener('keydown', stop)
  }, [comparison, shown])

  return (
    <div className="paper-compared" data-shown={shown ? 'true' : undefined}>
      <div className="paper-compared__side">
        {shown ? (
          <p className="paper-compared__name">
            <strong>{shown.place}</strong> <span>{session.paper.name}</span>
          </p>
        ) : null}
        <div className="paper-compared__room" ref={room}>
          <PageCanvas session={session} />
        </div>
      </div>
      {shown ? (
        <div className="paper-compared__side">
          <p className="paper-compared__name">
            <strong>{shown.known ? 'Original file' : 'Chosen file'}</strong>{' '}
            <span>{shown.image.name}</span>
          </p>
          <div className="paper-compared__room paper-compared__second">
            <SecondPicture image={shown.image} part={shown.known?.original.part} />
          </div>
        </div>
      ) : null}
    </div>
  )
}
