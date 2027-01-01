import type { DisplayMapping } from '@pji-workbench/contracts'
import { useState } from 'react'

interface Limits {
  readonly minimum: number
  readonly maximum: number
}

/** What a person typed. A field without a text here keeps its exact limit. */
interface Typed {
  readonly minimum?: string
  readonly maximum?: string
  /** The limits of the picture while this was typed. */
  readonly of: Limits
}

const numberOf = (text: string): number => (text.trim() === '' ? Number.NaN : Number(text))

/**
 * Six digits are enough to see. There are more when the two limits need them to differ, or when
 * they lie before the point.
 */
export function limitTexts({ minimum, maximum }: Limits): Record<keyof Limits, string> {
  const largest = Math.max(Math.abs(minimum), Math.abs(maximum), 1)
  const text = (value: number, digits: number) => String(Number(value.toPrecision(digits)))
  for (let digits = Math.max(6, Math.ceil(Math.log10(largest))); digits < 17; digits += 1) {
    const texts = { minimum: text(minimum, digits), maximum: text(maximum, digits) }
    if (texts.minimum !== texts.maximum) return texts
  }
  return { minimum: String(minimum), maximum: String(maximum) }
}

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
  const typed: Typed =
    last?.of.minimum === shown.minimum && last.of.maximum === shown.maximum ? last : { of: shown }
  const limitsOf = ({ minimum, maximum }: Typed): Limits => ({
    minimum: minimum === undefined ? shown.minimum : numberOf(minimum),
    maximum: maximum === undefined ? shown.maximum : numberOf(maximum),
  })
  const now = limitsOf(typed)
  const texts = limitTexts(shown)

  const type = (name: keyof Limits, text: string): void => {
    const next: Typed = { ...typed, [name]: text }
    const limits = limitsOf(next)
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
              aria-invalid={Number.isNaN(now[name]) || now.minimum >= now.maximum}
              onChange={(event) => type(name, event.target.value)}
              step="any"
              type="number"
              value={typed[name] ?? texts[name]}
            />
          </label>
        ))}
      </div>
      {now.minimum >= now.maximum ? (
        <p className="panel-note" role="alert">
          The maximum must be larger than the minimum.
        </p>
      ) : null}
    </>
  )
}
