import type {
  RegisteredCounts,
  RegisteredOverview,
  RegisteredPixel,
} from '@pji-workbench/contracts'
import { Button } from '@pji-workbench/ui'
import { useState } from 'react'
import { SeriesChart } from './SeriesPreviewDialog.js'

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
      aria-label="Detector grid and mapped selection"
    >
      <title>
        Mapped ROI outline. Filled cells contributed native counts. A ring marks the active center.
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
  const { stitch, pixels } = counts
  return (
    <section className="eds-results" aria-label="Linked EDS results">
      <div className="eds-totals">
        <h3>{counts.checkedOriginals ? 'Verified with originals' : 'Native EDS counts'}</h3>
        <strong>
          {counts.total.toLocaleString('en-US')} counts · {plan.selected} pixels
        </strong>
        <dl>
          {plan.windows.map((w, i) => (
            <div key={w.name}>
              <dt>
                {w.name} · {w.from}
                {w.from === w.to ? '' : ` to ${w.to}`} {w.unit}
              </dt>
              <dd>{counts.sums[i]?.toLocaleString('en-US')}</dd>
            </div>
          ))}
        </dl>
        <div className="button-row">
          <Button variant="primary" onClick={download}>
            Save job ZIP
          </Button>
          <Button onClick={hide}>Hide EDS</Button>
        </div>
      </div>
      <div className="eds-spectrum">
        <SeriesChart preview={counts.spectrum} start={0} sample={bin} onSample={setBin} />
      </div>
      <div className="eds-centers">
        <label>
          Detector pixel
          <select value={active.index} onChange={(event) => select(Number(event.target.value))}>
            {pixels.map((p) => (
              <option key={p.index} value={p.index}>
                #{p.index} · ({p.u}, {p.v})
              </option>
            ))}
          </select>
        </label>
        <span>
          Image ({number(active.x)}, {number(active.y)}) px
        </span>
        <div className="eds-views">
          <figure>
            <DetectorGrid plan={plan} counts={counts} active={active} />
            <figcaption>Detector</figcaption>
          </figure>
          {stitch ? (
            <figure>
              <svg
                className="eds-map"
                viewBox={`0 0 ${plan.image.width} ${plan.image.height}`}
                role="img"
                aria-label="Stitched threshold mask"
              >
                <title>
                  {stitch.positive.length} positive labels from {plan.patchCount} patches in image
                  coordinates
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
              <figcaption>
                {stitch.positive.length} labels · {plan.patchCount} patches
              </figcaption>
            </figure>
          ) : null}
        </div>
      </div>
    </section>
  )
}
