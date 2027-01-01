import { isThemeName, type ThemeName } from '@pji-workbench/ui'

export interface WorkbenchPreferences {
  readonly theme: ThemeName
  readonly leftPanelWidth: number
  /** Missing until a person changes it. Then the window decides: `defaultRightPanelWidth`. */
  readonly rightPanelWidth?: number
  /** Missing until a person changes it. Then the window decides: `defaultBottomPanelHeight`. */
  readonly bottomPanelHeight?: number
}

export interface WorkbenchPreferenceStore {
  load(): WorkbenchPreferences
  save(preferences: WorkbenchPreferences): void
}

export const DEFAULT_PREFERENCES: WorkbenchPreferences = {
  theme: 'dark',
  leftPanelWidth: 240,
}

export const PREFERENCE_BOUNDS = {
  leftPanelWidth: { minimum: 200, maximum: 360 },
  rightPanelWidth: { minimum: 240, maximum: 480 },
  bottomPanelHeight: { minimum: 120, maximum: 720 },
} as const

export const WIDE_WINDOW = '(min-width: 1600px)'

export function defaultRightPanelWidth(wideWindow: boolean): number {
  return wideWindow ? 320 : 288
}

/** A narrow window that is higher than wide, such as that of a phone. */
export const TALL_WINDOW = '(max-width: 1100px) and (orientation: portrait)'

/** In a tall window the parts of a result stand below each other, and the image has room left. */
export function defaultBottomPanelHeight(tallWindow: boolean, windowHeight: number): number {
  return tallWindow ? Math.max(200, Math.round(windowHeight * 0.4)) : 200
}

/** The bottom panel takes at most half of the window. */
export function maximumBottomPanelHeight(windowHeight: number): number {
  const { minimum, maximum } = PREFERENCE_BOUNDS.bottomPanelHeight
  return Math.min(maximum, Math.max(minimum, Math.floor(windowHeight / 2)))
}

const PREFERENCE_KEY = 'purejsimage.workbench.preferences.v2'
/** Its panel sizes belong to the layout before. Only the theme is still used. */
const PREVIOUS_PREFERENCE_KEY = 'purejsimage.workbench.preferences.v1'

function boundedNumber<Fallback extends number | undefined>(
  value: unknown,
  fallback: Fallback,
  bounds: { readonly minimum: number; readonly maximum: number },
): number | Fallback {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(bounds.maximum, Math.max(bounds.minimum, value))
    : fallback
}

export function validatePreferences(value: unknown): WorkbenchPreferences {
  if (typeof value !== 'object' || value === null) return DEFAULT_PREFERENCES
  const candidate = value as {
    readonly theme?: unknown
    readonly leftPanelWidth?: unknown
    readonly rightPanelWidth?: unknown
    readonly bottomPanelHeight?: unknown
  }
  const rightPanelWidth = boundedNumber(
    candidate.rightPanelWidth,
    undefined,
    PREFERENCE_BOUNDS.rightPanelWidth,
  )
  const bottomPanelHeight = boundedNumber(
    candidate.bottomPanelHeight,
    undefined,
    PREFERENCE_BOUNDS.bottomPanelHeight,
  )
  return {
    theme: isThemeName(candidate.theme) ? candidate.theme : DEFAULT_PREFERENCES.theme,
    leftPanelWidth: boundedNumber(
      candidate.leftPanelWidth,
      DEFAULT_PREFERENCES.leftPanelWidth,
      PREFERENCE_BOUNDS.leftPanelWidth,
    ),
    ...(rightPanelWidth === undefined ? {} : { rightPanelWidth }),
    ...(bottomPanelHeight === undefined ? {} : { bottomPanelHeight }),
  }
}

export class LocalWorkbenchPreferenceStore implements WorkbenchPreferenceStore {
  readonly #storage: Pick<Storage, 'getItem' | 'setItem'>

  constructor(storage: Pick<Storage, 'getItem' | 'setItem'>) {
    this.#storage = storage
  }

  load(): WorkbenchPreferences {
    try {
      const serialized = this.#storage.getItem(PREFERENCE_KEY)
      if (serialized !== null) return validatePreferences(JSON.parse(serialized))
      const previous = this.#storage.getItem(PREVIOUS_PREFERENCE_KEY)
      if (previous === null) return DEFAULT_PREFERENCES
      return { ...DEFAULT_PREFERENCES, theme: validatePreferences(JSON.parse(previous)).theme }
    } catch {
      return DEFAULT_PREFERENCES
    }
  }

  save(preferences: WorkbenchPreferences): void {
    try {
      this.#storage.setItem(PREFERENCE_KEY, JSON.stringify(validatePreferences(preferences)))
    } catch {
      // Preferences are deliberately best-effort; workspace data is never written here.
    }
  }
}
