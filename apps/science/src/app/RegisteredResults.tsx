import {
  formatCount,
  type RegisteredCounts,
  type RegisteredOverview,
  type RegisteredPixel,
} from '@pji-workbench/contracts'
import { Button } from '@pji-workbench/ui'
import { useMemo, useState } from 'react'
import { SpectrumChart } from '../features/source/SpectrumChart.js'
import { spectrumScale } from '../features/source/spectrum-scale.js'

function number(value: number) {
  return Number(value.toPrecision(6))
}

export function DetectorGrid({
  plan,
  counts,
  active,
}: {
  readonly plan: RegisteredOverview
  readonly counts?: RegisteredCounts | undefined
  readonly active?: RegisteredPixel | undefined
}) {
  const { width, height } = plan.detector
  return (
    <svg
      className="eds-map"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="The region on the map"
    >
      <title>
        The line is the region. Filled map pixels are counted. The ring is the chosen map pixel.
      </title>
      {width <= 32 && height <= 32 ? (
        <path
          d={
            Array.from({ length: width + 1 }, (_, i) => `M${i} 0v${height}`).join(' ') +
            Array.from({ length: height + 1 }, (_, i) => `M0 ${i}h${width}`).join(' ')
          }
          className="eds-map__grid"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
      {counts?.pixels.map((p) => (
        <rect key={p.index} x={p.u} y={p.v} width="1" height="1" />
      ))}
      <polygon
        points={plan.points.map((p) => `${p.x},${p.y}`).join(' ')}
        vectorEffect="non-scaling-stroke"
      />
      {active ? (
        <circle cx={active.u + 0.5} cy={active.v + 0.5} r=".28" vectorEffect="non-scaling-stroke" />
      ) : null}
    </svg>
  )
}

export function RegisteredResults({
  plan,
  counts,
  active,
  select,
  download,
  hide,
}: {
  readonly plan: RegisteredOverview
  readonly counts: RegisteredCounts
  readonly active: RegisteredPixel
  readonly select: (index: number) => void
  readonly download: () => void
  readonly hide: () => void
}) {
  const [bin, setBin] = useState(0)
  const { spectrum, stitch, pixels } = counts
  const scale = useMemo(() => spectrumScale(spectrum, undefined, 0), [spectrum])
  const energy = (index: number): string =>
    `${spectrum.xName} ${scale.placeText(index) ?? index + 1}`
  return (
    <section className="eds-results" aria-label="Linked EDS results">
      <div className="eds-totals">
        <strong className="eds-total">
          {formatCount(counts.total)} counts · {plan.selected}{' '}
          {plan.selected === 1 ? 'pixel' : 'pixels'}
        </strong>
        <h3>
          {counts.checkedOriginals
            ? 'The saved counts are the same as in the files.'
            : 'Counts of the map in the region'}
        </h3>
        <dl>
          {plan.windows.map((w, i) => (
            <div key={w.name}>
              <dt>
                {w.name}, {w.from}
                {w.from === w.to ? '' : ` to ${w.to}`} {w.unit}
              </dt>
              <dd>{formatCount(counts.sums[i] ?? 0)}</dd>
            </div>
          ))}
        </dl>
        <div className="task-buttons">
          <Button onClick={download}>Save as ZIP</Button>
          <Button onClick={hide}>Hide counts</Button>
        </div>
      </div>
      <div className="eds-spectrum">
        <SpectrumChart
          cursor={{
            count: spectrum.length,
            index: bin,
            name: spectrum.xName,
            onIndex: setBin,
            text: energy,
          }}
          preview={spectrum}
          scale={scale}
          start={0}
        />
        <output>
          {energy(bin)} · {spectrum.yName} {scale.valueText(spectrum.y[bin])}
        </output>
      </div>
      <div className="eds-centers">
        <label>
          Map pixel
          <select value={active.index} onChange={(event) => select(Number(event.target.value))}>
            {pixels.map((p) => (
              <option key={p.index} value={p.index}>
                #{p.index} · ({p.u}, {p.v})
              </option>
            ))}
          </select>
        </label>
        <span>
          On the image: {number(active.x)}, {number(active.y)} px
        </span>
        <div className="eds-views">
          <figure>
            <DetectorGrid plan={plan} counts={counts} active={active} />
            <figcaption>On the map</figcaption>
          </figure>
          {stitch ? (
            <figure>
              <svg
                className="eds-map"
                viewBox={`0 0 ${plan.image.width} ${plan.image.height}`}
                role="img"
                aria-label="Threshold mask on the image"
              >
                <title>
                  {stitch.positive.length} pixels of the mask, from {plan.patchCount} patches of the
                  image
                </title>
                <g
                  transform={`matrix(${[stitch.transform[0], stitch.transform[3], stitch.transform[1], stitch.transform[4], stitch.transform[2], stitch.transform[5]].join(' ')})`}
                >
                  {stitch.positive.map((i) => (
                    <rect
                      key={i}
                      x={i % stitch.width}
                      y={Math.floor(i / stitch.width)}
                      width="1"
                      height="1"
                    />
                  ))}
                </g>
                <circle cx={active.x} cy={active.y} r=".42" vectorEffect="non-scaling-stroke" />
              </svg>
              <figcaption>Mask, {stitch.positive.length} px</figcaption>
            </figure>
          ) : null}
        </div>
      </div>
    </section>
  )
}
