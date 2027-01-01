import { displayScale, formatCount, formatTicks, formatValue } from '@pji-workbench/contracts'
import { type PointerEvent, useLayoutEffect, useRef, useState } from 'react'
import {
  barScale,
  decadeTicks,
  drawnPoints,
  extent,
  joinBars,
  niceTicks,
  type PlotBar,
  type PlotPoint,
  type PlotTicks,
  unbroken,
} from './plot-scale.js'

export interface PlotAxis {
  readonly name: string
  readonly unit?: string | undefined
}

export type PlotData =
  | Readonly<{ kind: 'line'; points: readonly PlotPoint[]; logarithm?: boolean }>
  | Readonly<{ kind: 'bars'; bars: readonly PlotBar[] }>
  /** A way through a plane. Both axes have the same scale. */
  | Readonly<{ kind: 'path'; points: readonly PlotPoint[] }>

const TOP = 6
const RIGHT = 10
const BOTTOM = 32
/** About the width of one digit of the labels. */
const DIGIT = 6.65

/** The size of an element, also after a panel is made larger. */
function useSize() {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = box.current
    if (element === null) return
    const measure = (): void => {
      const { clientHeight: height, clientWidth: width } = element
      setSize((current) =>
        current.width === width && current.height === height ? current : { width, height },
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return { box, ...size }
}

function axisTitle({ name, unit }: PlotAxis): string {
  return unit === undefined ? name : `${name} (${unit})`
}

function places(
  points: readonly PlotPoint[],
  x: (value: number) => number,
  y: (value: number) => number,
): string {
  return points.map((point) => `${x(point.x).toFixed(1)},${y(point.y).toFixed(1)}`).join(' ')
}

/** A result as a picture with axes, units and a readout for the pointer. */
export function ResultPlot({
  data,
  note,
  title,
  x,
  y,
}: {
  readonly data: PlotData
  readonly note?: string | undefined
  readonly title: string
  readonly x: PlotAxis
  readonly y: PlotAxis
}) {
  const { box, height, width } = useSize()
  const [pointed, setPointed] = useState<number>()
  const isBars = data.kind === 'bars'
  const [rawLeft, rawRight] = isBars
    ? extent(data.bars.flatMap(({ from, to }) => [from, to]))
    : extent(data.points.map((point) => point.x))
  const [rawLow, rawHigh] = isBars
    ? [0, Math.max(1, ...data.bars.map(({ count }) => count))]
    : extent(data.points.map((point) => point.y))
  const isShare = y.unit === '%'
  const scaleX = isBars
    ? barScale(data.bars, x.unit ?? '')
    : displayScale(x.unit ?? '', Math.max(Math.abs(rawLeft), Math.abs(rawRight)))
  const scaleY = isBars
    ? { factor: 1, unit: '' }
    : displayScale(y.unit ?? '', Math.max(Math.abs(rawLow), Math.abs(rawHigh)))
  const axisX = { name: x.name, unit: scaleX.unit === '' ? undefined : scaleX.unit }
  const axisY = { name: y.name, unit: scaleY.unit === '' ? undefined : scaleY.unit }

  const plotHeight = Math.max(20, height - TOP - BOTTOM)
  // The peak in the middle of a spectrum is thousands of times higher than the rest.
  const logarithm = data.kind === 'line' && data.logarithm === true && rawHigh > rawLow * 100
  const level = (value: number): number =>
    logarithm ? Math.log10(Math.max(value * scaleY.factor, floor)) : value * scaleY.factor
  const floor = logarithm
    ? extent(data.points.flatMap(({ y }) => (y > 0 ? [y * scaleY.factor] : [])))[0]
    : 0
  const ends = { bottom: isShare ? 0 : level(rawLow), top: level(rawHigh) }
  // Some room, so that the line does not run along the frame.
  const room = isBars ? 0 : (ends.top - ends.bottom) * 0.04
  let bottom = isShare ? 0 : ends.bottom - room
  let top = ends.top + (isBars ? (ends.top - ends.bottom) * 0.04 : room)
  let left = rawLeft * scaleX.factor
  let right = rawRight * scaleX.factor
  const countY = Math.max(2, plotHeight / 30)
  const ticksY = logarithm
    ? decadeTicks(bottom, top, countY)
    : niceTicks(bottom, top, countY, isBars)
  const tickTexts = ({ step, values }: PlotTicks): readonly string[] =>
    logarithm
      ? values.flatMap((value) => formatTicks([10 ** value], 10 ** value).texts)
      : formatTicks(values, step).texts
  const labelsY = tickTexts(ticksY)
  const gutter = Math.ceil(Math.max(0, ...labelsY.map(({ length }) => length)) * DIGIT) + 8
  const plotWidth = Math.max(20, width - gutter - RIGHT)
  if (data.kind === 'path') {
    // One pixel to the right is as long as one pixel down.
    const reach = Math.max(1, ...[left, right, bottom, top].map(Math.abs)) * 1.05
    bottom = -reach
    top = reach
    left = (-reach * plotWidth) / plotHeight
    right = (reach * plotWidth) / plotHeight
  }
  const ticks = data.kind === 'path' ? niceTicks(bottom, top, countY) : ticksY
  const labels = data.kind === 'path' ? tickTexts(ticks) : labelsY
  const ticksX = niceTicks(left, right, Math.max(3, plotWidth / 64))
  const labelsX = formatTicks(ticksX.values, ticksX.step).texts
  const placeX = (value: number): number =>
    gutter + ((value * scaleX.factor - left) / (right - left)) * plotWidth
  // The first row of an image is at the top, so a way down goes down.
  const placeLevel = (value: number): number => {
    const part = (value - bottom) / (top - bottom)
    return TOP + (data.kind === 'path' ? part : 1 - part) * plotHeight
  }
  const placeY = (value: number): number => placeLevel(level(value))

  const bars = isBars ? joinBars(data.bars, Math.floor(plotWidth / 3)) : []
  const shown = isBars ? [] : data.points
  const pointedBar = pointed === undefined ? undefined : bars[pointed]
  const pointedPoint = pointed === undefined ? undefined : shown[pointed]
  const point = (event: PointerEvent<SVGSVGElement>): void => {
    const box = event.currentTarget.getBoundingClientRect()
    const at = event.clientX - box.left
    const down = event.clientY - box.top
    let nearest = 0
    let best = Number.POSITIVE_INFINITY
    const count = isBars ? bars.length : shown.length
    for (let index = 0; index < count; index += 1) {
      const bar = bars[index]
      const place = shown[index]
      const distance =
        bar !== undefined
          ? Math.abs(placeX((bar.from + bar.to) / 2) - at)
          : place === undefined || !Number.isFinite(place.y)
            ? Number.POSITIVE_INFINITY
            : data.kind === 'path'
              ? Math.hypot(placeX(place.x) - at, placeY(place.y) - down)
              : Math.abs(placeX(place.x) - at)
      if (distance < best) {
        best = distance
        nearest = index
      }
    }
    setPointed(nearest)
  }
  const unitX = x.unit
  const readout =
    pointedBar !== undefined
      ? `${formatValue(pointedBar.from, unitX)} to ${formatValue(pointedBar.to, unitX)}: ${formatCount(pointedBar.count)}`
      : pointedPoint !== undefined
        ? `${formatValue(pointedPoint.x, unitX)}: ${formatValue(pointedPoint.y, y.unit)}`
        : undefined
  const summary = `${title}. ${axisTitle(y)} from ${formatValue(rawLow, y.unit)} to ${formatValue(rawHigh, y.unit)}. ${axisTitle(x)} from ${formatValue(rawLeft, unitX)} to ${formatValue(rawRight, unitX)}.`
  return (
    <figure className="plot">
      <figcaption>
        <span>{title}</span>
        <span className="plot__readout">
          {readout ?? `${axisTitle(axisY)}${logarithm ? ', log scale' : ''}`}
        </span>
      </figcaption>
      <div className="plot__box" ref={box}>
        {width === 0 || height === 0 ? null : (
          <svg
            aria-label={summary}
            height={height}
            onPointerLeave={() => setPointed(undefined)}
            onPointerMove={point}
            role="img"
            width={width}
          >
            {ticks.values.map((value, index) => {
              const at = placeLevel(value)
              return (
                <g key={value}>
                  <line className="plot__grid" x1={gutter} x2={width - RIGHT} y1={at} y2={at} />
                  <text textAnchor="end" x={gutter - 5} y={at + 4}>
                    {labels[index]}
                  </text>
                </g>
              )
            })}
            {ticksX.values.map((value, index) => {
              const at = placeX(value / scaleX.factor)
              const text = labelsX[index] ?? ''
              const half = (text.length * DIGIT) / 2
              return (
                <g key={value}>
                  <line
                    className="plot__tick"
                    x1={at}
                    x2={at}
                    y1={height - BOTTOM}
                    y2={height - BOTTOM + 4}
                  />
                  <text
                    textAnchor="middle"
                    x={Math.min(width - half, Math.max(half, at))}
                    y={height - BOTTOM + 15}
                  >
                    {text}
                  </text>
                </g>
              )
            })}
            <line
              className="plot__axis"
              x1={gutter}
              x2={width - RIGHT}
              y1={height - BOTTOM}
              y2={height - BOTTOM}
            />
            <text className="plot__name" textAnchor="end" x={width - RIGHT} y={height - 4}>
              {axisTitle(axisX)}
            </text>
            {isBars ? (
              <path
                className="plot__bars"
                d={bars
                  .flatMap(({ count, from, to }) => {
                    if (count === 0) return []
                    const start = placeX(from)
                    const wide = Math.max(1, placeX(to) - start - 1)
                    // One single value stays visible beside thousands.
                    const high = Math.max(1, placeY(0) - placeY(count))
                    return [
                      `M${start.toFixed(1)} ${placeY(0)}v${-high}h${wide.toFixed(1)}v${high}z`,
                    ]
                  })
                  .join('')}
              />
            ) : (
              <>
                {unbroken(shown).map((part) => (
                  <polyline
                    className="plot__line"
                    key={part[0]?.x}
                    points={places(
                      data.kind === 'line' ? drawnPoints(part, plotWidth) : part,
                      placeX,
                      placeY,
                    )}
                  />
                ))}
                {shown.length > 24
                  ? null
                  : shown.map((place, index) =>
                      Number.isFinite(place.y) ? (
                        <circle
                          className="plot__point"
                          cx={placeX(place.x)}
                          cy={placeY(place.y)}
                          // biome-ignore lint/suspicious/noArrayIndexKey: two points can be the same.
                          key={index}
                          r="2.5"
                        />
                      ) : null,
                    )}
              </>
            )}
            {pointedBar === undefined ? null : (
              <rect
                className="plot__pointed"
                height={plotHeight}
                width={Math.max(1, placeX(pointedBar.to) - placeX(pointedBar.from))}
                x={placeX(pointedBar.from)}
                y={TOP}
              />
            )}
            {pointedPoint === undefined ? null : (
              <>
                <line
                  className="plot__cursor"
                  x1={placeX(pointedPoint.x)}
                  x2={placeX(pointedPoint.x)}
                  y1={TOP}
                  y2={height - BOTTOM}
                />
                <circle
                  className="plot__point"
                  cx={placeX(pointedPoint.x)}
                  cy={placeY(pointedPoint.y)}
                  r="4"
                />
              </>
            )}
          </svg>
        )}
      </div>
      {/* The arrow keys read the values, as in the spectrum of a pixel. */}
      <input
        aria-label={title}
        aria-valuetext={readout ?? summary}
        className="visually-hidden"
        max={Math.max(1, isBars ? bars.length : shown.length)}
        min={1}
        onBlur={() => setPointed(undefined)}
        onChange={(event) => setPointed(event.currentTarget.valueAsNumber - 1)}
        onFocus={() => setPointed(pointed ?? 0)}
        type="range"
        value={(pointed ?? 0) + 1}
      />
      {note === undefined ? null : <p>{note}</p>}
    </figure>
  )
}
