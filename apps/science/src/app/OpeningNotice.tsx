import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { Button } from '@pji-workbench/ui'
import { progressStyle, progressText, useOpenProgress } from './open-progress.js'

/** The bar over the image while a file opens. The image before stays under it. */
export function OpeningNotice({
  client,
  name,
  onCancel,
}: {
  readonly client: ImagingWorkerClient
  readonly name: string
  readonly onCancel: () => void
}) {
  const progress = useOpenProgress(client)
  return (
    <div
      className="opening-notice"
      data-read={progress !== undefined}
      role="status"
      style={progressStyle(progress)}
    >
      <span className="opening-notice__bar" />
      <span>Opening {name}</span>
      {progress === undefined ? null : (
        // It changes too often to be read aloud.
        <span aria-hidden="true">{progressText(progress)}</span>
      )}
      <Button onClick={onCancel}>Cancel</Button>
    </div>
  )
}
