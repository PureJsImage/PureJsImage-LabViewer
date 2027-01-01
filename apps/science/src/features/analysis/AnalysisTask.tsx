import { Icon } from '@pji-workbench/ui'
import { type ReactNode, useEffect, useId, useRef } from 'react'

/** One question of the Analysis tab. Its form is there only while it is open. */
export function AnalysisTask({
  children,
  onToggle,
  open,
  summary,
  title,
}: {
  readonly children: ReactNode
  readonly onToggle: () => void
  readonly open: boolean
  /** What it answers, in a few words. */
  readonly summary: string
  readonly title: string
}) {
  const id = useId()
  const section = useRef<HTMLElement>(null)
  const wasOpen = useRef(open)
  // The form above closes at the same time, so the title would jump out of sight.
  useEffect(() => {
    if (open && !wasOpen.current) section.current?.scrollIntoView({ block: 'nearest' })
    wasOpen.current = open
  }, [open])
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="analysis-task"
      data-open={open ? 'true' : undefined}
      ref={section}
    >
      <h3>
        <button aria-controls={id} aria-expanded={open} onClick={onToggle} type="button">
          <span>
            <span id={`${id}-title`}>{title}</span>
            <small>{summary}</small>
          </span>
          <Icon name={open ? 'down' : 'right'} size={14} />
        </button>
      </h3>
      <div id={id}>{open ? children : null}</div>
    </section>
  )
}
