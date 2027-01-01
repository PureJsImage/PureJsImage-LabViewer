import {
  Bot,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  Circle,
  CircleQuestionMark,
  CodeXml,
  Command,
  Contrast,
  Copy,
  Crosshair,
  Download,
  FileInput,
  FileOutput,
  FilePlus2,
  Files,
  FlaskConical,
  Folder,
  FolderOpen,
  History,
  Images,
  Layers,
  Link2,
  type LucideIcon,
  Moon,
  MousePointer2,
  PanelRight,
  Pentagon,
  Redo2,
  Save,
  SaveAll,
  Scan,
  ScanLine,
  Search,
  SendHorizontal,
  Settings,
  Shapes,
  ShieldCheck,
  Slash,
  SlidersHorizontal,
  Square,
  SquareDashed,
  Star,
  Sun,
  Table2,
  Undo2,
  Waypoints,
  X,
} from 'lucide-react'
import {
  type ButtonHTMLAttributes,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'

export type ThemeName = 'dark' | 'light'

export const workbenchTokens = {
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 },
  radius: { sm: 3, md: 6, pill: 999 },
  typography: {
    ui: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Lato, ui-sans-serif, system-ui, sans-serif',
    mono: '"SFMono-Regular", Consolas, "Liberation Mono", monospace',
    essential: 12,
    compact: 11,
    heading: 14,
  },
  density: { control: 32, toolbar: 40, status: 27, rail: 50 },
  motion: { fast: 100, normal: 160 },
  elevation: { panel: '0 8px 24px rgb(0 0 0 / 24%)', dialog: '0 18px 60px rgb(0 0 0 / 42%)' },
  scientificLabel: { letterSpacing: '0.06em', weight: 700 },
} as const

const colorTokens = {
  dark: {
    background: '#0d1019',
    surface: '#141925',
    surfaceRaised: '#1c2333',
    surfaceHover: '#252e44',
    border: '#2b3549',
    borderStrong: '#485772',
    text: '#f4f6fc',
    textMuted: '#a8b3ca',
    accent: '#99adff',
    accentText: '#0c163a',
    accentSurface: '#263354',
    accentStrong: '#b5c4ff',
    success: '#5ed9a0',
    warning: '#f0c05a',
    danger: '#ff7a74',
    canvas: '#030406',
    overlay: 'rgb(3 5 7 / 80%)',
  },
  light: {
    background: '#edf0f8',
    surface: '#ffffff',
    surfaceRaised: '#f4f6fc',
    surfaceHover: '#e8edfc',
    border: '#d7ddec',
    borderStrong: '#8c9ab9',
    text: '#151c34',
    textMuted: '#505f7a',
    accent: '#4054c7',
    accentText: '#ffffff',
    accentSurface: '#e8ebff',
    accentStrong: '#3344a0',
    success: '#146c45',
    warning: '#815600',
    danger: '#b12a27',
    canvas: '#080b0e',
    overlay: 'rgb(231 238 242 / 84%)',
  },
} as const satisfies Record<ThemeName, Record<string, string>>

export type WorkbenchColorToken = keyof (typeof colorTokens)['dark']

export function getThemeColor(theme: ThemeName, token: WorkbenchColorToken): string {
  return colorTokens[theme][token]
}

export function themeVariables(theme: ThemeName): CSSProperties {
  const variables: Record<string, string> = {
    '--wb-font-ui': workbenchTokens.typography.ui,
    '--wb-font-mono': workbenchTokens.typography.mono,
    '--wb-font-size-essential': `${workbenchTokens.typography.essential}px`,
    '--wb-font-size-compact': `${workbenchTokens.typography.compact}px`,
    '--wb-control-size': `${workbenchTokens.density.control}px`,
    '--wb-mode-rail-size': `${workbenchTokens.density.rail}px`,
    '--wb-elevation-panel': workbenchTokens.elevation.panel,
    '--wb-elevation-dialog': workbenchTokens.elevation.dialog,
  }
  for (const [name, value] of Object.entries(colorTokens[theme])) {
    variables[`--wb-${name.replace(/[A-Z]/g, (character) => `-${character.toLowerCase()}`)}`] =
      value
  }
  return variables as CSSProperties
}

export function isThemeName(value: unknown): value is ThemeName {
  return value === 'dark' || value === 'light'
}

export interface ThemeRootProps {
  readonly theme: ThemeName
  readonly children: ReactNode
  readonly className?: string
}

export function ThemeRoot({ theme, children, className }: ThemeRootProps) {
  return (
    <div className={className} data-theme={theme} style={themeVariables(theme)}>
      {children}
    </div>
  )
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly ref?: RefObject<HTMLButtonElement | null>
  readonly variant?: ButtonVariant
}

export function Button({
  variant = 'secondary',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button className={`ui-button ui-button--${variant} ${className}`} type={type} {...props} />
  )
}

export interface IconButtonProps extends Omit<ButtonProps, 'aria-label'> {
  readonly label: string
  readonly tooltip?: string
}

export function IconButton({
  label,
  tooltip = label,
  children,
  className = '',
  onClick,
  ...props
}: IconButtonProps) {
  return (
    <Tooltip label={tooltip}>
      <Button
        {...props}
        aria-label={label}
        className={`ui-icon-button ${className}`}
        variant="ghost"
        onClick={(event) => {
          onClick?.(event)
          // After a click with the mouse the next key is for the image. A key press keeps its place.
          if (event.detail > 0) event.currentTarget.blur()
        }}
      >
        {children}
      </Button>
    </Tooltip>
  )
}

export interface TooltipProps {
  readonly label: string
  readonly children: ReactNode
}

/** A short name beside a button. Any click or key closes it, so it never covers what opens then. */
export function Tooltip({ label, children }: TooltipProps) {
  const tooltipId = useId()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const close = (): void => setOpen(false)
    document.addEventListener('pointerdown', close, true)
    document.addEventListener('keydown', close, true)
    return () => {
      document.removeEventListener('pointerdown', close, true)
      document.removeEventListener('keydown', close, true)
    }
  }, [open])
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only watches the button inside.
    <span
      className="ui-tooltip"
      data-open={open ? 'true' : undefined}
      onBlur={() => setOpen(false)}
      onFocus={(event) => {
        if (event.target.matches(':focus-visible')) setOpen(true)
      }}
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') setOpen(true)
      }}
      onPointerLeave={() => setOpen(false)}
    >
      {children}
      <span className="ui-tooltip__bubble" id={tooltipId} role="tooltip">
        {label}
      </span>
    </span>
  )
}

export type IconName =
  | 'agent'
  | 'analyze'
  | 'browse'
  | 'chart'
  | 'check'
  | 'close'
  | 'code'
  | 'collapse'
  | 'command'
  | 'contrast'
  | 'copy'
  | 'down'
  | 'right'
  | 'download'
  | 'ellipse'
  | 'examples'
  | 'expand'
  | 'export'
  | 'fit'
  | 'file-new'
  | 'files'
  | 'folder'
  | 'help'
  | 'history'
  | 'import'
  | 'layers'
  | 'line'
  | 'link'
  | 'moon'
  | 'open'
  | 'panel'
  | 'point'
  | 'pointer'
  | 'polygon'
  | 'polyline'
  | 'rectangle'
  | 'redo'
  | 'results'
  | 'roi'
  | 'search'
  | 'save'
  | 'save-as'
  | 'send'
  | 'settings'
  | 'shapes'
  | 'shield'
  | 'sliders'
  | 'star'
  | 'sun'
  | 'undo'
  | 'zoom'

const iconComponents: Readonly<Record<IconName, LucideIcon>> = {
  agent: Bot,
  analyze: FlaskConical,
  browse: FolderOpen,
  chart: ChartNoAxesColumn,
  check: Check,
  close: X,
  code: CodeXml,
  collapse: ChevronsDown,
  command: Command,
  contrast: Contrast,
  copy: Copy,
  down: ChevronDown,
  right: ChevronRight,
  download: Download,
  ellipse: Circle,
  examples: Images,
  expand: ChevronsUp,
  export: FileOutput,
  fit: Scan,
  'file-new': FilePlus2,
  files: Files,
  folder: Folder,
  help: CircleQuestionMark,
  history: History,
  import: FileInput,
  layers: Layers,
  line: Slash,
  link: Link2,
  moon: Moon,
  open: FolderOpen,
  panel: PanelRight,
  point: Crosshair,
  pointer: MousePointer2,
  polygon: Pentagon,
  polyline: Waypoints,
  rectangle: Square,
  redo: Redo2,
  results: Table2,
  roi: SquareDashed,
  search: Search,
  save: Save,
  'save-as': SaveAll,
  send: SendHorizontal,
  settings: Settings,
  shapes: Shapes,
  shield: ShieldCheck,
  sliders: SlidersHorizontal,
  star: Star,
  sun: Sun,
  undo: Undo2,
  zoom: ScanLine,
}

export interface IconProps {
  readonly name: IconName
  readonly label?: string
  readonly size?: number
}

export function Icon({ name, label, size = 18 }: IconProps) {
  const Component = iconComponents[name]
  return (
    <Component
      aria-hidden={label === undefined}
      aria-label={label}
      className="ui-icon"
      role={label === undefined ? undefined : 'img'}
      size={size}
      strokeWidth={1.7}
    />
  )
}

export interface TabItem<Id extends string = string> {
  readonly id: Id
  readonly label: string
}

export interface TabsProps<Id extends string = string> {
  readonly label: string
  readonly items: readonly TabItem<Id>[]
  readonly selectedId: Id
  readonly onSelect: (id: Id) => void
  readonly compact?: boolean
}

export function Tabs<Id extends string>({
  label,
  items,
  selectedId,
  onSelect,
  compact = false,
}: TabsProps<Id>) {
  function selectNeighbor(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const nextIndex =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : (index + (event.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length
    const next = items[nextIndex]
    if (next !== undefined) onSelect(next.id)
  }

  return (
    <div
      aria-label={label}
      className={`ui-tabs ${compact ? 'ui-tabs--compact' : ''}`}
      role="tablist"
    >
      {items.map((item, index) => (
        <button
          aria-selected={selectedId === item.id}
          className="ui-tabs__tab"
          key={item.id}
          onClick={() => onSelect(item.id)}
          onKeyDown={(event) => selectNeighbor(event, index)}
          role="tab"
          tabIndex={selectedId === item.id ? 0 : -1}
          type="button"
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

export interface PanelProps {
  readonly label: string
  readonly children: ReactNode
  readonly className?: string
}

export function Panel({ label, children, className = '' }: PanelProps) {
  return (
    <section aria-label={label} className={`ui-panel ${className}`}>
      {children}
    </section>
  )
}

export type SplitterOrientation = 'horizontal' | 'vertical'

export function nextSplitterValue(
  value: number,
  key: string,
  minimum: number,
  maximum: number,
  orientation: SplitterOrientation,
  step = 16,
): number {
  const decrement = orientation === 'vertical' ? 'ArrowLeft' : 'ArrowUp'
  const increment = orientation === 'vertical' ? 'ArrowRight' : 'ArrowDown'
  if (key === 'Home') return minimum
  if (key === 'End') return maximum
  if (key === decrement) return Math.max(minimum, value - step)
  if (key === increment) return Math.min(maximum, value + step)
  return value
}

export interface SplitterProps {
  readonly label: string
  readonly value: number
  readonly minimum: number
  readonly maximum: number
  readonly orientation?: SplitterOrientation
  readonly onChange: (value: number) => void
  readonly onCommit?: (value: number) => void
  readonly onPointerDown?: (event: React.PointerEvent<HTMLHRElement>) => void
}

export function Splitter({
  label,
  value,
  minimum,
  maximum,
  orientation = 'vertical',
  onChange,
  onCommit,
  onPointerDown,
}: SplitterProps) {
  return (
    <hr
      aria-label={label}
      aria-orientation={orientation}
      aria-valuemax={maximum}
      aria-valuemin={minimum}
      aria-valuenow={Math.round(value)}
      className={`ui-splitter ui-splitter--${orientation}`}
      onKeyDown={(event) => {
        const next = nextSplitterValue(value, event.key, minimum, maximum, orientation)
        if (next !== value) {
          event.preventDefault()
          onChange(next)
          onCommit?.(next)
        }
      }}
      onPointerDown={onPointerDown}
      tabIndex={0}
    />
  )
}

export interface TreeRowProps {
  readonly label: string
  readonly detail?: string
  readonly depth?: number
  readonly selected?: boolean
  readonly onSelect?: () => void
}

export function TreeRow({ label, detail, depth = 0, selected = false, onSelect }: TreeRowProps) {
  return (
    <button
      aria-current={selected ? 'true' : undefined}
      className="ui-tree-row"
      onClick={onSelect}
      style={{ paddingInlineStart: `${8 + depth * 16}px` }}
      type="button"
    >
      <span className="ui-tree-row__marker" aria-hidden="true" />
      <span className="ui-tree-row__label">{label}</span>
      {detail === undefined ? null : <span className="ui-tree-row__detail">{detail}</span>}
    </button>
  )
}

/** The buttons of a row of tools, without those in its menus. */
function toolbarButtons(toolbar: HTMLElement): readonly HTMLButtonElement[] {
  return [...toolbar.querySelectorAll('button')].filter(
    (button) => button.closest('[popover]') === null,
  )
}

/**
 * A row of tools is one stop for the Tab key. The arrow keys move inside. All buttons can be
 * reached until one of them has the focus, so a button that a narrow window hides does no harm.
 */
export function Toolbar({
  label,
  orientation = 'horizontal',
  children,
}: {
  readonly label: string
  readonly orientation?: 'horizontal' | 'vertical'
  readonly children: ReactNode
}) {
  return (
    <div
      aria-label={label}
      aria-orientation={orientation}
      className="ui-toolbar"
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return
        for (const button of toolbarButtons(event.currentTarget)) button.tabIndex = 0
      }}
      onFocus={(event) => {
        const target: EventTarget = event.target
        const buttons = toolbarButtons(event.currentTarget)
        if (!buttons.some((button) => button === target)) return
        for (const button of buttons) button.tabIndex = button === target ? 0 : -1
      }}
      onKeyDown={(event) => {
        const buttons = toolbarButtons(event.currentTarget).filter(
          (button) => !button.disabled && button.getClientRects().length > 0,
        )
        const index = event.target instanceof HTMLButtonElement ? buttons.indexOf(event.target) : -1
        const forward = orientation === 'horizontal' ? 'ArrowRight' : 'ArrowDown'
        const back = orientation === 'horizontal' ? 'ArrowLeft' : 'ArrowUp'
        if (index < 0 || ![forward, back, 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const next =
          event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? -1
              : (index + (event.key === forward ? 1 : -1)) % buttons.length
        buttons.at(next)?.focus()
      }}
      role="toolbar"
    >
      {children}
    </div>
  )
}

export interface MenuItem {
  readonly id: string
  readonly label: string
  readonly icon?: IconName
  readonly disabled?: boolean
  /** Set for a choice. The chosen item has a check mark. */
  readonly checked?: boolean
  /** Starts a new group with a line above it. */
  readonly separated?: boolean
  /** `trigger` is the button of the menu. A dialog can give the focus back to it. */
  readonly onSelect: (trigger: HTMLButtonElement | null) => void
}

export interface MenuProps {
  readonly label: string
  readonly items: readonly MenuItem[]
  readonly icon?: IconName
  readonly className?: string
  /** Shown above the items, for example a field. */
  readonly header?: ReactNode
  readonly pressed?: boolean
  readonly triggerRef?: RefObject<HTMLButtonElement | null>
}

/** The item that a key moves to, or `undefined` when the key is not for the menu. */
export function nextMenuIndex(index: number, key: string, count: number): number | undefined {
  if (count === 0) return undefined
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  if (key === 'ArrowDown') return (index + 1) % count
  if (key === 'ArrowUp') return (index - 1 + count) % count
  return undefined
}

/** A button that opens a list of actions. The browser closes it on Escape and on a click outside. */
export function Menu({
  label,
  items,
  icon,
  className = '',
  header,
  pressed,
  triggerRef,
}: MenuProps) {
  const id = useId()
  const ownTrigger = useRef<HTMLButtonElement>(null)
  const trigger = triggerRef ?? ownTrigger
  const surface = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)

  const enabledItems = (): readonly HTMLButtonElement[] => [
    ...(list.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []),
  ]

  const place = (): void => {
    const button = trigger.current?.getBoundingClientRect()
    const style = surface.current?.style
    if (button === undefined || style === undefined) return
    const atLeft = button.left + button.width / 2 < window.innerWidth / 2
    style.top = `${button.bottom + 4}px`
    style.left = atLeft ? `${Math.max(8, button.left)}px` : 'auto'
    style.right = atLeft ? 'auto' : `${Math.max(8, window.innerWidth - button.right)}px`
  }

  const moveFocus = (event: KeyboardEvent<HTMLDivElement>): void => {
    const buttons = enabledItems()
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const next = nextMenuIndex(current, event.key, buttons.length)
    if (next === undefined) return
    event.preventDefault()
    buttons[next]?.focus()
  }

  return (
    <>
      <Button
        aria-haspopup="menu"
        className={`ui-menu-trigger ${className}`}
        data-pressed={pressed === true ? 'true' : undefined}
        popoverTarget={id}
        ref={trigger}
      >
        {icon === undefined ? null : <Icon name={icon} size={16} />}
        <span>{label}</span>
        <Icon name="down" size={14} />
      </Button>
      <div
        className="ui-menu"
        id={id}
        onBeforeToggle={(event) => {
          if (event.newState === 'open') place()
        }}
        onToggle={(event) => {
          // The browser tells this a moment later. A person can be in the menu already.
          if (event.newState === 'open' && !event.currentTarget.contains(document.activeElement))
            enabledItems()[0]?.focus()
        }}
        popover="auto"
        ref={surface}
      >
        {header === undefined ? null : <div className="ui-menu__header">{header}</div>}
        <div aria-label={label} onKeyDown={moveFocus} ref={list} role="menu" tabIndex={-1}>
          {items.map((item) => (
            <button
              {...(item.checked === undefined
                ? { role: 'menuitem' }
                : { role: 'menuitemradio', 'aria-checked': item.checked })}
              className="ui-menu__item"
              data-separated={item.separated === true ? 'true' : undefined}
              disabled={item.disabled}
              key={item.id}
              onClick={() => {
                surface.current?.hidePopover()
                item.onSelect(trigger.current)
              }}
              tabIndex={-1}
              type="button"
            >
              {item.icon === undefined ? null : <Icon name={item.icon} size={16} />}
              <span>{item.label}</span>
              {item.checked === true ? <Icon name="check" size={14} /> : null}
            </button>
          ))}
        </div>
      </div>
    </>
  )
}

export function StatusItem({
  label,
  children,
}: {
  readonly label: string
  readonly children: ReactNode
}) {
  return (
    <span className="ui-status-item">
      <span className="visually-hidden">{label}: </span>
      {children}
    </span>
  )
}

export function EmptyState({
  title,
  description,
  action,
}: {
  readonly title: string
  readonly description: string
  readonly action?: ReactNode
}) {
  return (
    <div className="ui-empty-state">
      <Icon name="open" size={28} />
      <h2>{title}</h2>
      <p>{description}</p>
      {action}
    </div>
  )
}

export function ErrorState({
  title,
  message,
}: {
  readonly title: string
  readonly message: string
}) {
  return (
    <div className="ui-error-state" role="alert">
      <strong>{title}</strong>
      <span>{message}</span>
    </div>
  )
}

export function ProgressRow({
  label,
  value,
  onCancel,
}: {
  readonly label: string
  readonly value: number
  readonly onCancel?: () => void
}) {
  return (
    <div className="ui-progress-row">
      <label>
        {label}
        <progress max={100} value={Math.min(100, Math.max(0, value))} />
      </label>
      {onCancel === undefined ? null : (
        <Button onClick={onCancel} variant="ghost">
          Cancel
        </Button>
      )}
    </div>
  )
}

export interface PaletteCommand {
  readonly id: string
  readonly label: string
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

export function CommandPalette({ open, commands, onClose, onRun }: CommandPaletteProps) {
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const restoreRef = useRef<HTMLElement | null>(null)
  const filtered = useMemo(
    () => commands.filter(({ label }) => label.toLowerCase().includes(query.trim().toLowerCase())),
    [commands, query],
  )

  useEffect(() => {
    if (!open) return
    restoreRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    inputRef.current?.focus()
    return () => restoreFocus(restoreRef.current)
  }, [open])

  if (!open) return null
  return (
    <div
      aria-label="Command palette"
      aria-modal="true"
      className="ui-command-palette"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
      role="dialog"
    >
      <div className="ui-command-palette__surface">
        <label className="visually-hidden" htmlFor="command-search">
          Search commands
        </label>
        <input
          autoComplete="off"
          id="command-search"
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder="Type a command…"
          ref={inputRef}
          value={query}
        />
        <div className="ui-command-palette__list" role="listbox">
          {filtered.map((command) => (
            <button
              aria-disabled={command.disabled}
              className="ui-command-palette__command"
              key={command.id}
              onClick={() => {
                if (command.disabled) return
                onRun(command.id)
                onClose()
              }}
              role="option"
              type="button"
            >
              <span>{command.label}</span>
              {command.shortcut === undefined ? null : <kbd>{command.shortcut}</kbd>}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

export interface WorkbenchBadgeProps {
  readonly children: ReactNode
}

export function formatWorkbenchStatus(status: string): string {
  return `Workbench status: ${status}`
}

export function WorkbenchBadge({ children }: WorkbenchBadgeProps) {
  return <span className="workbench-badge">{children}</span>
}

export function VisuallyHidden({ children }: { readonly children: ReactNode }) {
  return <span className="visually-hidden">{children}</span>
}

export function useFocusReturn(): RefObject<HTMLElement | null> {
  const reference = useRef<HTMLElement | null>(null)
  return reference
}

export { CopyButton } from './copy-button.js'
export {
  parseRestrictedMarkdown,
  RESTRICTED_MARKDOWN_LIMITS,
  RestrictedMarkdown,
  restrictedMarkdownPlainText,
  sanitizeHref,
} from './restricted-markdown.js'
