import type { ActionCapabilityManifestV1 } from '@pji-workbench/actions'
import { TaskButtons } from '@pji-workbench/domain-science'
import {
  importScriptStudioExport,
  normalizeStudioDocument,
  type RecipeDocumentV1,
  type ScriptStudioDocumentV1,
  type ScriptStudioRecordV1,
  type ScriptStudioRepository,
  serializeScriptStudioExport,
  validateRecipeDocument,
} from '@pji-workbench/plugin-sdk'
import {
  generateScriptApi,
  type ScriptActionInvoker,
  ScriptHostClient,
  type ScriptRunOutcome,
} from '@pji-workbench/scripts'
import {
  type BuiltInScriptStudioExampleV1,
  createBuiltInScriptStudioExamples,
} from '@pji-workbench/scripts/examples'
import { Button, Icon, IconButton, Menu } from '@pji-workbench/ui'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { handleDialogKeyDown } from '../../app/dialog-keyboard.js'

import { ScriptLanguageClient, type ScriptLanguageProblem } from './language-client.js'
import { LOCAL_SCRIPT_CAPABILITIES, localInstallation } from './local-script-policy.js'
import { ScriptSide, type ScriptSideTab } from './ScriptSide.js'
import {
  approvedExecutionApi,
  compileScript,
  createStudioRecord,
  documentText,
  permissionGrant,
  runDocumentTests,
  runRecipe,
} from './studio-operations.js'

import '../../styles/scripts.css'

const CodeMirrorEditor = lazy(() =>
  import('./CodeMirrorEditor.js').then(({ CodeMirrorEditor: Editor }) => ({ default: Editor })),
)

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'This did not work. Try again.'
}

function newId(): string {
  return `local.script-${crypto.randomUUID()}`
}

async function blankScript(): Promise<ScriptStudioRecordV1> {
  return createStudioRecord({
    schemaVersion: 1,
    kind: 'analysis-script',
    id: newId(),
    title: 'Untitled analysis script',
    description: 'A script from this browser.',
    language: 'typescript',
    source: `import { lab } from '@lab/api'\n\nexport async function main() {\n  const workspace = await lab.workspace.getSummary()\n  return { workspace }\n}\n\nglobalThis.__scriptMain = main\n`,
    manifest: {
      scriptApiVersion: 1,
      requestedCapabilities: LOCAL_SCRIPT_CAPABILITIES,
      pureJsImageCompatibility: '^4.0.0',
      workbenchCompatibility: '^0.0.0',
      entrypoint: 'main',
      deterministic: true,
    },
    tests: [],
    integrity: { algorithm: 'sha256', digest: '0'.repeat(64) },
  })
}

/** What the list says below the title. */
function stateOf(record: ScriptStudioRecordV1): string {
  const kind = record.kind === 'recipe' ? 'Recipe' : 'Script'
  if (record.installation === undefined) return kind
  return record.installation.installation.contentDigest === record.document.integrity.digest
    ? `${kind}, installed`
    : `${kind}, changed since it was installed`
}

const ENDINGS: Readonly<Record<ScriptRunOutcome['status'], string>> = {
  cancelled: 'was cancelled',
  completed: 'ran to its end',
  failed: 'stopped with an error',
  'limit-exceeded': 'was stopped at a limit',
}

function sourceFromEditor(record: ScriptStudioRecordV1, text: string): ScriptStudioDocumentV1 {
  if (record.document.kind === 'analysis-script') return { ...record.document, source: text }
  const parsed: unknown = JSON.parse(text)
  const validation = validateRecipeDocument(parsed)
  if (!validation.ok || validation.value === undefined)
    throw new Error(
      validation.issues.map(({ path, message }) => `${path || '/'}: ${message}`).join('\n'),
    )
  if (validation.value.id !== record.id)
    throw new Error('The id of a recipe cannot change. Make a copy instead.')
  return validation.value
}

export function ScriptStudioSurface({
  actionManifest,
  initialArtifactId,
  invoker,
  onClose,
  onOpenPanel,
  recipe,
  repository,
}: {
  readonly actionManifest: ActionCapabilityManifestV1
  readonly initialArtifactId?: string | undefined
  readonly invoker: ScriptActionInvoker
  readonly onClose: () => void
  readonly onOpenPanel: (panel: 'pipeline' | 'results') => void
  readonly recipe?: RecipeDocumentV1 | undefined
  readonly repository: ScriptStudioRepository
}) {
  const api = useMemo(() => generateScriptApi(actionManifest), [actionManifest])
  const apiNames = useMemo(() => api.endpoints.map(({ api: name }) => name), [api])
  const language = useMemo(() => new ScriptLanguageClient(), [])
  const runClient = useRef<ScriptHostClient | undefined>(undefined)
  const cancelled = useRef(false)
  const examples = useRef<readonly BuiltInScriptStudioExampleV1[]>([])
  const [records, setRecords] = useState<readonly ScriptStudioRecordV1[]>([])
  const [selectedId, setSelectedId] = useState('')
  const selected = records.find(({ id }) => id === selectedId)
  const selectedFixtureIds =
    examples.current.find(({ id }) => id === selectedId)?.tests.map(({ fixtureId }) => fixtureId) ??
    []
  const [text, setText] = useState('')
  /** The text as it was saved. A recipe can get other spaces when it is saved. */
  const [savedText, setSavedText] = useState('')
  /** A key and a click can follow faster than the page draws. */
  const typed = useRef('')
  const write = useCallback((value: string): void => {
    typed.current = value
    setText(value)
  }, [])
  const [problems, setProblems] = useState<readonly ScriptLanguageProblem[]>([])
  const [outcome, setOutcome] = useState<ScriptRunOutcome | readonly unknown[]>()
  const [notice, setNotice] = useState('Loading the scripts…')
  const [running, setRunning] = useState(false)
  const [editorVersion, setEditorVersion] = useState(0)
  const [side, setSide] = useState<ScriptSideTab>('result')
  const importInput = useRef<HTMLInputElement>(null)
  const loadedId = useRef('')
  const editorState = useRef({ selectionAnchor: 0, selectionHead: 0, scrollTop: 0 })

  useEffect(() => {
    let alive = true
    void (async () => {
      const builtIns = await createBuiltInScriptStudioExamples()
      examples.current = builtIns
      const existing = await repository.list()
      const byId = new Map(existing.map((record) => [record.id, record]))
      let requestedRecipeId = recipe?.id ?? initialArtifactId
      let recipeConflictWarning = ''
      for (const example of builtIns) {
        if (!byId.has(example.id)) {
          const record = await createStudioRecord(example.artifact)
          await repository.put(record)
          byId.set(record.id, record)
        }
      }
      if (recipe !== undefined) {
        const prior = byId.get(recipe.id)
        if (prior === undefined) {
          const record = await createStudioRecord(recipe)
          await repository.put(record)
          byId.set(record.id, record)
        } else if (prior.document.integrity.digest !== recipe.integrity.digest) {
          const incoming = await normalizeStudioDocument({
            ...recipe,
            id: `${recipe.id}-${recipe.integrity.digest.slice(0, 8)}`,
            title: `${recipe.title}, new version`,
          })
          const record = await createStudioRecord(incoming)
          await repository.put(record)
          byId.set(record.id, record)
          requestedRecipeId = record.id
          recipeConflictWarning =
            'A recipe with this id was here already and is different, so both are in the list.'
        }
      }
      if (!alive) return
      const next = [...byId.values()].sort((left, right) =>
        left.document.title.localeCompare(right.document.title),
      )
      setRecords(next)
      setSelectedId(requestedRecipeId ?? next[0]?.id ?? '')
      setNotice(
        recipeConflictWarning !== ''
          ? recipeConflictWarning
          : repository.warnings().length === 0
            ? 'Ready. Scripts stay in this browser.'
            : repository.warnings().join(' '),
      )
    })().catch((error: unknown) => alive && setNotice(errorMessage(error)))
    return () => {
      alive = false
      language.dispose()
      runClient.current?.dispose()
    }
  }, [initialArtifactId, language, recipe, repository])

  useEffect(() => {
    if (selected !== undefined && loadedId.current !== selected.id) {
      loadedId.current = selected.id
      editorState.current = selected.editor
      const loaded = documentText(selected.document)
      write(loaded)
      setSavedText(loaded)
      setProblems([])
      setOutcome(undefined)
    }
  }, [selected, write])

  const refreshRecord = (record: ScriptStudioRecordV1): void => {
    setRecords((current) =>
      current
        .map((candidate) => (candidate.id === record.id ? record : candidate))
        .sort((left, right) => left.document.title.localeCompare(right.document.title)),
    )
  }

  const saveDraft = async (): Promise<ScriptStudioRecordV1> => {
    if (selected === undefined) throw new Error('Choose a script first.')
    const source = typed.current
    const document = await normalizeStudioDocument(sourceFromEditor(selected, source))
    const record = {
      ...selected,
      document,
      editor: { ...selected.editor, ...editorState.current },
      testResults:
        document.integrity.digest === selected.document.integrity.digest
          ? selected.testResults
          : [],
    }
    await repository.put(record)
    refreshRecord(record)
    setSavedText(source)
    setNotice('Saved in this browser.')
    return record
  }

  const createDraft = (): void => {
    void blankScript()
      .then(async (record) => {
        await repository.put(record)
        setRecords((current) => [...current, record])
        setSelectedId(record.id)
        setNotice('New script. Write it, then press Run.')
      })
      .catch((error: unknown) => setNotice(errorMessage(error)))
  }

  const duplicate = (): void => {
    if (selected === undefined) return
    void (async () => {
      const id = newId()
      const document = await normalizeStudioDocument({
        ...selected.document,
        id,
        title: `${selected.document.title}, copy`,
        ...(selected.document.kind === 'recipe' ? { version: '0.1.0' } : {}),
      })
      const record = await createStudioRecord(document)
      await repository.put(record)
      setRecords((current) => [...current, record])
      setSelectedId(record.id)
      setNotice('This is a copy. The other one did not change.')
    })().catch((error: unknown) => setNotice(errorMessage(error)))
  }

  const typecheck = (): void => {
    void saveDraft()
      .then(async (record) => {
        if (record.document.kind === 'recipe') {
          setProblems([])
          setNotice('This recipe is valid.')
          return
        }
        const result = await language.check(record.document.source, record.document.language, api)
        setProblems(result.problems)
        if (result.problems.length > 0) setSide('problems')
        setNotice(
          result.problems.some(({ severity }) => severity === 'error')
            ? 'The check found errors. The script does not run with them.'
            : 'The check found no errors.',
        )
      })
      .catch((error: unknown) => setNotice(errorMessage(error)))
  }

  const test = (): void => {
    setRunning(true)
    void saveDraft()
      .then(async (record) => {
        const example = examples.current.find(({ id }) => id === record.id)
        const results = await runDocumentTests({
          document: record.document,
          ...(example === undefined ? {} : { recipeTests: example.tests }),
          language,
          api,
          invoker,
        })
        const updated = { ...record, testResults: results }
        await repository.put(updated)
        refreshRecord(updated)
        setSide('tests')
        const passed = results.filter(({ status }) => status === 'passed').length
        setNotice(
          results.length === 0
            ? 'This script has no tests.'
            : passed === results.length
              ? `${passed} ${passed === 1 ? 'test' : 'tests'} passed.`
              : `${results.length - passed} of ${results.length} tests did not pass.`,
        )
      })
      .catch((error: unknown) => setNotice(errorMessage(error)))
      .finally(() => setRunning(false))
  }

  const execute = (mode: 'dry-run' | 'execute'): void => {
    const dryRun = mode === 'dry-run'
    cancelled.current = false
    setRunning(true)
    setOutcome(undefined)
    setSide('result')
    void saveDraft()
      .then(async (record) => {
        if (record.document.kind === 'recipe') {
          setOutcome(await runRecipe(record.document, invoker, dryRun ? 'dry-run' : 'execute'))
          setNotice(
            dryRun
              ? 'The result shows what the recipe plans. Nothing was changed.'
              : 'The recipe ran to its end.',
          )
          return
        }
        const compiled = await compileScript(record.document, language, api)
        setProblems(compiled.problems)
        if (compiled.document === undefined) {
          setSide('problems')
          throw new Error('The script has errors, so it did not run.')
        }
        const runtimeApi = dryRun ? api : approvedExecutionApi(api)
        const client = new ScriptHostClient({ api: runtimeApi, invoker })
        runClient.current = client
        const result = await client.run({
          document: compiled.document,
          permissionGrant: permissionGrant(compiled.document),
        })
        if (cancelled.current) return
        setOutcome(result)
        setNotice(
          `The script ${ENDINGS[result.status]}.${dryRun ? ' It was a trial, so no analysis ran.' : ''}`,
        )
      })
      .catch((error: unknown) => {
        if (!cancelled.current) setNotice(errorMessage(error))
      })
      .finally(() => {
        runClient.current = undefined
        setRunning(false)
        cancelled.current = false
      })
  }

  const install = (): void => {
    void saveDraft()
      .then(async (record) => {
        const installation = localInstallation(record)
        const updated = { ...record, savedDocument: record.document, installation }
        await repository.put(updated)
        refreshRecord(updated)
        setNotice('Installed this version. Later changes stay a draft until you install again.')
      })
      .catch((error: unknown) => setNotice(errorMessage(error)))
  }

  const exportRecord = (): void => {
    void saveDraft()
      .then(serializeScriptStudioExport)
      .then((json) => {
        const blob = new Blob([json], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = `${selectedId}.pji-script.json`
        anchor.click()
        URL.revokeObjectURL(url)
        setNotice('Exported.')
      })
      .catch((error: unknown) => setNotice(errorMessage(error)))
  }

  const importRecord = (file: File): void => {
    void file
      .text()
      .then(importScriptStudioExport)
      .then(async (record) => {
        const existing = await repository.get(record.id)
        if (
          existing !== undefined &&
          existing.document.integrity.digest !== record.document.integrity.digest
        )
          throw new Error('Another script with this id is here already. Nothing was imported.')
        await repository.put(record)
        setRecords((current) => [...current.filter(({ id }) => id !== record.id), record])
        setSelectedId(record.id)
        setNotice('Imported.')
      })
      .catch((error: unknown) => setNotice(errorMessage(error)))
  }

  const dirty = selected !== undefined && text !== savedText
  /** What a person typed is saved before something else takes its place. */
  const leave = (next: () => void): void => {
    if (typed.current === savedText || loadedId.current !== selectedId) {
      next()
      return
    }
    void saveDraft()
      .then(next)
      .catch((error: unknown) =>
        setNotice(
          `${errorMessage(error)} It is not saved. "Undo all changes" in the menu "More" gives it up.`,
        ),
      )
  }
  const cancel = (): void => {
    cancelled.current = true
    language.cancel()
    runClient.current?.cancel()
    setRunning(false)
    setNotice('Cancelled.')
  }
  const showPanel = (panel: 'pipeline' | 'results'): void =>
    leave(() => {
      onOpenPanel(panel)
      onClose()
    })

  const dialog = useRef<HTMLElement>(null)
  useEffect(() => {
    const before = document.activeElement
    dialog.current?.querySelector('button')?.focus()
    return () => {
      if (before instanceof HTMLElement) before.focus()
    }
  }, [])
  const list = useRef<HTMLDivElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the list has the chosen script now.
  useEffect(() => {
    list.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selectedId])

  const missing = selected === undefined
  const kind =
    selected === undefined
      ? ''
      : selected.document.kind === 'recipe'
        ? 'Recipe, JSON'
        : selected.document.language === 'typescript'
          ? 'TypeScript'
          : 'JavaScript'
  return (
    <div className="script-studio-backdrop">
      <section
        aria-label="Script Studio"
        aria-modal="true"
        className="script-studio"
        onKeyDown={(event) => handleDialogKeyDown(event, running ? cancel : () => leave(onClose))}
        ref={dialog}
        role="dialog"
      >
        <header className="script-studio__header">
          <h2>Script Studio</h2>
          <p>
            A script runs on this device, apart from the page, in a dedicated Worker and QuickJS
            runtime.
          </p>
          <IconButton label="Close Script Studio" onClick={() => leave(onClose)}>
            <Icon name="close" size={16} />
          </IconButton>
        </header>
        <div className="script-studio__layout">
          <aside aria-label="Scripts and recipes" className="script-studio__library">
            <div className="script-studio__library-head">
              <h3>Scripts</h3>
              <Button onClick={() => leave(createDraft)}>New</Button>
              <Button onClick={() => importInput.current?.click()} variant="ghost">
                Import
              </Button>
              <input
                accept="application/json,.json"
                aria-label="Import Script Studio JSON"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file !== undefined) leave(() => importRecord(file))
                  event.target.value = ''
                }}
                ref={importInput}
                type="file"
              />
            </div>
            <label className="script-studio__choice">
              <span className="visually-hidden">Script</span>
              <select
                onChange={({ target }) => leave(() => setSelectedId(target.value))}
                value={selectedId}
              >
                {records.map(({ document, id }) => (
                  <option key={id} value={id}>
                    {document.title}
                  </option>
                ))}
              </select>
            </label>
            <div className="script-studio__list" ref={list}>
              {records.map((record) => (
                <button
                  aria-pressed={record.id === selectedId}
                  className="script-studio__artifact"
                  key={record.id}
                  onClick={() => leave(() => setSelectedId(record.id))}
                  type="button"
                >
                  <strong>{record.document.title}</strong>
                  <span>{stateOf(record)}</span>
                </button>
              ))}
            </div>
          </aside>
          <main className="script-studio__main">
            <div className="script-studio__editor-heading">
              <div>
                <h3>{selected?.document.title ?? 'No script chosen'}</h3>
                <span>{dirty ? `${kind}, not saved` : kind}</span>
              </div>
              <TaskButtons busy={running}>
                {running ? (
                  <Button onClick={cancel}>Cancel</Button>
                ) : (
                  <Button disabled={missing} onClick={() => execute('execute')} variant="primary">
                    Run
                  </Button>
                )}
                <Button disabled={missing || running} onClick={typecheck}>
                  Check
                </Button>
                <Button disabled={missing || running} onClick={test}>
                  Test
                </Button>
                <Button
                  disabled={!dirty || running}
                  onClick={() => void saveDraft().catch((error) => setNotice(errorMessage(error)))}
                >
                  Save
                </Button>
                <Menu
                  items={[
                    {
                      id: 'try',
                      label: 'Trial without an analysis',
                      disabled: missing || running,
                      onSelect: () => execute('dry-run'),
                    },
                    {
                      id: 'install',
                      label: 'Install this version',
                      disabled: missing,
                      onSelect: install,
                    },
                    {
                      id: 'copy',
                      label: 'Make a copy',
                      disabled: missing,
                      onSelect: duplicate,
                      separated: true,
                    },
                    { id: 'export', label: 'Export', disabled: missing, onSelect: exportRecord },
                    {
                      id: 'revert',
                      label: 'Undo all changes',
                      disabled: missing,
                      onSelect: () => {
                        if (selected === undefined) return
                        write(documentText(selected.savedDocument))
                        setEditorVersion((version) => version + 1)
                        setNotice('This is the version before the changes. Save keeps it.')
                      },
                      separated: true,
                    },
                  ]}
                  label="More"
                />
              </TaskButtons>
            </div>
            {selected === undefined ? null : (
              <Suspense fallback={<p role="status">Loading the editor…</p>}>
                <CodeMirrorEditor
                  apiNames={apiNames}
                  initialValue={
                    loadedId.current === selected.id ? text : documentText(selected.document)
                  }
                  key={`${selected.id}:${editorVersion}`}
                  language={
                    selected.document.kind === 'recipe' ? 'json' : selected.document.language
                  }
                  onChange={write}
                  onEditorState={(state) => {
                    editorState.current = state
                  }}
                />
              </Suspense>
            )}
          </main>
          <ScriptSide
            api={api}
            fixtureIds={selectedFixtureIds}
            onSelect={setSide}
            onShowPanel={showPanel}
            outcome={outcome}
            problems={problems}
            record={selected}
            running={running}
            tab={side}
          />
        </div>
        <footer aria-live="polite" className="script-studio__status">
          {running ? 'Running… ' : ''}
          {notice}
        </footer>
      </section>
    </div>
  )
}
