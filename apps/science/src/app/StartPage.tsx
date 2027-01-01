import type { WorkbenchActionId } from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { Button, Icon, Menu } from '@pji-workbench/ui'
import type { DomainUiContributions } from '@pji-workbench/workbench-core'
import {
  type SemanticSourceId,
  sourceLocatorRequiresRebind,
  type WorkspaceSnapshot,
} from '@pji-workbench/workspace'
import { useEffect, useEffectEvent, useState } from 'react'

import { ExampleTile } from '../features/examples/ExampleTile.js'
import type { Examples } from '../features/examples/useExamples.js'

/**
 * Before a file is open, files can be dropped anywhere in the window. Outside the image area the
 * browser would leave the Lab and show the file by itself. True while files are over the window.
 */
function useFileDrop(onFiles: (files: readonly File[]) => void): boolean {
  const [over, setOver] = useState(false)
  const open = useEffectEvent(onFiles)
  useEffect(() => {
    let timer: number | undefined
    const drag = (event: DragEvent): void => {
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      setOver(true)
      // The browser repeats this event while files are over the window, and then stops.
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setOver(false), 500)
    }
    const drop = (event: DragEvent): void => {
      setOver(false)
      // The image area has opened them.
      if (event.defaultPrevented || !event.dataTransfer?.files.length) return
      event.preventDefault()
      open([...event.dataTransfer.files])
    }
    window.addEventListener('dragover', drag)
    window.addEventListener('drop', drop)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('dragover', drag)
      window.removeEventListener('drop', drop)
    }
  }, [])
  return over
}

/** What the center shows before a file is open. */
export function StartPage({
  client,
  content,
  examples,
  onAction,
  onFiles,
  onFormats,
  onGallery,
  onOpenCitation,
  onOmeZarr,
  onProject,
  onWebAddress,
}: {
  readonly client: ImagingWorkerClient
  readonly content: DomainUiContributions['emptyState']
  readonly examples: Examples
  readonly onAction: (id: WorkbenchActionId) => void
  readonly onFiles: (files: readonly File[]) => void
  /** Shows the list of all formats. */
  readonly onFormats: () => void
  readonly onGallery: (trigger: HTMLElement) => void
  /** A citation alone, or together with its file. */
  readonly onOpenCitation: () => void
  readonly onOmeZarr: (kind: 'directory' | 'zip') => void
  /** The dialogs of these two give the focus back to `trigger`. */
  readonly onProject: (trigger: HTMLElement) => void
  readonly onWebAddress: (trigger: HTMLElement) => void
}) {
  const { attempt, cancel, featured, open, others } = examples
  const { body, heading, primaryActionId } = content
  const dropping = useFileDrop(onFiles)
  return (
    <section aria-labelledby="start-title" className="start" data-dropping={dropping}>
      <div className="start__open">
        <h2 id="start-title">{heading}</h2>
        <div className="start__actions">
          <Button
            onClick={() => {
              if (primaryActionId !== undefined) onAction(primaryActionId as WorkbenchActionId)
            }}
            variant="primary"
          >
            <Icon name="open" size={16} /> Open files
          </Button>
          <Button onClick={onOpenCitation}>
            <QuoteIcon /> Open a citation
          </Button>
          <p>{body}</p>
        </div>
      </div>
      <h3 id="start-examples">Examples</h3>
      <ul aria-labelledby="start-examples" className="start__examples">
        {featured.map((scenario) => (
          <ExampleTile
            attempt={attempt?.id === scenario.id ? attempt : undefined}
            client={client}
            key={scenario.id}
            onCancel={cancel}
            onOpen={() => void open(scenario)}
            scenario={scenario}
          />
        ))}
        <li className="example-tile example-tile--all">
          <strong>All examples</strong>
          <p>
            {others} more: bacteria, viruses, cells, linked EDS counts, and generated images with
            known answers.
          </p>
          <Button onClick={(event) => onGallery(event.currentTarget)}>
            <Icon name="examples" size={16} /> Show all examples
          </Button>
        </li>
      </ul>
      <div className="start__links">
        <Button onClick={(event) => onProject(event.currentTarget)} variant="ghost">
          Saved project
        </Button>
        <Button onClick={(event) => onWebAddress(event.currentTarget)} variant="ghost">
          Web address
        </Button>
        <Menu
          items={[
            { id: 'directory', label: 'OME-Zarr folder', onSelect: () => onOmeZarr('directory') },
            { id: 'zip', label: 'OME-Zarr ZIP', onSelect: () => onOmeZarr('zip') },
          ]}
          label="OME-Zarr folder or ZIP"
        />
        <Button onClick={onFormats} variant="ghost">
          Which files can I open?
        </Button>
      </div>
    </section>
  )
}

/** Two marks of a quotation, in the line width of the other icons. */
function QuoteIcon() {
  return (
    <svg
      aria-hidden="true"
      className="ui-icon"
      fill="none"
      height={16}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.7}
      viewBox="0 0 24 24"
      width={16}
    >
      <path d="M10 5H4v7h6V5Zm0 7c0 4-2 6-5 7M20 5h-6v7h6V5Zm0 7c0 4-2 6-5 7" />
    </svg>
  )
}

/** What the center shows when the project is open and its file is not. */
export function SourceMissing({
  active,
  onOpenAgain,
  onRebind: beginRebind,
  sources,
}: {
  /** The source that the project shows. */
  readonly active: SemanticSourceId | undefined
  readonly onOpenAgain: () => void
  readonly onRebind: (sourceId: SemanticSourceId) => void
  readonly sources: WorkspaceSnapshot['sources']
}) {
  const shown = sources.find(({ id }) => id === active)
  // Only a file of this device has to be chosen again. All others can be read where they are.
  if (shown !== undefined && (shown.bound || !sourceLocatorRequiresRebind(shown.locator)))
    return (
      <section className="empty-start" aria-labelledby="empty-start-title">
        <Icon name="open" size={30} />
        <h2 id="empty-start-title">{shown.label} is not open</h2>
        <p>Your project is unchanged.</p>
        <div className="empty-start__actions">
          <Button onClick={onOpenAgain} variant="primary">
            <Icon name="open" size={16} /> Open it again
          </Button>
        </div>
      </section>
    )
  return (
    <section className="empty-start" aria-labelledby="empty-start-title">
      <Icon name="open" size={30} />
      <p className="panel-kicker">Project open · source not bound</p>
      <h2 id="empty-start-title">
        {(sources.find((reference) => !reference.bound) ?? sources[0])?.label ?? 'This source'} must
        be rebound
      </h2>
      <p>Select the original file. Its identity will be checked before analysis can replay.</p>
      <div className="empty-start__actions">
        <Button
          onClick={() => {
            const unbound = sources.find((reference) => !reference.bound) ?? sources[0]
            if (unbound !== undefined) beginRebind(unbound.id)
          }}
          variant="primary"
        >
          <Icon name="open" size={16} /> Choose source files
        </Button>
      </div>
    </section>
  )
}
