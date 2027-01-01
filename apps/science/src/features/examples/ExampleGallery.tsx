import { formatBytes } from '@pji-workbench/contracts'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import type { ExampleScenarioV1, ExampleWorkflowV1 } from '@pji-workbench/test-corpus'
import { Button, Icon, IconButton } from '@pji-workbench/ui'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'

import { handleDialogKeyDown } from '../../app/dialog-keyboard.js'
import { progressStyle, progressText, useOpenProgress } from '../../app/open-progress.js'
import {
  downloadSize,
  exampleGroup,
  filterExampleScenarios,
  GROUPS,
  LINKED_EDS,
  matchesSearch,
  orderExampleScenarios,
  splitCredit,
} from './example-model.js'
import type { ExampleAttempt, Examples } from './useExamples.js'
import './example-gallery.css'

/** All examples in groups, with a search, their credits and what one learns. */
export function ExampleGallery({
  client,
  examples,
  initialQuery,
  onClose,
  onOpenLinkedEds,
  returnFocusTo,
}: {
  readonly client: ImagingWorkerClient
  readonly examples: Examples
  readonly initialQuery: string
  readonly onClose: () => void
  readonly onOpenLinkedEds: () => void
  readonly returnFocusTo: HTMLElement | null
}) {
  const { attempt, cancel, enabled, open, recent } = examples
  const [query, setQuery] = useState(initialQuery)
  const returnFocus = useRef(
    returnFocusTo ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null),
  )
  const searchInput = useRef<HTMLInputElement>(null)
  const ordered = orderExampleScenarios(filterExampleScenarios(enabled, query), recent)
  const linkedEds = matchesSearch(query, LINKED_EDS.search)
  const count = ordered.length + (linkedEds ? 1 : 0)
  const opening = attempt?.failed === false

  useEffect(() => {
    const input = searchInput.current
    input?.focus()
    return () => {
      const target = returnFocus.current
      queueMicrotask(() => {
        if (!input?.isConnected) target?.focus()
      })
    }
  }, [])

  const close = (): void => {
    cancel()
    onClose()
  }
  const openAndClose = async (
    scenario: ExampleScenarioV1,
    script?: ExampleWorkflowV1,
  ): Promise<void> => {
    const outcome = await open(scenario, script)
    if (outcome === 'not-open') return
    // The focus goes on to the image, not back to the button of the library.
    if (outcome === 'open') returnFocus.current = null
    onClose()
  }

  return (
    <div className="url-dialog-backdrop">
      <section
        aria-label="Example library"
        aria-modal="true"
        className="url-dialog example-gallery"
        onKeyDown={(event) => handleDialogKeyDown(event, opening ? cancel : close)}
        role="dialog"
      >
        <div className="example-gallery__head">
          <h2>Example library</h2>
          <p className="example-gallery__note">
            An example loads only when you open it. Each card names its source.
          </p>
          <label className="example-gallery__search">
            <span className="visually-hidden">Search</span>
            <input
              onChange={(event) => setQuery(event.currentTarget.value)}
              placeholder="Search, for example FITS, virus or roughness"
              ref={searchInput}
              type="search"
              value={query}
            />
          </label>
          <p aria-live="polite" className="example-gallery__total">
            {count} {count === 1 ? 'example' : 'examples'}
          </p>
          <IconButton label="Close" onClick={close}>
            <Icon name="close" size={16} />
          </IconButton>
        </div>

        <div className="example-gallery__results">
          {count === 0 ? (
            <div className="example-gallery__none">
              <p>No example matches “{query.trim()}”.</p>
              <Button
                onClick={() => {
                  setQuery('')
                  searchInput.current?.focus()
                }}
              >
                Show all examples
              </Button>
            </div>
          ) : null}
          {GROUPS.map((group) => {
            const scenarios = ordered.filter((scenario) => exampleGroup(scenario) === group)
            const withEds = linkedEds && group === LINKED_EDS.group
            return scenarios.length === 0 && !withEds ? null : (
              <section aria-label={group} className="example-gallery__group" key={group}>
                <h3>{group}</h3>
                {withEds ? <LinkedEdsCard onOpen={onOpenLinkedEds} /> : null}
                {scenarios.map((scenario) => (
                  <ScenarioCard
                    attempt={attempt?.id === scenario.id ? attempt : undefined}
                    client={client}
                    key={scenario.id}
                    onCancel={cancel}
                    onOpen={(script) => void openAndClose(scenario, script)}
                    recent={recent.includes(scenario.id)}
                    scenario={scenario}
                  />
                ))}
              </section>
            )
          })}
        </div>
      </section>
    </div>
  )
}

/** The same form for every card: picture, words, buttons, and more on demand. */
function Card({
  actions,
  children,
  facts,
  line,
  picture,
  recent = false,
  task,
  title,
}: {
  readonly actions: ReactNode
  /** What the card tells when a person chooses "About". */
  readonly children: ReactNode
  readonly facts: string
  /** The credit, or how far the example is. */
  readonly line: ReactNode
  readonly picture: { readonly alt: string; readonly src: string }
  readonly recent?: boolean
  readonly task: string
  readonly title: string
}) {
  const id = useId()
  const [more, setMore] = useState(false)
  return (
    <article aria-labelledby={id} className="example-card">
      <img
        alt={picture.alt}
        className="example-card__picture"
        decoding="async"
        height={300}
        loading="lazy"
        src={picture.src}
        width={400}
      />
      <div className="example-card__words">
        <h4 id={id}>
          {title} {recent ? <span className="example-card__recent">Recent</span> : null}
        </h4>
        <p>{facts}</p>
        <p className="example-card__task">{task}</p>
        <div className="example-card__line">{line}</div>
      </div>
      <div className="example-card__buttons">
        {actions}
        <Button
          aria-controls={`${id}-more`}
          aria-expanded={more}
          onClick={() => setMore(!more)}
          variant="ghost"
        >
          About <Icon name="down" size={14} />
        </Button>
      </div>
      <div className="example-card__more" hidden={!more} id={`${id}-more`}>
        {children}
      </div>
    </article>
  )
}

function ScenarioCard({
  attempt,
  client,
  onCancel,
  onOpen,
  recent,
  scenario,
}: {
  readonly attempt: ExampleAttempt | undefined
  readonly client: ImagingWorkerClient
  readonly onCancel: () => void
  /** With a script the script opens too, next to the image. */
  readonly onOpen: (script?: ExampleWorkflowV1) => void
  readonly recent: boolean
  readonly scenario: ExampleScenarioV1
}) {
  const { calibration, card, format, initialAnalysis, learningGoals, license } = scenario
  const { modality, preview, source, summary, title } = scenario
  const [before, words, after] = splitCredit(scenario)
  const workflow = scenario.workflows[0]
  const size = downloadSize(scenario)
  const progress = useOpenProgress(client, attempt?.failed === false)
  return (
    <Card
      actions={
        <>
          <Button onClick={() => onOpen()}>
            {initialAnalysis === undefined ? 'Open example' : 'Open analyzed example'}
          </Button>
          {workflow === undefined || workflow.artifactKind === 'steps' ? null : (
            <Button onClick={() => onOpen(workflow)} variant="ghost">
              Show the script
            </Button>
          )}
        </>
      }
      facts={card.facts}
      line={
        attempt === undefined ? (
          <small>
            {before}
            <a href={license.url} rel="noreferrer" target="_blank">
              {words}
            </a>
            {after}
          </small>
        ) : attempt.failed ? (
          <strong className="example-card__problem" role="alert">
            It did not open. Check the connection and try again.
          </strong>
        ) : (
          <div
            className="example-card__opening"
            data-read={progress !== undefined}
            role="status"
            style={progressStyle(progress)}
          >
            <span>
              {size === 0 ? 'Opening' : 'Opening, '}
              {size === 0 ? null : (
                <span aria-hidden={progress !== undefined}>
                  {progress === undefined ? formatBytes(size) : progressText(progress)}
                </span>
              )}
            </span>
            <Button onClick={onCancel}>Cancel</Button>
          </div>
        )
      }
      picture={{ alt: preview.alt, src: preview.value }}
      recent={recent}
      task={card.task}
      title={title}
    >
      <p>{summary}</p>
      {initialAnalysis === undefined ? null : (
        <p>
          <strong>Opens with a result:</strong> {initialAnalysis.title}.{' '}
          {initialAnalysis.description}
        </p>
      )}
      {workflow?.artifactKind === 'steps' ? (
        <p>
          <strong>Try this:</strong> {workflow.summary}
        </p>
      ) : null}
      <strong>What you learn</strong>
      <ul>
        {learningGoals.map((goal) => (
          <li key={goal}>{goal}</li>
        ))}
      </ul>
      <dl>
        <dt>Kind of image</dt>
        <dd>{modality}</dd>
        <dt>Format</dt>
        <dd>{format}</dd>
        <dt>Size</dt>
        <dd>{size === 0 ? 'Made on this device' : formatBytes(size)}</dd>
        <dt>Scale</dt>
        <dd>{calibration}</dd>
        <dt>License</dt>
        <dd>
          <a href={license.url} rel="noreferrer" target="_blank">
            {license.id}
          </a>
        </dd>
        <dt>Credit</dt>
        <dd>
          {license.attribution} {preview.credit}{' '}
          {source.kind === 'generated' ? null : (
            <a href={source.landingPage} rel="noreferrer" target="_blank">
              Source
            </a>
          )}
        </dd>
      </dl>
    </Card>
  )
}

/** These files belong together, and the Lab has its own tool for them. They are no scenario. */
function LinkedEdsCard({ onOpen }: { readonly onOpen: () => void }) {
  return (
    <Card
      actions={<Button onClick={onOpen}>Open example</Button>}
      facts={LINKED_EDS.facts}
      line={<small>{LINKED_EDS.credit}</small>}
      picture={{ alt: `${LINKED_EDS.title} preview`, src: LINKED_EDS.picture }}
      task={LINKED_EDS.task}
      title={LINKED_EDS.title}
    >
      <p>{LINKED_EDS.summary}</p>
      <strong>What you learn</strong>
      <ul>
        {LINKED_EDS.goals.map((goal) => (
          <li key={goal}>{goal}</li>
        ))}
      </ul>
    </Card>
  )
}
