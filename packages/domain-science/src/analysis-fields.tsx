import { type AnalysisDryRunResponse, formatBytes } from '@pji-workbench/contracts'
import { Button } from '@pji-workbench/ui'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { WHOLE_IMAGE } from './analysis-settings.js'
import type { ViewportRoi } from './viewport-roi.js'

/** Shorter runs need no warning. */
const LONG_MILLISECONDS = 1000

/** What is known about an analysis before it runs. It belongs to the settings on the screen. */
export type Estimate =
  | Readonly<{ kind: 'reading' }>
  | Readonly<{ kind: 'ready'; text: string }>
  | Readonly<{ kind: 'refused'; reasons: readonly string[] }>

/** "Needs about 327 MB of memory." Its guess of the time is for a fast computer. */
export function estimateText(plan: AnalysisDryRunResponse['plan']): string {
  const total = plan?.['totalEstimate']
  if (typeof total !== 'object' || total === null || Array.isArray(total)) return ''
  const { computeMilliseconds, peakWorkingBytes } = total as Readonly<Record<string, unknown>>
  const memory =
    typeof peakWorkingBytes === 'number' && Number.isFinite(peakWorkingBytes)
      ? `Needs about ${formatBytes(peakWorkingBytes)} of memory.`
      : ''
  return typeof computeMilliseconds === 'number' && computeMilliseconds >= LONG_MILLISECONDS
    ? `${memory} It takes ${Math.round(computeMilliseconds / 1000)} s or longer.`.trim()
    : memory
}

/** Settings that the Worker accepts, or its reasons against them. */
export function estimateOf(dryRun: AnalysisDryRunResponse): Estimate {
  if (dryRun.valid) return { kind: 'ready', text: estimateText(dryRun.plan) }
  const all = new Set(
    dryRun.issues.flatMap(({ message }) => (typeof message === 'string' ? [message] : [])),
  )
  // A step that is refused is missing for every later step. Only the first reason helps a person.
  const first = [...all].filter((reason) => !reason.startsWith('Unknown source node'))
  const reasons = first.length === 0 ? [...all] : first
  return {
    kind: 'refused',
    reasons: reasons.length === 0 ? ['These settings do not fit this image.'] : reasons,
  }
}

/** A name at the left, its control at the right, and what the value means below. */
function Row({
  children,
  id,
  label,
  note,
  sentence = false,
}: {
  readonly children: ReactNode
  readonly id: string
  readonly label: string
  readonly note?: string | undefined
  /** The note is a sentence, so it gets the whole width. */
  readonly sentence?: boolean
}) {
  return (
    <div className={`task-field${sentence ? ' task-field--sentence' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      {note === undefined ? null : <small id={`${id}-note`}>{note}</small>}
    </div>
  )
}

export function ChoiceField<Value extends string>({
  label,
  note,
  onChange,
  options,
  value,
}: {
  readonly label: string
  readonly note?: string | undefined
  readonly onChange: (value: Value) => void
  readonly options: readonly (readonly [value: Value, label: string])[]
  readonly value: Value
}) {
  const id = useId()
  return (
    <Row id={id} label={label} note={note} sentence>
      <select
        aria-describedby={note === undefined ? undefined : `${id}-note`}
        id={id}
        onChange={({ currentTarget }) => {
          const chosen = options[currentTarget.selectedIndex]
          if (chosen !== undefined) onChange(chosen[0])
        }}
        value={value}
      >
        {options.map(([option, name]) => (
          <option key={option} value={option}>
            {name}
          </option>
        ))}
      </select>
    </Row>
  )
}

/** A number with its unit. The text stays as typed until the parent sends another number. */
export function AmountField({
  label,
  maximum,
  minimum,
  note,
  onChange,
  step = 'any',
  unit,
  value,
}: {
  readonly label: string
  readonly maximum?: number
  readonly minimum?: number
  /** What the number means in the image, such as "26.9 nm". */
  readonly note?: string | undefined
  /** NaN while the field is empty or has no number. */
  readonly onChange: (value: number) => void
  readonly step?: number | 'any'
  readonly unit?: string
  readonly value: number
}) {
  const id = useId()
  const [text, setText] = useState(() => (Number.isFinite(value) ? String(value) : ''))
  const typed = text.trim() === '' ? Number.NaN : Number(text)
  const shown = Object.is(typed, value) ? text : Number.isFinite(value) ? String(value) : ''
  return (
    <Row id={id} label={label} note={note}>
      <span className="task-amount">
        <input
          aria-describedby={note === undefined ? undefined : `${id}-note`}
          aria-invalid={Number.isFinite(value) ? undefined : true}
          id={id}
          max={maximum}
          min={minimum}
          onChange={({ currentTarget }) => {
            setText(currentTarget.value)
            onChange(currentTarget.value.trim() === '' ? Number.NaN : Number(currentTarget.value))
          }}
          step={step}
          type="number"
          value={shown}
        />
        {unit === undefined ? null : <span>{unit}</span>}
      </span>
    </Row>
  )
}

export function CheckField({
  checked,
  label,
  onChange,
}: {
  readonly checked: boolean
  readonly label: string
  readonly onChange: (checked: boolean) => void
}) {
  return (
    <label className="task-check">
      <input
        checked={checked}
        onChange={({ currentTarget }) => onChange(currentTarget.checked)}
        type="checkbox"
      />
      {label}
    </label>
  )
}

/** Where an analysis reads. Only shapes that it can use are in the list. */
export function RegionField({
  kinds,
  note,
  onChange,
  regions,
  value,
}: {
  readonly kinds: readonly ViewportRoi['geometry']['kind'][]
  readonly note?: string
  readonly onChange: (regionId: string) => void
  readonly regions: readonly ViewportRoi[]
  readonly value: string
}) {
  const usable = regions.filter(({ geometry }) => kinds.includes(geometry.kind))
  return (
    <ChoiceField
      label="Where"
      note={note}
      onChange={onChange}
      options={[
        [WHOLE_IMAGE, 'Whole image'],
        ...usable.map(({ id, name }) => [id, name ?? id] as const),
      ]}
      value={usable.some(({ id }) => id === value) ? value : WHOLE_IMAGE}
    />
  )
}

/** Settings that most images do not need. The line says when one of them is not as usual. */
export function MoreSettings({
  changed = 0,
  children,
  onReset,
  title = 'More settings',
}: {
  readonly changed?: number
  readonly children: ReactNode
  readonly onReset?: () => void
  readonly title?: string
}) {
  return (
    <details className="task-more">
      <summary>
        {title}
        {changed === 0 ? null : <span> · {changed} changed</span>}
      </summary>
      <div className="task-more__body">
        {children}
        {changed === 0 || onReset === undefined ? null : (
          <button className="task-link" onClick={onReset} type="button">
            Use the usual settings
          </button>
        )}
      </div>
    </details>
  )
}

/** Settings of one kind inside of "More settings". */
export function SettingsGroup({
  children,
  title,
}: {
  readonly children: ReactNode
  readonly title: string
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="task-group">
      <h4 id={id}>{title}</h4>
      {children}
    </section>
  )
}

/** How many settings differ from the usual ones. */
export function changedCount<Settings extends object>(
  settings: Settings,
  usual: Settings,
  names: readonly (keyof Settings)[],
): number {
  return names.filter((name) => !Object.is(settings[name], usual[name])).length
}

/**
 * The buttons of a task. Cancel takes the place of the others during a run, and the focus moves
 * with them. Without this, a keyboard would start again at the top of the page.
 */
export function TaskButtons({
  busy,
  children,
}: {
  readonly busy: boolean
  readonly children: ReactNode
}) {
  const buttons = useRef<HTMLDivElement>(null)
  const hasFocus = useRef(false)
  useEffect(() => {
    const element = buttons.current
    // A button that goes away leaves the focus nowhere. Some browsers send an event then.
    const note = ({ relatedTarget, type }: FocusEvent): void => {
      hasFocus.current = type === 'focusin' || relatedTarget === null
    }
    element?.addEventListener('focusin', note)
    element?.addEventListener('focusout', note)
    return () => {
      element?.removeEventListener('focusin', note)
      element?.removeEventListener('focusout', note)
    }
  }, [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: the buttons change with the run.
  useEffect(() => {
    if (!hasFocus.current || document.activeElement !== document.body) return
    buttons.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [busy])
  return (
    <div className="task-buttons" ref={buttons}>
      {children}
    </div>
  )
}

/** The one main action of a task, what it costs, and how it ended. */
export function RunTask({
  busy,
  children,
  estimate,
  label,
  message,
  onCancel,
  onClosePreview,
  onRun,
}: {
  readonly busy: boolean
  /** Other actions beside the main one. */
  readonly children?: ReactNode
  readonly estimate: Estimate
  readonly label: string
  readonly message?: string | undefined
  readonly onCancel: () => void
  /** There while the image shows a preview of this task. */
  readonly onClosePreview?: (() => void) | undefined
  readonly onRun: () => void
}) {
  return (
    <div className="task-run">
      <TaskButtons busy={busy}>
        {busy ? (
          <Button onClick={onCancel}>Cancel</Button>
        ) : (
          <>
            <Button
              className="task-main"
              disabled={estimate.kind !== 'ready'}
              onClick={onRun}
              variant="primary"
            >
              {label}
            </Button>
            {children}
            {onClosePreview === undefined ? null : (
              <Button onClick={onClosePreview}>Close preview</Button>
            )}
          </>
        )}
      </TaskButtons>
      {busy ? (
        <progress aria-label="Working" className="task-progress" />
      ) : estimate.kind === 'refused' ? (
        <div className="task-refused" role="alert">
          {estimate.reasons.map((reason) => (
            <p key={reason}>{reason}</p>
          ))}
        </div>
      ) : (
        <p className="task-note">
          {estimate.kind === 'reading' ? 'Checking these settings…' : estimate.text}
        </p>
      )}
      <p aria-live="polite" className="task-message">
        {message}
      </p>
    </div>
  )
}
