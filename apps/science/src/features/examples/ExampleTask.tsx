import type { ExampleCardV1 } from '@pji-workbench/test-corpus'
import { Icon, IconButton } from '@pji-workbench/ui'
import './example-task.css'

/** The first thing to do with an example. It stays on the image until it is done or closed. */
export function ExampleTask({
  onClose,
  task,
}: {
  readonly onClose: () => void
  readonly task: ExampleCardV1
}) {
  return (
    <div className="example-task" role="status">
      <p>
        <strong>{task.task}.</strong> {task.how}
      </p>
      <IconButton label="Close this hint" onClick={onClose}>
        <Icon name="close" size={14} />
      </IconButton>
    </div>
  )
}
