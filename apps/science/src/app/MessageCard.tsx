import { Button, Icon, IconButton } from '@pji-workbench/ui'
import { type ReactNode, useRef } from 'react'
import type { Problem } from './useMessages.js'

/** A message at the bottom left of the image. There it covers no tool and no scale. */
function Card({
  action,
  children,
  onClose,
  role,
  testId,
  title,
}: {
  /** Without an action the only button closes the card. */
  readonly action?: ReactNode
  readonly children: ReactNode
  readonly onClose?: () => void
  readonly role: 'alert' | 'status'
  readonly testId?: string
  readonly title?: string | undefined
}) {
  return (
    <div className="message-card" data-testid={testId} role={role}>
      {title === undefined ? null : <strong>{title}</strong>}
      <p>{children}</p>
      <div className="button-row">
        {action}
        {onClose === undefined ? null : action === undefined ? (
          <Button onClick={onClose}>Close</Button>
        ) : (
          <IconButton label="Close message" onClick={onClose}>
            <Icon name="close" size={16} />
          </IconButton>
        )}
      </div>
    </div>
  )
}

export function NoticeCard({
  onClose,
  text,
}: {
  readonly onClose: () => void
  readonly text: string
}) {
  return (
    <Card onClose={onClose} role="status" testId="reader-update">
      {text}
    </Card>
  )
}

/** The reader of images ended by itself. Only a new start helps. */
export function CrashCard({ onRestart }: { readonly onRestart: () => void }) {
  return (
    <Card
      action={<Button onClick={onRestart}>Start it again</Button>}
      role="alert"
      title="The part of the Lab that reads images stopped"
    >
      Your project is unchanged. Its files are read again after the start.
    </Card>
  )
}

/** A failed step: what it was, the reason, and one action. */
export function ProblemCard({
  onChooseAgain,
  onClose,
  onFiles,
  onRebind,
  onShowFormats,
  problem: { action, text, title },
}: {
  readonly onChooseAgain: () => void
  readonly onClose: () => void
  readonly onFiles: (files: readonly File[]) => void
  /** Set while a project waits for its file. That file is then the thing to choose. */
  readonly onRebind: (() => void) | undefined
  readonly onShowFormats: () => void
  readonly problem: Problem
}) {
  const input = useRef<HTMLInputElement>(null)
  const button =
    onRebind !== undefined ? (
      <Button onClick={onRebind}>Choose the file</Button>
    ) : action?.kind === 'add-file' ? (
      <>
        <Button onClick={() => input.current?.click()}>Choose the file</Button>
        <input
          aria-label="Choose the second file"
          className="visually-hidden"
          multiple
          onChange={(event) => {
            const added = [...(event.target.files ?? [])]
            const names = new Set(added.map(({ name }) => name))
            if (added.length > 0)
              onFiles([...action.files.filter(({ name }) => !names.has(name)), ...added])
          }}
          ref={input}
          tabIndex={-1}
          type="file"
        />
      </>
    ) : action?.kind === 'show-formats' ? (
      <Button onClick={onShowFormats}>Which files can I open?</Button>
    ) : action?.kind === 'choose-again' ? (
      <Button onClick={onChooseAgain}>Choose another file</Button>
    ) : undefined
  return (
    <Card action={button} onClose={onClose} role="alert" title={title}>
      {text}
    </Card>
  )
}
