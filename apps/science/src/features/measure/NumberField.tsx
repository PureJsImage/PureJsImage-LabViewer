import { useState } from 'react'

/** A number that a person types. The text stays as typed until the parent sends another number. */
export function NumberField({
  label,
  onChange,
  value,
}: {
  readonly label: string
  /** NaN while the text is no number. */
  readonly onChange: (value: number) => void
  readonly value: number
}) {
  const [text, setText] = useState(() => (Number.isFinite(value) ? String(value) : ''))
  const typed = text.trim() === '' ? Number.NaN : Number(text)
  const shown =
    Object.is(typed, value) || !Number.isFinite(value)
      ? text
      : String(Number(value.toPrecision(12)))
  return (
    <label>
      {label}
      <input
        inputMode="decimal"
        onChange={(event) => {
          const next = event.target.value
          setText(next)
          onChange(next.trim() === '' ? Number.NaN : Number(next))
        }}
        type="text"
        value={shown}
      />
    </label>
  )
}
