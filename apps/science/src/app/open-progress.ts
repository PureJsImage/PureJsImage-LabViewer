import { formatBytes } from '@pji-workbench/contracts'
import type { ImagingWorkerClient, OpenProgress } from '@pji-workbench/imaging'
import { type CSSProperties, useEffect, useState } from 'react'

/** "12 of 145 MB" */
export function progressText({ bytesRead, totalBytes }: OpenProgress): string {
  const [read = '', readUnit] = formatBytes(bytesRead).split(/\s/u)
  const total = formatBytes(totalBytes)
  return `${total.endsWith(readUnit ?? '') ? read : formatBytes(bytesRead)} of ${total}`
}

/** The length of a bar, for its `style`. */
export const progressStyle = (
  progress: OpenProgress | undefined,
): (CSSProperties & { readonly '--read': string }) | undefined =>
  progress && { '--read': `${(100 * progress.bytesRead) / progress.totalBytes}%` }

/** A file that is there sooner shows no numbers. Nobody could read them. */
const QUIET_MILLISECONDS = 500

/**
 * How much of the file that opens now was read, or nothing in its first half second. Use it in the
 * small part that shows it: that part is drawn again up to ten times per second.
 */
export function useOpenProgress(
  client: ImagingWorkerClient,
  opening = true,
): OpenProgress | undefined {
  const [progress, setProgress] = useState<OpenProgress>()
  useEffect(() => {
    if (!opening) return
    setProgress(undefined)
    const started = performance.now()
    return client.onOpenProgress((next) => {
      if (performance.now() - started < QUIET_MILLISECONDS) return
      // A late message of the opening before does not count.
      setProgress((now) => (now && now.generation > next.generation ? now : next))
    })
  }, [client, opening])
  return opening ? progress : undefined
}
