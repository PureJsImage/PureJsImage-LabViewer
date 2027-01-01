import { type ReactNode, useState } from 'react'

/** A closed part with a name. What is inside is worked out when somebody opens it. */
export function Details({
  children,
  summary,
}: {
  readonly children: () => ReactNode
  readonly summary: string
}) {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <details className="info-details" onToggle={(event) => setIsOpen(event.currentTarget.open)}>
      <summary>{summary}</summary>
      {isOpen ? children() : null}
    </details>
  )
}
