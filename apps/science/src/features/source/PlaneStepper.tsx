import { Button } from '@pji-workbench/ui'
import type { ReactNode } from 'react'
import { SourceIcon } from './source-icons.js'

/** The place on an axis, between the buttons for the sample before and the next one. */
export function PlaneStepper({
  children,
  count,
  index,
  keys = false,
  names,
  onIndex,
  text,
}: {
  /** A button between the two arrows. */
  readonly children?: ReactNode
  readonly count: number
  readonly index: number
  /** The keys [ and ] do the same. */
  readonly keys?: boolean
  readonly names: Readonly<{ before: string; next: string }>
  readonly onIndex: (index: number) => void
  /** "10 of 131, 349.45368 GHz" */
  readonly text: string
}) {
  const [number, ...place] = text.split(', ')
  return (
    <div className="plane-stepper">
      <Button
        aria-label={names.before}
        className="ui-icon-button"
        disabled={index <= 0}
        onClick={() => onIndex(index - 1)}
        title={keys ? `${names.before}, [` : names.before}
        variant="ghost"
      >
        <SourceIcon name="before" />
      </Button>
      {children}
      <output>
        {number}
        {place.length === 0 ? null : (
          <>
            , <strong>{place.join(', ')}</strong>
          </>
        )}
      </output>
      <Button
        aria-label={names.next}
        className="ui-icon-button"
        disabled={index >= count - 1}
        onClick={() => onIndex(index + 1)}
        title={keys ? `${names.next}, ]` : names.next}
        variant="ghost"
      >
        <SourceIcon name="next" />
      </Button>
    </div>
  )
}
