import { readablePipeline } from '@pji-workbench/domain-science'
import { Button } from '@pji-workbench/ui'
import type { WorkspaceHistoryEntry, WorkspaceSnapshot } from '@pji-workbench/workspace'

/** The settings of a step, such as "threshold 128, mode above". */
export function parameterText(parameters: unknown): string {
  if (typeof parameters !== 'object' || parameters === null) return ''
  return Object.entries(parameters)
    .map(([name, value]) => {
      const words = name.replace(/[A-Z]/gu, (letter) => ` ${letter.toLowerCase()}`)
      return `${words} ${typeof value === 'string' ? value : JSON.stringify(value)}`
    })
    .join(', ')
}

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
        <h3>Analysis</h3>
        {graph.nodes.length === 0 ? (
          <p className="panel-note">No steps yet. They are saved with this project.</p>
        ) : (
          <ol>
            {readablePipeline(graph).map(({ id, label, parameters, version }) => (
              <li key={id}>
                <strong>{label}</strong> <small>version {version}</small>
                <p>{parameterText(parameters)}</p>
                <div className="button-row">
                  <Button onClick={onShowAnalysis}>Show in Analysis</Button>
                  <Button
                    disabled={used.has(id)}
                    onClick={() => onDeleteNode(id)}
                    title={used.has(id) ? 'A later step needs this one.' : undefined}
                  >
                    Delete
                  </Button>
                </div>
              </li>
            ))}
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
