import { operationTitle, parameterRows } from '@pji-workbench/domain-science'
import { Button, VisuallyHidden } from '@pji-workbench/ui'
import type { WorkspaceHistoryEntry, WorkspaceSnapshot } from '@pji-workbench/workspace'

/** How the results were made: the analysis, the changes of the project, and what happened. */
export function Steps({
  history,
  log,
  onDeleteNode,
  onShowAnalysis,
  workspace,
}: {
  readonly history: readonly WorkspaceHistoryEntry[]
  readonly log: readonly string[]
  readonly onDeleteNode: (nodeId: string) => void
  readonly onShowAnalysis: () => void
  readonly workspace: WorkspaceSnapshot
}) {
  const { graph } = workspace.analysis
  const used = new Set(
    graph.nodes.flatMap(({ inputs }) =>
      inputs.flatMap(({ source }) => (source.kind === 'node' ? [source.nodeId] : [])),
    ),
  )
  return (
    <div className="steps">
      <section aria-label="Analysis steps">
        <header>
          <h3>Analysis</h3>
          {graph.nodes.length === 0 ? null : (
            <Button onClick={onShowAnalysis}>Show in Analysis</Button>
          )}
        </header>
        {graph.nodes.length === 0 ? (
          <p className="panel-note">No steps yet. They are saved with this project.</p>
        ) : (
          <ol className="steps__list">
            {graph.nodes.map(({ id, label, operation, parameters }) => {
              const title = operationTitle(operation.id, label)
              const rows = parameterRows(parameters)
              return (
                <li key={id}>
                  <div className="steps__head">
                    <strong>{title}</strong>
                    <small>version {operation.version}</small>
                    <Button
                      disabled={used.has(id)}
                      onClick={() => onDeleteNode(id)}
                      title={used.has(id) ? 'A later step needs this one.' : undefined}
                      variant="ghost"
                    >
                      Delete <VisuallyHidden>{title}</VisuallyHidden>
                    </Button>
                  </div>
                  {rows.length === 0 ? null : (
                    <dl>
                      {rows.map(({ label: name, name: key, value }) => (
                        <div key={key}>
                          <dt>{name}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </li>
              )
            })}
          </ol>
        )}
      </section>
      <section aria-label="Changes of the project">
        <h3>Changes</h3>
        {history.length === 0 ? (
          <p className="panel-note">No changes yet.</p>
        ) : (
          <ol reversed>
            {history.toReversed().map(({ description, id }) => (
              <li key={id}>{description}</li>
            ))}
          </ol>
        )}
      </section>
      <section aria-label="Log">
        <h3>Log</h3>
        {log.length === 0 ? <p className="panel-note">Nothing yet.</p> : null}
        <ul>
          {log.toReversed().map((entry) => (
            <li key={entry}>{entry}</li>
          ))}
        </ul>
      </section>
    </div>
  )
}
