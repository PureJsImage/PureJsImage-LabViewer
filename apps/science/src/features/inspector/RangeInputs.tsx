import type { DisplayMapping } from '@pji-workbench/contracts'
import { useState } from 'react'

interface Limits {
  readonly minimum: number
  readonly maximum: number
}

interface Typed {
  readonly minimum: string
  readonly maximum: string
  /** The limits of the picture while this was typed. */
  readonly of: Limits
}

const numberOf = (text: string): number => (text.trim() === '' ? Number.NaN : Number(text))

/**
 * The two limits of the contrast. What a person types stays as it is, and the picture follows as
 * soon as both numbers make sense together.
 */
export function RangeInputs({
  mapping,
  onMapping,
}: {
  readonly mapping: DisplayMapping
  readonly onMapping: (mapping: DisplayMapping) => void
}) {
  const shown: Limits = { minimum: mapping.minimum ?? 0, maximum: mapping.maximum ?? 255 }
  const [last, setLast] = useState<Typed>()
  // Undo or another file brings other limits. Then the old text is of no use.
  const typed =
    last?.of.minimum === shown.minimum && last.of.maximum === shown.maximum
      ? last
      : { minimum: String(shown.minimum), maximum: String(shown.maximum), of: shown }
  const minimum = numberOf(typed.minimum)
  const maximum = numberOf(typed.maximum)

  const type = (name: keyof Limits, text: string): void => {
    const next = { ...typed, [name]: text }
    const limits: Limits = { minimum: numberOf(next.minimum), maximum: numberOf(next.maximum) }
    const fits = limits.minimum < limits.maximum
    setLast({ ...next, of: fits ? limits : shown })
    if (fits) onMapping({ ...mapping, ...limits })
  }

  return (
    <>
      <div className="display-range-inputs">
        {(['minimum', 'maximum'] as const).map((name) => (
          <label key={name}>
            {name === 'minimum' ? 'Minimum' : 'Maximum'}
            <input
              aria-invalid={Number.isNaN(numberOf(typed[name])) || minimum >= maximum}
              onChange={(event) => type(name, event.target.value)}
              step="any"
              type="number"
              value={typed[name]}
            />
          </label>
        ))}
      </div>
      {minimum >= maximum ? (
        <p className="panel-note" role="alert">
          The maximum must be larger than the minimum.
        </p>
      ) : null}
    </>
  )
}
