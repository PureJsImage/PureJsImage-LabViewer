import { useCallback, useState } from 'react'

/** The one thing that a person can do about a problem. Without it the card can only be closed. */
export type ProblemAction =
  | { readonly kind: 'choose-again' }
  /** The image lacks a second file. The files that were chosen before are opened with it. */
  | { readonly kind: 'add-file'; readonly files: readonly File[] }
  | { readonly kind: 'show-formats' }

export interface Problem {
  readonly title?: string
  readonly text: string
  readonly action?: ProblemAction
}

/** The card at the bottom left, the note about a reader update, and the log. */
export function useMessages() {
  const [problem, setProblem] = useState<Problem>()
  const [readerNotice, setReaderNotice] = useState<string>()
  const [log, setLog] = useState<readonly string[]>([])

  const setError = useCallback(
    (text: string | undefined): void => setProblem(text === undefined ? undefined : { text }),
    [],
  )
  const appendLog = useCallback((message: string): void => {
    setLog((current) => [...current.slice(-20), `${new Date().toLocaleTimeString()} · ${message}`])
  }, [])

  return {
    appendLog,
    log,
    problem,
    readerNotice,
    setError,
    setLog,
    setProblem,
    setReaderNotice,
  } as const
}

export type Messages = ReturnType<typeof useMessages>
