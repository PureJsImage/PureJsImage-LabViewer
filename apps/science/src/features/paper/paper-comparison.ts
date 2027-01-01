import type { PageArea } from '@pji-workbench/contracts'

import { loadExample, sha256Of } from './example-paper.js'
import { type KnownPanel, panelAt } from './known-panels.js'
import { type Choice, type PaperSession, pageOf } from './paper-session.js'
import { choiceName } from './paper-words.js'
import type { SecondImage } from './second-image.js'

export type Comparison =
  | { readonly state: 'none' }
  | { readonly state: 'reading'; readonly file: string }
  | { readonly state: 'failed'; readonly file: string; readonly reason: string }
  | {
      readonly state: 'shown'
      /** "Panel C of the paper", or the name of the chosen place. */
      readonly place: string
      readonly image: SecondImage
      /** Only when the file is the known original of this panel, byte for byte. */
      readonly known: KnownPanel | undefined
    }

const NONE: Comparison = { state: 'none' }

const areaOf = (choice: Choice): PageArea | undefined =>
  choice.kind === 'page-region' ? choice.area : undefined

/** One other file beside the chosen place. It ends when a person chooses another place. */
export class PaperComparison {
  readonly #listeners = new Set<() => void>()
  #state: Comparison = NONE
  #choice: Choice | undefined
  #work = new AbortController()

  constructor(
    readonly session: PaperSession,
    readonly panels: readonly KnownPanel[],
    readonly readImage: (file: File, signal: AbortSignal) => Promise<SecondImage>,
  ) {
    session.subscribe(() => {
      if (this.#state.state !== 'none' && session.getState().choice !== this.#choice) this.stop()
    })
  }

  readonly getState = (): Comparison => this.#state

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  #set(state: Comparison): void {
    this.#state = state
    for (const listener of this.#listeners) listener()
  }

  panelOf(choice: Choice): KnownPanel | undefined {
    return panelAt(this.panels, { page: pageOf(choice), area: areaOf(choice) })
  }

  /** With a file of the person, or with the original of a known panel from this site. */
  async show(choice: Choice, chosen?: File): Promise<void> {
    const panel = this.panelOf(choice)
    const file = chosen?.name ?? panel?.original.name
    if (file === undefined) return
    this.#work.abort()
    this.#work = new AbortController()
    const { signal } = this.#work
    this.#choice = choice
    this.#set({ state: 'reading', file })
    try {
      let other = chosen
      if (!other) {
        if (!panel) return
        const { blob, name } = await loadExample(panel.original, signal)
        other = new File([blob], name, { type: 'image/tiff' })
      }
      const original = panel?.original
      const known =
        other.size === original?.sizeBytes && (await sha256Of(other)) === original.sha256
          ? panel
          : undefined
      const image = await this.readImage(other, signal)
      if (signal.aborted) return
      this.#set({
        state: 'shown',
        place: known ? `Panel ${known.letter} of the paper` : choiceName(choice),
        image,
        known,
      })
    } catch (error) {
      if (signal.aborted) return
      const reason = error instanceof Error ? error.message : 'This file could not be read.'
      this.#set({ state: 'failed', file, reason })
    }
  }

  stop(): void {
    this.#work.abort()
    this.#choice = undefined
    if (this.#state.state !== 'none') this.#set(NONE)
  }
}
