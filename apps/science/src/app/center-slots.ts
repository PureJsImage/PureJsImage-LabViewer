import type { Bounds } from '@pji-workbench/viewport'
import type { ReactNode } from 'react'
import type { FileKind } from './open-file.js'

/**
 * A paper, or a file with only spectra, in the place of the image. The frame puts each part where
 * it belongs. The view owns its page, its tools and its tabs.
 */
export interface PaperView {
  /** The name of the file, for the bar at the top. */
  readonly name: string
  /** Missing for a paper. */
  readonly kind?: FileKind
  /** The strip of pages, 160 px wide. The Files panel opens over the same column. */
  readonly pages?: ReactNode
  /** The tools for the page, 36 px high. */
  readonly viewBar?: ReactNode
  readonly page: ReactNode
  /** The panel at the right with the tabs Place, Pictures and Info. */
  readonly panel: ReactNode
  /** The left side of the line at the bottom: page and place. */
  readonly status: ReactNode
  /** The right side of the line at the bottom: who made the paper, and its license. */
  readonly credit?: string
  /** Shows a page, counted from 1, ready to draw a region on it. */
  readonly showPage?: (page: number) => void
  /** If a person chose a region or a stored picture. */
  readonly choice?: {
    readonly isMade: () => boolean
    readonly subscribe: (listener: () => void) => () => void
  }
}

/** A place that a citation names, in pixels of the plane on the screen. */
export interface CitedPlace {
  readonly bounds: Bounds
  /** The number at this place in the open file, for example "Mean 953.6 nm now". */
  readonly note: string
}

/**
 * What the Lab knows about an opened citation. Only the last three states have a place, because
 * only they read the file. The place is drawn on the image and is no region of the project.
 */
export type CitationView =
  | {
      readonly state: 'checking' | 'file-needed' | 'unreadable' | 'not-a-citation' | 'newer-format'
    }
  | {
      /** The answer of the library: `yes`, `unclear` or `no`. */
      readonly state: 'yes' | 'unclear' | 'no'
      readonly place: CitedPlace
    }

/** The place to draw, and if the citation is confirmed. Color never stands alone: see `label`. */
export function citedMark(
  citation: CitationView | undefined,
): (CitedPlace & { readonly label: string; readonly confirmed: boolean }) | undefined {
  if (citation === undefined || !('place' in citation)) return undefined
  return { ...citation.place, label: 'Cited place', confirmed: citation.state === 'yes' }
}
