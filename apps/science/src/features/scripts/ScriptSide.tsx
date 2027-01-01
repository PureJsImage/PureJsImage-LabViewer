import type { ScriptStudioRecordV1 } from '@pji-workbench/plugin-sdk'
import type { GeneratedScriptApiV1, ScriptRunOutcome } from '@pji-workbench/scripts'
import { Button, Icon, Tabs } from '@pji-workbench/ui'
import { useState } from 'react'
import type { ScriptLanguageProblem } from './language-client.js'
import { boundedLineDiff, documentText } from './studio-operations.js'

export type ScriptSideTab = 'result' | 'problems' | 'tests' | 'changes' | 'functions'

/** More text than this is no help on a screen. */
const SHOWN_CHARACTERS = 16_384
const SHOWN_FUNCTIONS = 24

const STATES = {
  cancelled: 'Cancelled',
  failed: 'Did not pass',
  'limit-exceeded': 'Stopped at a limit',
  passed: 'Passed',
} as const

const ENDED = {
  cancelled: 'Cancelled',
  completed: 'The script ran to its end',
  failed: 'The script stopped with an error',
  'limit-exceeded': 'The script was stopped at a limit',
} as const

function Json({ title, value }: { readonly title: string; readonly value: unknown }) {
  const text = JSON.stringify(value, null, 2) ?? 'nothing'
  return (
    <>
      <h4>{title}</h4>
      <pre>{text.slice(0, SHOWN_CHARACTERS)}</pre>
      {text.length > SHOWN_CHARACTERS ? (
        <p>These are the first {SHOWN_CHARACTERS} characters.</p>
      ) : null}
    </>
  )
}

function Result({
  onShowPanel,
  outcome,
  running,
}: {
  readonly onShowPanel: (panel: 'pipeline' | 'results') => void
  readonly outcome: ScriptRunOutcome | readonly unknown[] | undefined
  readonly running: boolean
}) {
  if (outcome === undefined)
    return <p>{running ? 'The script is running.' : 'Press Run. What it returns stands here.'}</p>
  if (!('status' in outcome)) return <Json title="Answers of the recipe" value={outcome} />
  const { error, logs, output, proposals, provenance, status } = outcome
  return (
    <>
      <strong>{ENDED[status]}</strong>
      {error === undefined ? null : <p role="alert">{error}</p>}
      {output === undefined ? null : <Json title="Returned" value={output} />}
      {proposals.length === 0 ? null : <Json title="Proposed, and not done" value={proposals} />}
      {logs.length === 0 ? null : (
        <>
          <h4>Messages</h4>
          <pre>{logs.join('\n').slice(0, SHOWN_CHARACTERS)}</pre>
        </>
      )}
      {provenance.actionTrace.length === 0 ? null : (
        <>
          <h4>Functions that it used</h4>
          <ol>
            {provenance.actionTrace.map(({ actionId, actionVersion, sequence }) => (
              <li key={sequence}>
                <code>{actionId}</code> version {actionVersion}
              </li>
            ))}
          </ol>
        </>
      )}
      <div className="task-buttons">
        <Button onClick={() => onShowPanel('results')}>Show the results</Button>
        <Button onClick={() => onShowPanel('pipeline')}>Show the steps</Button>
      </div>
    </>
  )
}

function Problems({ problems }: { readonly problems: readonly ScriptLanguageProblem[] }) {
  if (problems.length === 0) return <p>No problems. Check looks for them without a run.</p>
  return (
    <ul className="script-studio__rows">
      {problems.map(({ column, line, message, severity }) => (
        <li data-severity={severity} key={`${line}-${column}-${severity}-${message}`}>
          <strong>
            {severity === 'error' ? 'Error' : 'Warning'}, line {line}, column {column}
          </strong>
          <span>{message}</span>
        </li>
      ))}
    </ul>
  )
}

function Tests({
  fixtureIds,
  record,
}: {
  readonly fixtureIds: readonly string[]
  readonly record: ScriptStudioRecordV1 | undefined
}) {
  const results = record?.testResults ?? []
  return (
    <>
      {fixtureIds.length === 0 ? (
        <p>This script has no test.</p>
      ) : (
        <p>
          Written for the example <code>{fixtureIds.join(', ')}</code>
        </p>
      )}
      {results.length === 0 && fixtureIds.length > 0 ? <p>Not tested yet. Press Test.</p> : null}
      <ul className="script-studio__rows">
        {results.map(({ issues, status, testId }) => (
          <li data-severity={status === 'passed' ? undefined : 'error'} key={testId}>
            <strong>
              {status === 'passed' ? <Icon name="check" size={14} /> : null} {STATES[status]}
            </strong>
            <code>{testId}</code>
            {issues.map((issue) => (
              <span key={issue}>{issue}</span>
            ))}
          </li>
        ))}
      </ul>
    </>
  )
}

function Functions({ api }: { readonly api: GeneratedScriptApiV1 }) {
  const [search, setSearch] = useState('')
  const words = search.toLowerCase()
  const found = api.endpoints.filter(({ api: name, description }) =>
    `${name} ${description}`.toLowerCase().includes(words),
  )
  return (
    <>
      <input
        aria-label="Search script API"
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Search the functions"
        type="search"
        value={search}
      />
      <p role="status">
        {found.length > SHOWN_FUNCTIONS
          ? `The first ${SHOWN_FUNCTIONS} of ${found.length}. Search to see the others.`
          : `${found.length} ${found.length === 1 ? 'function' : 'functions'}`}
      </p>
      <ul className="script-studio__rows">
        {found.slice(0, SHOWN_FUNCTIONS).map(({ api: name, description }) => (
          <li key={name}>
            <code>lab.{name}</code>
            <span>{description}</span>
          </li>
        ))}
      </ul>
      <details>
        <summary>All declarations of @lab/api</summary>
        <pre>{api.declaration}</pre>
      </details>
    </>
  )
}

/** Beside the editor: what a run gave, and what helps to write a script. */
export function ScriptSide({
  api,
  fixtureIds,
  onSelect,
  onShowPanel,
  outcome,
  problems,
  record,
  running,
  tab,
}: {
  readonly api: GeneratedScriptApiV1
  readonly fixtureIds: readonly string[]
  readonly onSelect: (tab: ScriptSideTab) => void
  readonly onShowPanel: (panel: 'pipeline' | 'results') => void
  readonly outcome: ScriptRunOutcome | readonly unknown[] | undefined
  readonly problems: readonly ScriptLanguageProblem[]
  readonly record: ScriptStudioRecordV1 | undefined
  readonly running: boolean
  readonly tab: ScriptSideTab
}) {
  const body = {
    result: () => <Result onShowPanel={onShowPanel} outcome={outcome} running={running} />,
    problems: () => <Problems problems={problems} />,
    tests: () => <Tests fixtureIds={fixtureIds} record={record} />,
    changes: () =>
      record === undefined ? null : (
        <>
          <p>
            {record.installation === undefined
              ? 'Since this script came into the list.'
              : 'Since the installed version.'}
          </p>
          <pre>
            {boundedLineDiff(
              documentText(record.savedDocument),
              documentText(record.document),
            ).join('\n')}
          </pre>
        </>
      ),
    functions: () => <Functions api={api} />,
  }[tab]
  return (
    <aside aria-label="Result and help" className="script-studio__side">
      <Tabs
        items={[
          { id: 'result', label: 'Result' },
          {
            id: 'problems',
            label: problems.length === 0 ? 'Problems' : `Problems (${problems.length})`,
          },
          { id: 'tests', label: 'Tests' },
          { id: 'changes', label: 'Changes' },
          { id: 'functions', label: 'Functions' },
        ]}
        label="Result and help"
        onSelect={onSelect}
        selectedId={tab}
      />
      <div aria-label="Result and help" className="script-studio__body" role="tabpanel">
        {body()}
      </div>
    </aside>
  )
}
