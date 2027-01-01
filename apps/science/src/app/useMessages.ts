import { useCallback, useState } from 'react'

/** The error card, the note about a reader update, and the log. */
export function useMessages() {
  const [error, setError] = useState<string>()
  const [readerNotice, setReaderNotice] = useState<string>()
  const [log, setLog] = useState<readonly string[]>([])

  const appendLog = useCallback((message: string): void => {
    setLog((current) => [...current.slice(-20), `${new Date().toLocaleTimeString()} · ${message}`])
  }, [])

  return { appendLog, error, log, readerNotice, setError, setLog, setReaderNotice } as const
}

export type Messages = ReturnType<typeof useMessages>
