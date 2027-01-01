import type { WorkspaceHistoryEntry } from '@pji-workbench/workspace'

export function HistoryTab({ history }: { readonly history: readonly WorkspaceHistoryEntry[] }) {
  return (
    <ol className="history-list">
      {history.length === 0 ? <li>No project changes yet.</li> : null}
      {history.toReversed().map((entry) => (
        <li key={entry.id}>{entry.description}</li>
      ))}
    </ol>
  )
}
