import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react'

export interface PaletteCommand {
  readonly id: string
  readonly label: string
  /** Other words that find it. */
  readonly keywords?: string
  /** What kind of command it is, or why it does not work now. */
  readonly detail?: string
  readonly shortcut?: string
  readonly disabled?: boolean
}

export interface CommandPaletteProps {
  readonly open: boolean
  readonly commands: readonly PaletteCommand[]
  readonly onClose: () => void
  readonly onRun: (id: string) => void
}

export function restoreFocus(target: Pick<HTMLElement, 'focus'> | null): void {
  target?.focus()
}

/** The commands that have every word of the query. What does not work now comes last. */
export function findCommands(
  commands: readonly PaletteCommand[],
  query: string,
): readonly PaletteCommand[] {
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean)
  const has = (text: string): boolean => words.every((word) => text.toLowerCase().includes(word))
  const rank = ({ disabled, label }: PaletteCommand): number =>
    (disabled === true ? 2 : 0) + (has(label) ? 0 : 1)
  return commands
    .filter(({ keywords = '', label }) => has(`${label} ${keywords}`))
    .toSorted((a, b) => rank(a) - rank(b))
}

/** Every command of the app, behind one field. The arrow keys choose and Enter runs. */
export function CommandPalette({ open, ...props }: CommandPaletteProps) {
  return open ? <OpenCommandPalette {...props} /> : null
}

function OpenCommandPalette({ commands, onClose, onRun }: Omit<CommandPaletteProps, 'open'>) {
  const id = useId()
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const activeOption = useRef<HTMLButtonElement>(null)
  const found = useMemo(() => findCommands(commands, query), [commands, query])
  const active = Math.min(chosen, found.length - 1)

  useEffect(() => {
    const before = document.activeElement
    input.current?.focus()
    return () => restoreFocus(before instanceof HTMLElement ? before : null)
  }, [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: the active option is another element then.
  useEffect(() => {
    // Chrome returns a promise here. React would take it for the function that cleans up.
    activeOption.current?.scrollIntoView({ block: 'nearest' })
  }, [active, found])

  const run = (command: PaletteCommand | undefined): void => {
    if (command === undefined || command.disabled === true) return
    onRun(command.id)
    onClose()
  }
  const handleKey = (event: KeyboardEvent): void => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (step !== 0 && found.length > 0) setChosen((active + step + found.length) % found.length)
    else if (event.key === 'Enter') run(found[active])
    else if (event.key === 'Escape') onClose()
    // The field is the only place for the focus while this is open.
    else if (event.key !== 'Tab') return
    event.preventDefault()
    event.stopPropagation()
  }
  return (
    <div
      aria-label="Search commands"
      aria-modal="true"
      className="ui-command-palette"
      onKeyDown={handleKey}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      role="dialog"
    >
      <div className="ui-command-palette__surface">
        <input
          aria-activedescendant={found.length === 0 ? undefined : `${id}-${active}`}
          aria-autocomplete="list"
          aria-controls={`${id}-list`}
          aria-expanded={found.length > 0}
          aria-label="Search commands"
          autoComplete="off"
          onChange={(event) => {
            setQuery(event.currentTarget.value)
            setChosen(0)
          }}
          placeholder="Search commands and operations"
          ref={input}
          role="combobox"
          value={query}
        />
        <div
          aria-label="Commands"
          className="ui-command-palette__list"
          id={`${id}-list`}
          role="listbox"
        >
          {found.map((command, index) => (
            <button
              aria-disabled={command.disabled}
              aria-selected={index === active}
              className="ui-command-palette__command"
              id={`${id}-${index}`}
              key={command.id}
              onClick={() => run(command)}
              onPointerMove={() => setChosen(index)}
              ref={index === active ? activeOption : undefined}
              role="option"
              tabIndex={-1}
              type="button"
            >
              <span>{command.label}</span>
              {command.detail === undefined ? null : <small>{command.detail}</small>}
              {command.shortcut === undefined ? null : (
                <kbd>{command.shortcut.replace(/\+(?=.)/gu, ' ')}</kbd>
              )}
            </button>
          ))}
        </div>
        {found.length > 0 ? null : (
          <p role="status">No command has these words. Try a shorter word.</p>
        )}
      </div>
    </div>
  )
}
