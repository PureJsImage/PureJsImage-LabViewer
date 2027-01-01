import { describe, expect, it } from 'vitest'

import {
  DEFAULT_PREFERENCES,
  defaultBottomPanelHeight,
  defaultRightPanelWidth,
  LocalWorkbenchPreferenceStore,
  maximumBottomPanelHeight,
  validatePreferences,
} from '../src/preferences.js'

describe('workbench preferences', () => {
  it('validates theme and clamps panel dimensions', () => {
    expect(
      validatePreferences({
        theme: 'light',
        leftPanelWidth: 9,
        rightPanelWidth: 9_000,
        bottomPanelHeight: 200,
      }),
    ).toEqual({ theme: 'light', leftPanelWidth: 200, rightPanelWidth: 480, bottomPanelHeight: 200 })
  })

  it('gives the bottom panel at most half of the window', () => {
    expect(maximumBottomPanelHeight(768)).toBe(384)
    expect(maximumBottomPanelHeight(2_000)).toBe(720)
    expect(maximumBottomPanelHeight(100)).toBe(120)
  })

  it('lets the window decide the width of the right panel until a person changes it', () => {
    expect(validatePreferences({ theme: 'light' })).not.toHaveProperty('rightPanelWidth')
    expect(defaultRightPanelWidth(false)).toBe(288)
    expect(defaultRightPanelWidth(true)).toBe(320)
  })

  it('gives the results more height in a tall window until a person changes it', () => {
    expect(validatePreferences({ theme: 'light' })).not.toHaveProperty('bottomPanelHeight')
    expect(defaultBottomPanelHeight(false, 768)).toBe(200)
    expect(defaultBottomPanelHeight(true, 844)).toBe(338)
    expect(defaultBottomPanelHeight(true, 480)).toBe(200)
  })

  it('keeps the theme of the layout before and drops its panel sizes', () => {
    const values = new Map([
      [
        'purejsimage.workbench.preferences.v1',
        JSON.stringify({ theme: 'light', leftPanelWidth: 248, bottomPanelHeight: 36 }),
      ],
    ])
    const store = new LocalWorkbenchPreferenceStore({
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => void values.set(key, value),
    })
    expect(store.load()).toEqual({ ...DEFAULT_PREFERENCES, theme: 'light' })
    store.save({ ...DEFAULT_PREFERENCES, theme: 'dark', leftPanelWidth: 300 })
    expect(store.load()).toMatchObject({ theme: 'dark', leftPanelWidth: 300 })
  })

  it('persists and restores bounded preferences through the interface', () => {
    let value: string | null = null
    const store = new LocalWorkbenchPreferenceStore({
      getItem: () => value,
      setItem: (_key, next) => {
        value = next
      },
    })
    expect(store.load()).toEqual(DEFAULT_PREFERENCES)
    store.save({ ...DEFAULT_PREFERENCES, theme: 'light', leftPanelWidth: 300 })
    expect(store.load()).toMatchObject({ theme: 'light', leftPanelWidth: 300 })
  })
})
