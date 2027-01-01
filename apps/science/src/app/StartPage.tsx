import type { WorkbenchActionId } from '@pji-workbench/domain-science'
import { Button, Icon } from '@pji-workbench/ui'
import type { DomainUiContributions } from '@pji-workbench/workbench-core'
import type { SemanticSourceId, WorkspaceSnapshot } from '@pji-workbench/workspace'
import type { ReactNode } from 'react'

import type { Commands } from './useCommands.js'

/** What the center shows before a file is open. */
export function StartPage({
  commands,
  content,
  examples: featuredExamples,
  launch,
  onExamples: openGallery,
}: {
  readonly commands: Commands
  readonly content: DomainUiContributions['emptyState']
  readonly examples: readonly FeaturedExample[]
  /** The button for the linked EDS example. */
  readonly launch: ReactNode
  readonly onExamples: (query: string, trigger: HTMLElement) => void
}) {
  const { executeAction, executeCommand } = commands
  return (
    <section className="welcome" aria-labelledby="empty-start-title">
      <div className="welcome__drop">
        <p className="panel-kicker">{content.kicker}</p>
        <h2 id="empty-start-title">{content.heading}</h2>
        <p>{content.body}</p>
        <div className="welcome__actions">
          <Button
            onClick={() => {
              const actionId = content.primaryActionId
              if (actionId !== undefined) executeAction(actionId as WorkbenchActionId)
            }}
            variant="primary"
          >
            <Icon name="open" size={17} /> Open local file
          </Button>
          <Button onClick={(event) => openGallery('', event.currentTarget)}>
            <Icon name="examples" size={17} /> Browse examples
          </Button>
        </div>
        <p className="welcome__privacy">
          <Icon name="shield" size={15} /> Local files stay on this device
        </p>
      </div>
      {featuredExamples.length === 0 ? null : (
        <div className="welcome__examples">
          <h3>Explore real images</h3>
          <div className="welcome__grid">
            {featuredExamples.map((item) => (
              <Button
                key={item.id}
                className="specimen"
                onClick={(event) => openGallery(item.query, event.currentTarget)}
              >
                <span className="specimen__image" data-example={item.id}>
                  <img alt="" src={item.image} draggable={false} />
                </span>
                <span className="specimen__caption">
                  <strong>{item.name}</strong>
                  <small>{item.credit}</small>
                </span>
                <Icon name="right" size={16} />
              </Button>
            ))}
          </div>
        </div>
      )}
      {launch}
      <Button
        className="welcome__sample"
        variant="ghost"
        onClick={() => executeCommand('workspace.openSample')}
      >
        <Icon name="analyze" size={16} /> Try generated calibrated sample
        <span>0.42 nm/px</span>
      </Button>
    </section>
  )
}

export interface FeaturedExample {
  readonly id: string
  readonly name: string
  readonly credit: string
  readonly query: string
  readonly image: string
}

/** What the center shows when the project is open and its file is not. */
export function SourceMissing({
  onRebind: beginRebind,
  sources,
}: {
  readonly onRebind: (sourceId: SemanticSourceId) => void
  readonly sources: WorkspaceSnapshot['sources']
}) {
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
