import {
  EvidenceError,
  type EvidenceErrorCode,
  formatBytes,
  type StructuredCloneBlob,
} from '@pji-workbench/contracts'
import type { EvidenceWorkerClient } from '@pji-workbench/imaging/evidence'
import { Button } from '@pji-workbench/ui'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { PaperView } from '../../app/center-slots.js'
import type { PaperSession } from './paper-session.js'
import type { PaperCitation, PaperCredit } from './paper-view-types.js'

/** Only a visitor who opens a paper loads the view and the words for it. */
const loadView = () => import('./paper-view.js')
const loadWords = () => import('./paper-words.js')

const HEAD_BYTES = 1_024
/** From here on the person sees how much of the file is read. */
const LARGE_FILE = 20_000_000

/** Rejects when the person stops waiting. */
const aborted = (signal: AbortSignal): Promise<never> =>
  new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    if (signal.aborted) reject(signal.reason)
  })

/** A PDF can have other bytes before its mark, so the name of the file does not decide. */
export async function isPaper(file: Blob): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer())
  return new TextDecoder('latin1').decode(head).includes('%PDF-')
}

/** The name of the file and the reason stand apart, for the card of a failed open. */
export class PaperNotOpened extends Error {
  readonly file: string
  readonly reason: string

  constructor(file: string, reason: string) {
    super(`Could not open ${file}. ${reason}`)
    this.name = 'PaperNotOpened'
    this.file = file
    this.reason = reason
  }
}

export interface PaperOpening {
  readonly name: string
  readonly bytes: number
  readonly loaded: number
  cancel(): void
}

export interface PaperOptions {
  readonly credit?: PaperCredit
  /** A saved citation. Its place opens with the paper. */
  readonly citation?: PaperCitation
  readonly signal?: AbortSignal
}

/**
 * The open paper. A new one takes its place only after its first page is drawn. Until then, and
 * after every failure, the view before stays as it is.
 */
export function usePaper({
  evidence,
  onChooseFile,
  onShowPanel,
  room,
}: {
  readonly evidence: EvidenceWorkerClient
  readonly onChooseFile?: () => void
  readonly onShowPanel?: () => void
  /** The size that the page will have, in CSS pixels. */
  readonly room: () => { readonly width: number; readonly height: number }
}) {
  const [view, setView] = useState<PaperView>()
  const [opening, setOpening] = useState<PaperOpening>()
  const attempt = useRef<AbortController>(undefined)
  const current = useRef<PaperSession>(undefined)
  const checked = useRef<PaperCitation>(undefined)
  /** The citation that the person chooses another file for. */
  const wanted = useRef<PaperCitation>(undefined)
  const latest = useRef({ onChooseFile, onShowPanel, room })
  latest.current = { onChooseFile, onShowPanel, room }

  const close = useCallback((): void => {
    const session = current.current
    current.current = undefined
    setView(undefined)
    session?.close()
  }, [])

  const cancel = useCallback((): void => attempt.current?.abort(), [])

  /** False when it was cancelled. A failure rejects with a text for the person. */
  const open = useCallback(
    async (
      file: { readonly name: string; readonly blob: StructuredCloneBlob },
      { citation, credit, signal: outer }: PaperOptions = {},
    ): Promise<boolean> => {
      attempt.current?.abort()
      const control = new AbortController()
      attempt.current = control
      const signal = outer ? AbortSignal.any([control.signal, outer]) : control.signal
      const bytes = file.blob.size
      const show = (loaded: number): void => setOpening({ name: file.name, bytes, loaded, cancel })
      show(0)
      let started: PaperSession | undefined
      try {
        const loading = loadView().catch((error: unknown) => {
          throw new EvidenceError('CODE_UNAVAILABLE', String(error))
        })
        // It is awaited only after the file is open. A failure must not be lost until then.
        loading.catch(() => undefined)
        const paper = await evidence.openPaper(file, {
          signal,
          onProgress: (loaded) => {
            if (!signal.aborted) show(loaded)
          },
        })
        const release = (): void => void evidence.closePaper(paper.paperId).catch(() => undefined)
        // The code can be slower than the file. "Cancel" must not wait for it.
        const parts = await Promise.race([loading, aborted(signal)]).catch((error: unknown) => {
          release()
          throw error
        })
        const { width, height } = latest.current.room()
        const ratio = window.devicePixelRatio
        const session = parts.openSession(paper, evidence, {
          width: Math.max(1, Math.round(width * ratio)),
          height: Math.max(1, Math.round(height * ratio)),
          ratio,
        })
        started = session
        const [panels] = await Promise.all([parts.knownPanels(file.blob), session.start(signal)])
        signal.throwIfAborted()
        const before = current.current
        // Not when the person closed the citation in the meantime.
        const asked = citation ?? (before?.getState().citation ? wanted.current : undefined)
        wanted.current = undefined
        checked.current = asked
        current.current = session
        setView(
          parts.viewOf({
            credit,
            onChooseFile: () => {
              wanted.current = checked.current
              latest.current.onChooseFile?.()
            },
            onClose: close,
            onShowPanel: () => latest.current.onShowPanel?.(),
            panels,
            session,
          }),
        )
        before?.close()
        if (asked) session.openCitation(asked.name, asked.content, asked.text)
        return true
      } catch (error) {
        started?.close()
        if (signal.aborted) return false
        const code: EvidenceErrorCode =
          error instanceof EvidenceError ? error.code : 'INTERNAL_ERROR'
        const reason = await loadWords().then(
          ({ problemText }) => problemText(code),
          () => 'A part of the Lab did not load. Check the connection and reload the page.',
        )
        if (signal.aborted) return false
        throw new PaperNotOpened(file.name, reason)
      } finally {
        if (attempt.current === control) {
          attempt.current = undefined
          setOpening(undefined)
        }
      }
    },
    [cancel, close, evidence],
  )

  /** A citation for the paper that is open. False when none is open. */
  const check = useCallback((citation: PaperCitation): boolean => {
    checked.current = citation
    current.current?.openCitation(citation.name, citation.content, citation.text)
    return current.current !== undefined
  }, [])

  const busy = opening !== undefined
  useEffect(() => {
    if (!busy) return
    const stop = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      cancel()
    }
    window.addEventListener('keydown', stop)
    return () => window.removeEventListener('keydown', stop)
  }, [busy, cancel])

  return { cancel, check, close, open, opening, view } as const
}

export type Paper = ReturnType<typeof usePaper>

/** Lies over the image before, which stays and works. It shows itself after 300 ms. */
export function PaperOpeningBar({ opening }: { readonly opening: PaperOpening }) {
  const { bytes, cancel, loaded, name } = opening
  return (
    <div className="paper-opening" role="status">
      <strong>Opening {name}</strong>
      {bytes < LARGE_FILE ? null : (
        <span>
          {formatBytes(loaded).replace(/ MB$/u, '')} of {formatBytes(bytes)}
        </span>
      )}
      <Button onClick={cancel}>Cancel</Button>
    </div>
  )
}
