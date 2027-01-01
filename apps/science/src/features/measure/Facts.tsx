import type { ShapeFact } from './region-shape.js'

/** Names at the left, values at the right, and a second line in small letters. */
export function Facts({ facts }: { readonly facts: readonly ShapeFact[] }) {
  return (
    <dl className="measure-facts">
      {facts.map(({ detail, label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            {value}
            {detail === undefined ? null : <small>{detail}</small>}
          </dd>
        </div>
      ))}
    </dl>
  )
}
