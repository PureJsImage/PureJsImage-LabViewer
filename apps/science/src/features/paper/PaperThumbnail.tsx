import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'

import type { PaperSession } from './paper-session.js'

/** A small drawing that the session keeps: a page, or a stored picture. */
export function PaperThumbnail({
  className,
  page,
  picture,
  session,
}: {
  readonly className: string
  readonly page?: number
  readonly picture?: number
  readonly session: PaperSession
}) {
  const place = useRef<HTMLSpanElement>(null)
  const canvas = useSyncExternalStore(session.subscribe, () =>
    page !== undefined
      ? session.thumbnail(page)
      : picture === undefined
        ? undefined
        : session.pictureThumbnail(picture),
  )
  useLayoutEffect(() => {
    const holder = place.current
    if (!holder || !canvas) return
    // The same canvas can stand in two places, so each place draws its own copy of a small picture.
    const copy = document.createElement('canvas')
    copy.width = canvas.width
    copy.height = canvas.height
    copy.getContext('2d')?.drawImage(canvas, 0, 0)
    holder.replaceChildren(copy)
    return () => holder.replaceChildren()
  }, [canvas])
  return (
    <span
      aria-hidden="true"
      className={className}
      data-drawn={canvas ? 'true' : undefined}
      ref={place}
    />
  )
}
