import {
  formatAxisValue,
  formatCount,
  formatPosition,
  formatRange,
  formatValue,
  NO_UNIT_TEXT,
} from '@pji-workbench/contracts'
import { type PointerEvent, useState } from 'react'
import type { DisplayRange, PlaneSample, SampleHistogram } from '../../display-range.js'

/** The plot in units of its own. It is stretched to the width of the panel. */
const WIDTH = 256
const HEIGHT = 72
const GAP = 1

/** The values of one bar, such as "12 to 15" or "0.9500 to 0.9564 µm". */
export function barText(histogram: SampleHistogram, index: number, unit?: string): string {
  const { largest, start, whole, width } = histogram
  if (width === 0) return formatValue(largest, unit)
  const from = start + index * width
  if (!whole) return formatRange(from, from + width, unit)
  const first = from + 0.5
  return width === 1
    ? formatValue(first, unit)
    : formatRange(first, Math.min(largest, first + width - 1), unit)
}

/** What is known about the values below the plot. Nothing to say when all of them were read. */
export function sampleText({ histogram, partial }: PlaneSample, unit?: string): string {
  return [
    ...(partial && histogram ? [`From ${formatCount(histogram.total)} samples`] : []),
    ...(histogram && histogram.above > 0
      ? [
          `${formatCount(histogram.above)} larger ${histogram.above === 1 ? 'value' : 'values'} up to ${formatValue(histogram.largest, unit)} ${histogram.above === 1 ? 'is' : 'are'} not drawn`,
        ]
      : []),
    ...(unit === undefined
      ? [`${NO_UNIT_TEXT.charAt(0).toUpperCase()}${NO_UNIT_TEXT.slice(1)}`]
      : []),
  ].join('. ')
}

function bars(histogram: SampleHistogram, { minimum, maximum }: DisplayRange, chosen: boolean) {
  const { counts, start, width } = histogram
  const step = WIDTH / counts.length
  const highest = counts.reduce((high, count) => Math.max(high, count), 1)
  return counts
    .flatMap((count, index) => {
      const middle = start + (index + 0.5) * width
      if (count === 0 || (middle >= minimum && middle <= maximum) !== chosen) return []
      // A single value stays visible beside millions.
      const height = Math.max(1, (count / highest) * HEIGHT)
      return [`M${index * step} ${HEIGHT}v${-height}h${Math.max(step - GAP, step / 2)}v${height}z`]
    })
    .join('')
}

/** How often each value occurs in the plane, and which of them the contrast covers. */
export function ValueHistogram({
  range,
  sample,
  unit,
}: {
  readonly range: { readonly minimum?: number; readonly maximum?: number }
  readonly sample: PlaneSample | undefined
  readonly unit: string | undefined
}) {
  const [pointed, setPointed] = useState<number>()
  const histogram = sample?.histogram
  if (sample === undefined || histogram === undefined)
    return (
      <div className="value-histogram">
        <div className="value-histogram__plot" />
        <p className="value-histogram__axis">
          {sample === undefined ? 'Reading the values…' : 'This plane has no values to show.'}
        </p>
        <p className="value-histogram__note" />
      </div>
    )
  const { above, counts, largest, smallest, start, whole, width } = histogram
  const span = counts.length * width
  const chosen = { minimum: range.minimum ?? smallest, maximum: range.maximum ?? largest }
  const place = (value: number): number => (span === 0 ? 0.5 : (value - start) / span)
  const edges = [chosen.minimum, chosen.maximum].map(place)
  const end = above > 0 ? start + span : largest
  // One prefix for both ends of the axis.
  const greatest = Math.max(Math.abs(smallest), Math.abs(end))
  const axisText = (value: number): string =>
    whole
      ? formatPosition(value, 10, unit ?? '', greatest)
      : formatAxisValue(value, width, unit, greatest)
  const common = counts.indexOf(Math.max(...counts))
  const count = pointed === undefined ? undefined : counts[pointed]
  const point = (event: PointerEvent<HTMLDivElement>): void => {
    const { left, width: wide } = event.currentTarget.getBoundingClientRect()
    const index = Math.floor(((event.clientX - left) / wide) * counts.length)
    setPointed(Math.min(counts.length - 1, Math.max(0, index)))
  }
  return (
    <div className="value-histogram">
      <div
        aria-label={`Values of this plane, ${formatRange(smallest, largest, unit)}. Most often ${barText(histogram, common, unit)}.`}
        className="value-histogram__plot"
        onPointerLeave={() => setPointed(undefined)}
        onPointerMove={point}
        role="img"
      >
        <svg aria-hidden="true" preserveAspectRatio="none" viewBox={`0 0 ${WIDTH} ${HEIGHT}`}>
          <path className="value-histogram__rest" d={bars(histogram, chosen, false)} />
          <path className="value-histogram__chosen" d={bars(histogram, chosen, true)} />
        </svg>
        {edges.map((at, index) =>
          at < 0 || at > 1 ? null : (
            <span
              className="value-histogram__edge"
              key={index === 0 ? 'minimum' : 'maximum'}
              style={{ left: `${at * 100}%` }}
            />
          ),
        )}
        {pointed === undefined ? null : (
          <span
            className="value-histogram__pointer"
            style={{
              left: `${(pointed / counts.length) * 100}%`,
              width: `${100 / counts.length}%`,
            }}
          />
        )}
      </div>
      <p className="value-histogram__axis">
        {pointed === undefined || count === undefined ? (
          <>
            <span>{axisText(smallest)}</span>
            {smallest === end ? null : <span>{axisText(end)}</span>}
          </>
        ) : (
          <>
            <span>{barText(histogram, pointed, unit)}</span>
            <span>{`${formatCount(count)} ${count === 1 ? 'value' : 'values'}`}</span>
          </>
        )}
      </p>
      <p className="value-histogram__note">{sampleText(sample, unit)}</p>
    </div>
  )
}
