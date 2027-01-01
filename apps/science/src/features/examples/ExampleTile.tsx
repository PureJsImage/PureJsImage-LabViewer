import { formatBytes } from '@pji-workbench/contracts'
import type { ExampleScenarioV1 } from '@pji-workbench/test-corpus'
import { Button } from '@pji-workbench/ui'
import { useId } from 'react'

import { downloadSize } from './example-model.js'
import type { ExampleAttempt } from './useExamples.js'
import './example-tile.css'

/** A card of the first screen. One click opens the example. */
export function ExampleTile({
  attempt,
  onCancel,
  onOpen,
  scenario,
}: {
  /** Set when this example is on its way or did not open. */
  readonly attempt: ExampleAttempt | undefined
  readonly onCancel: () => void
  readonly onOpen: () => void
  readonly scenario: ExampleScenarioV1
}) {
  const id = useId()
  const opening = attempt?.failed === false
  const { card, preview, title } = scenario
  return (
    <li
      aria-busy={opening}
      className="example-tile"
      data-state={attempt === undefined ? 'ready' : opening ? 'opening' : 'failed'}
    >
      <button
        aria-describedby={`${id}-words`}
        aria-labelledby={`${id}-name`}
        className="example-tile__open"
        onClick={() => {
          if (!opening) onOpen()
        }}
        type="button"
      >
        <span className="example-tile__picture">
          <img alt="" draggable={false} height={300} src={preview.value} width={400} />
        </span>
        <span className="example-tile__words">
          <strong id={`${id}-name`}>{title}</strong>
          <span className="example-tile__facts" id={`${id}-words`}>
            <span>{card.facts}</span> <span className="example-tile__task">{card.task}</span>{' '}
            <small>{card.credit}</small>
          </span>
        </span>
      </button>
      {attempt === undefined ? null : (
        <div className="example-tile__state" role={opening ? 'status' : 'alert'}>
          <span>
            {opening
              ? `Opening, ${formatBytes(downloadSize(scenario))}`
              : 'This example did not load. Check the connection.'}
          </span>
          {opening ? (
            <Button onClick={onCancel}>Cancel</Button>
          ) : (
            <Button onClick={onOpen}>Try again</Button>
          )}
        </div>
      )}
    </li>
  )
}
