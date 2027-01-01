import type { CitationContent } from '@pji-workbench/contracts'
import type { ReactNode } from 'react'

/** Who made an example paper, from the manifest of the examples. */
export interface PaperCredit {
  /** For the line at the bottom. */
  readonly short: string
  /** The whole credit with the license, for the Info tab and for saved texts. */
  readonly full: string
  readonly url?: string
}

/** A saved citation that waits for its paper. */
export interface PaperCitation {
  /** The name of the JSON file. */
  readonly name: string
  readonly text: string
  readonly content: CitationContent
}

export interface PaperView {
  readonly name: string
  readonly pages: ReactNode
  readonly viewBar: ReactNode
  readonly page: ReactNode
  readonly panel: ReactNode
  readonly status: ReactNode
  readonly credit?: string
}
