import type { AnalysisCatalog, RpcJsonObject, RpcJsonValue } from '@pji-workbench/contracts'
import { Button, Icon } from '@pji-workbench/ui'
import { useEffect, useId, useMemo, useState } from 'react'
import { AmountField, CheckField, ChoiceField, MoreSettings, RunTask } from './analysis-fields.js'
import {
  operationCategory,
  operationPlace,
  operationTitle,
  parameterValue,
} from './operation-words.js'

const FAVORITE_OPERATIONS_KEY = 'pji-workbench.analysis.favorite-operations.v1'
const RECENT_OPERATIONS_KEY = 'pji-workbench.analysis.recent-operations.v1'

export interface BrowserOperation {
  readonly id: string
  readonly version: number
  readonly title: string
  readonly description: string
  readonly category: string
  readonly tags: readonly string[]
  readonly inputs: readonly RpcJsonObject[]
  readonly outputs: readonly RpcJsonObject[]
  readonly parameters: RpcJsonObject
}

function asRecord(value: unknown): RpcJsonObject | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RpcJsonObject)
    : undefined
}

function records(value: unknown): readonly RpcJsonObject[] {
  return Array.isArray(value)
    ? value.flatMap((item) => {
        const record = asRecord(item)
        return record === undefined ? [] : [record]
      })
    : []
}

function operationFrom(value: unknown): BrowserOperation | undefined {
  const record = asRecord(value)
  if (record === undefined || typeof record['id'] !== 'string') return undefined
  return {
    id: record['id'],
    version: typeof record['version'] === 'number' ? record['version'] : 1,
    title: typeof record['title'] === 'string' ? record['title'] : record['id'],
    description: typeof record['description'] === 'string' ? record['description'] : '',
    category: typeof record['category'] === 'string' ? record['category'] : 'other',
    tags: Array.isArray(record['tags'])
      ? record['tags'].filter((tag): tag is string => typeof tag === 'string')
      : [],
    inputs: records(record['inputs']),
    outputs: records(record['outputs']),
    parameters: asRecord(record['parameters']) ?? {},
  }
}

function readOperationIds(key: string): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]')
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string').slice(0, 12)
      : []
  } catch {
    return []
  }
}

/** The view gives the plane, so a person does not type it. */
const FROM_VIEW = new Set(['displayAxes', 'fixedIndices'])

function shownParameters(operation: BrowserOperation) {
  return Object.entries(asRecord(operation.parameters['properties']) ?? {}).flatMap(
    ([name, property]) => {
      const schema = asRecord(property)
      return schema === undefined || FROM_VIEW.has(name) ? [] : [{ name, schema }]
    },
  )
}

function defaultParameters(operation: BrowserOperation): RpcJsonObject {
  return Object.fromEntries(
    shownParameters(operation).flatMap(({ name, schema }) =>
      schema['default'] === undefined ? [] : [[name, schema['default']]],
    ),
  )
}

/** Why an operation cannot run here. Undefined when it can. */
function refusal(operation: BrowserOperation, sampleType: string | undefined): string | undefined {
  if (operation.inputs.some((input) => asRecord(input['valueType'])?.['id'] === 'purejsimage.roi'))
    return operationPlace(operation.id)
  if (operation.inputs.length > 1)
    return 'This needs two images. A project has one image at a time for now.'
  if (sampleType === 'uint64' && operation.id.startsWith('pji-workbench.materials.'))
    return 'This image has 64-bit whole numbers. They would lose digits here.'
  return operation.outputs.length === 0 ? 'This operation has no result to show.' : undefined
}

function ParameterControl({
  name,
  onChange,
  schema,
  value,
}: {
  readonly name: string
  readonly onChange: (value: RpcJsonValue) => void
  readonly schema: RpcJsonObject
  readonly value: RpcJsonValue | undefined
}) {
  const id = useId()
  const title = typeof schema['title'] === 'string' ? schema['title'] : name
  const { type } = schema
  const choices = Array.isArray(schema['values']) ? schema['values'] : undefined
  if (type === 'boolean')
    return <CheckField checked={value === true} label={title} onChange={onChange} />
  if (type === 'enum' && choices !== undefined)
    return (
      <ChoiceField
        label={title}
        onChange={(chosen) => {
          const option = choices.find((candidate) => String(candidate) === chosen)
          if (option !== undefined) onChange(option)
        }}
        options={choices.map((option) => {
          const text = parameterValue(option)
          return [String(option), text.charAt(0).toUpperCase() + text.slice(1)]
        })}
        value={String(value ?? '')}
      />
    )
  if (type === 'number' || type === 'integer')
    return (
      <AmountField
        label={title}
        onChange={onChange}
        step={type === 'integer' ? 1 : 'any'}
        value={typeof value === 'number' ? value : Number.NaN}
        {...(typeof schema['maximum'] === 'number' ? { maximum: schema['maximum'] } : {})}
        {...(typeof schema['minimum'] === 'number' ? { minimum: schema['minimum'] } : {})}
      />
    )
  if (type !== 'array') return null
  return (
    <div className="task-field task-field--wide">
      <label htmlFor={id}>{title}</label>
      <textarea
        aria-describedby={`${id}-note`}
        defaultValue={Array.isArray(value) ? value.join(', ') : ''}
        id={id}
        onChange={(event) => {
          const next = event.target.value
            .split(/[\s,]+/u)
            .filter(Boolean)
            .map(Number)
          if (next.every(Number.isFinite)) onChange(next)
        }}
        rows={3}
      />
      <small id={`${id}-note`}>Numbers with commas between them.</small>
    </div>
  )
}

const DOCUMENTATION = [
  ['outputPolicy', 'Result'],
  ['noDataPolicy', 'Missing samples'],
  ['boundaryPolicy', 'At the border'],
  ['calibrationPolicy', 'Pixel size'],
] as const

/** Every operation that the Lab knows, for the steps that have no form of their own. */
export function OperationsTask({
  busy,
  catalog,
  focusOperationId,
  message,
  onCancel,
  onClosePreview,
  onRun,
  sampleType,
}: {
  readonly busy: boolean
  readonly catalog?: AnalysisCatalog | undefined
  readonly focusOperationId?: string | undefined
  readonly message?: string | undefined
  readonly onCancel: () => void
  readonly onClosePreview?: (() => void) | undefined
  readonly onRun: (
    operation: BrowserOperation,
    parameters: RpcJsonObject,
    mode: 'preview' | 'apply',
  ) => void
  readonly sampleType?: string | undefined
}) {
  const searchId = useId()
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState('all')
  const [favoriteIds, setFavoriteIds] = useState(() => readOperationIds(FAVORITE_OPERATIONS_KEY))
  const [recentIds, setRecentIds] = useState(() => readOperationIds(RECENT_OPERATIONS_KEY))
  const descriptors = catalog?.capabilities['operationDescriptors']
  const operations = useMemo(
    () =>
      (Array.isArray(descriptors)
        ? descriptors.flatMap((value) => operationFrom(value) ?? [])
        : []
      ).toSorted(
        (a, b) =>
          // What cannot run here comes last.
          Number(refusal(a, sampleType) !== undefined) -
            Number(refusal(b, sampleType) !== undefined) ||
          operationTitle(a.id, a.title).localeCompare(operationTitle(b.id, b.title), 'en'),
      ),
    [descriptors, sampleType],
  )
  const categories = [...new Set(operations.map(({ category }) => operationCategory(category)))]
  const words = query.trim().toLocaleLowerCase('en')
  const found = operations.filter(
    (operation) =>
      (shown === 'all' ||
        (shown === 'recent' && recentIds.includes(operation.id)) ||
        (shown === 'favorites' && favoriteIds.includes(operation.id)) ||
        shown === operationCategory(operation.category)) &&
      [
        operationTitle(operation.id, operation.title),
        operation.title,
        operation.description,
        operation.id,
        ...operation.tags,
      ]
        .join(' ')
        .toLocaleLowerCase('en')
        .includes(words),
  )
  const [chosen, setChosen] = useState<{
    readonly id: string
    readonly parameters: RpcJsonObject
  }>()
  const operation = operations.find(({ id }) => id === chosen?.id)
  const parameters = chosen?.parameters ?? {}
  const choose = (next: BrowserOperation): void =>
    setChosen({ id: next.id, parameters: defaultParameters(next) })
  // The search of all commands can name an operation.
  useEffect(() => {
    const focused = operations.find(({ id }) => id === focusOperationId)
    if (focused !== undefined) setChosen({ id: focused.id, parameters: defaultParameters(focused) })
  }, [focusOperationId, operations])

  const documentation = catalog?.documentation.find((item) => item['operationId'] === operation?.id)
  const presets = catalog?.presets.filter((preset) => preset['operationId'] === operation?.id) ?? []
  const refused = operation && refusal(operation, sampleType)
  const complete = Object.values(parameters).every(
    (value) => typeof value !== 'number' || Number.isFinite(value),
  )
  const run = (mode: 'preview' | 'apply'): void => {
    if (operation === undefined) return
    const next = [operation.id, ...recentIds.filter((id) => id !== operation.id)].slice(0, 12)
    setRecentIds(next)
    window.localStorage.setItem(RECENT_OPERATIONS_KEY, JSON.stringify(next))
    onRun(operation, parameters, mode)
  }
  const mark = ({ id }: BrowserOperation): void => {
    const next = favoriteIds.includes(id)
      ? favoriteIds.filter((favorite) => favorite !== id)
      : [id, ...favoriteIds].slice(0, 12)
    setFavoriteIds(next)
    window.localStorage.setItem(FAVORITE_OPERATIONS_KEY, JSON.stringify(next))
  }
  return (
    <div className="task-form">
      <div className="task-field task-field--wide">
        <label htmlFor={searchId}>Search operations</label>
        <input
          id={searchId}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="blur, invert, edges…"
          type="search"
          value={query}
        />
      </div>
      <ChoiceField
        label="Show"
        onChange={setShown}
        options={[
          ['all', 'All'],
          ['recent', 'Used lately'],
          ['favorites', 'Favorites'],
          ...categories
            .toSorted((a, b) => a.localeCompare(b, 'en'))
            .map((category) => [category, category] as const),
        ]}
        value={shown}
      />
      <ul aria-label="Operations" className="task-operations">
        {found.map((candidate) => {
          const title = operationTitle(candidate.id, candidate.title)
          const favorite = favoriteIds.includes(candidate.id)
          return (
            <li key={candidate.id}>
              <button
                aria-pressed={candidate.id === operation?.id}
                onClick={() => choose(candidate)}
                type="button"
              >
                {title}
              </button>
              {/* The title of the browser, because a tooltip of the Lab would be cut by the list. */}
              <button
                aria-label={`Keep ${title} in the favorites`}
                aria-pressed={favorite}
                className="task-star"
                onClick={() => mark(candidate)}
                title={favorite ? 'Remove from the favorites' : 'Keep in the favorites'}
                type="button"
              >
                <Icon name="star" size={14} />
              </button>
            </li>
          )
        })}
      </ul>
      {found.length > 0 ? null : (
        <p className="task-note">
          {operations.length === 0
            ? 'Loading the operations…'
            : shown === 'favorites' && words === ''
              ? 'No favorites yet. The star beside an operation adds it.'
              : 'Nothing found.'}
        </p>
      )}
      {operation === undefined ? (
        found.length === 0 ? null : (
          <p className="task-note">Choose an operation to see its settings.</p>
        )
      ) : (
        <section aria-label="Selected operation" className="task-group">
          <h4>{operationTitle(operation.id, operation.title)}</h4>
          <p className="task-note">{operation.description}</p>
          {refused === undefined ? (
            <>
              {presets.length === 0 ? null : (
                <ChoiceField
                  label="Start from"
                  onChange={(id) => {
                    const preset = presets.find((candidate) => candidate['id'] === id)
                    setChosen({
                      id: operation.id,
                      parameters: asRecord(preset?.['parameters']) ?? defaultParameters(operation),
                    })
                  }}
                  options={[
                    ['', 'Usual settings'],
                    ...presets.map(({ id, title }) => [String(id), String(title)] as const),
                  ]}
                  value={String(
                    presets.find((preset) => preset['parameters'] === parameters)?.['id'] ?? '',
                  )}
                />
              )}
              {shownParameters(operation).map(({ name, schema }) => (
                <ParameterControl
                  key={`${operation.id} ${name}`}
                  name={name}
                  onChange={(value) =>
                    setChosen({ id: operation.id, parameters: { ...parameters, [name]: value } })
                  }
                  schema={schema}
                  value={parameters[name]}
                />
              ))}
              {documentation === undefined ? null : (
                <MoreSettings title="About this operation">
                  <dl className="task-terms task-terms--long">
                    {DOCUMENTATION.map(([name, label]) => (
                      <div key={name}>
                        <dt>{label}</dt>
                        <dd>{String(documentation[name])}</dd>
                      </div>
                    ))}
                    <div>
                      <dt>In scripts</dt>
                      <dd className="task-code">{operation.id}</dd>
                    </div>
                  </dl>
                </MoreSettings>
              )}
              <RunTask
                busy={busy}
                estimate={
                  complete
                    ? { kind: 'ready', text: '' }
                    : { kind: 'refused', reasons: ['A field has no number.'] }
                }
                label="Apply"
                message={message}
                onCancel={onCancel}
                onClosePreview={onClosePreview}
                onRun={() => run('apply')}
              >
                <Button disabled={!complete} onClick={() => run('preview')}>
                  Preview
                </Button>
              </RunTask>
            </>
          ) : (
            <p className="task-refused">{refused}</p>
          )}
        </section>
      )}
    </div>
  )
}
