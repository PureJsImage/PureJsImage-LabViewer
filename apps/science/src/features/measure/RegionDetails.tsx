import { formatCount, formatValue, rangeDigits } from '@pji-workbench/contracts'
import { Button, IconButton } from '@pji-workbench/ui'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import type { ViewportRoi } from '../../ScientificViewport.js'
import { Facts } from './Facts.js'
import { Mark } from './marks.js'
import { PositionEditor } from './PositionEditor.js'
import type { PixelSize, ShapeFact } from './region-shape.js'
import { shapeFacts } from './region-shape.js'
import {
  countedPixels,
  noNumberText,
  type RegionReading,
  type RegionValue,
  storedCountFact,
  valueFacts,
} from './region-values.js'
import type { MeasuredImage } from './useRegionValues.js'

/** "Mean 663.2", "Value 697.7" or "Length 5.487 nm": the number that stands first. */
export function mainNumber(
  region: ViewportRoi,
  reading: RegionReading | undefined,
  size: PixelSize | undefined,
  unit: string | undefined,
): ShapeFact | undefined {
  const { geometry } = region
  if (geometry.kind === 'line-segment' || geometry.kind === 'polyline')
    return shapeFacts(geometry, size).find(({ label }) => label === 'Length')
  if (reading?.state !== 'ready' || reading.value.value === undefined) return undefined
  const { maximum, minimum, value } = reading.value
  // As many digits as the range below it, so that the mean lies inside of it.
  const digits =
    minimum === undefined || maximum === undefined ? undefined : rangeDigits(minimum, maximum)
  return {
    label: geometry.kind === 'point' ? 'Value' : 'Mean',
    value: formatValue(value, unit, value, digits),
  }
}

/** "40 million pixels" */
function largeText(pixels: number): string {
  return `This region has ${formatCount(Math.round(pixels / 1_000_000))} million pixels.`
}

function ReadingPart({
  onCancel,
  onMeasure,
  reading,
}: {
  readonly onCancel: () => void
  readonly onMeasure: () => void
  readonly reading: Exclude<RegionReading, { state: 'ready' }>
}) {
  switch (reading.state) {
    case 'reading':
      return (
        <div className="measure-state">
          <p>Measuring…</p>
          <Button onClick={onCancel}>Cancel</Button>
        </div>
      )
    case 'large':
      return (
        <div className="measure-state">
          <p>{largeText(reading.pixels)}</p>
          <Button onClick={onMeasure} variant="primary">
            Measure
          </Button>
          <Button onClick={onCancel}>Cancel</Button>
        </div>
      )
    case 'cancelled':
      return (
        <div className="measure-state">
          <p>This region was not measured.</p>
          <Button onClick={onMeasure}>Measure</Button>
        </div>
      )
    case 'failed':
      return (
        <div className="measure-state">
          <p role="alert">{reading.message}</p>
          <Button onClick={onMeasure}>Try again</Button>
        </div>
      )
  }
}

/** The numbers of an area or a point, below the main one. */
function numberFacts(
  geometry: ViewportRoi['geometry'],
  value: RegionValue | undefined,
  image: MeasuredImage | undefined,
): readonly ShapeFact[] {
  if (value?.value === undefined) return []
  const isPoint = geometry.kind === 'point'
  const stored = storedCountFact(value.value, image?.storedCounts, isPoint ? 'Value' : 'Mean')
  return [...(isPoint ? [] : valueFacts(value, image?.unit)), ...(stored ? [stored] : [])]
}

/** Everything about the selected region. */
export function RegionDetails({
  channel,
  children,
  image,
  onCancel,
  onDelete,
  onGeometry,
  onMeasure,
  onRename,
  onVisible,
  plane,
  reading,
  region,
  size,
}: {
  /** The component that was measured, when the image has several. */
  readonly channel: string | undefined
  /** What can be done with the number. It is not shown without one. */
  readonly children: ReactNode
  readonly image: MeasuredImage | undefined
  readonly onCancel: () => void
  readonly onDelete: () => void
  readonly onGeometry: (next: ViewportRoi['geometry']) => void
  readonly onMeasure: () => void
  readonly onRename: (name: string) => void
  readonly onVisible: (visible: boolean) => void
  readonly plane: Readonly<{ width: number; height: number }>
  readonly reading: RegionReading | undefined
  readonly region: ViewportRoi
  readonly size: PixelSize | undefined
}) {
  const [isEditing, setIsEditing] = useState(false)
  const position = useRef<HTMLDivElement>(null)
  const wasEditing = useRef(false)
  // The button makes room for the form, and the form for the button. The focus goes along.
  useEffect(() => {
    const before = wasEditing.current
    wasEditing.current = isEditing
    if (isEditing) position.current?.querySelector('input')?.select()
    else if (before) position.current?.querySelector('button')?.focus()
  }, [isEditing])
  const { geometry } = region
  const name = region.name ?? region.id
  const isVisible = region.presentation?.style?.['visible'] !== false
  const main = mainNumber(region, reading, size, image?.unit)
  const value = reading?.state === 'ready' ? reading.value : undefined
  const hasSamples = geometry.kind !== 'line-segment' && geometry.kind !== 'polyline'
  return (
    <section aria-label={name} className="measure-section">
      <div className="measure-title">
        <input
          aria-label={`Rename ${name}`}
          defaultValue={name}
          key={name}
          onBlur={(event) => onRename(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
        />
        <IconButton
          aria-pressed={!isVisible}
          label={isVisible ? 'Hide' : 'Show'}
          onClick={() => onVisible(!isVisible)}
        >
          <Mark name={isVisible ? 'eye' : 'hidden'} />
        </IconButton>
        <IconButton label="Delete" onClick={onDelete}>
          <Mark name="trash" />
        </IconButton>
      </div>
      {reading !== undefined && reading.state !== 'ready' ? (
        <ReadingPart onCancel={onCancel} onMeasure={onMeasure} reading={reading} />
      ) : null}
      {value !== undefined && value.value === undefined ? <p>{noNumberText(value)}</p> : null}
      {main === undefined ? null : (
        <p className="measure-value">
          {main.label} {main.value}
        </p>
      )}
      {main?.detail === undefined ? null : <p className="measure-note">{main.detail}</p>}
      {value?.value !== undefined && image !== undefined ? (
        <p className="measure-note">
          {image.result === undefined
            ? image.unit === undefined
              ? 'The file gives no unit for its values.'
              : null
            : `Measured in a result: ${image.result.label}.`}
          {channel === undefined ? null : ` Channel: ${channel}.`}
        </p>
      ) : null}
      <Facts
        facts={[
          ...numberFacts(geometry, value, image),
          ...shapeFacts(geometry, size, value && countedPixels(value)).filter(
            ({ label }) => label !== main?.label || hasSamples,
          ),
        ]}
      />
      {geometry.kind !== 'point' && geometry.kind !== 'rectangle' ? null : (
        <div ref={position}>
          {isEditing ? (
            <PositionEditor
              geometry={geometry}
              onChange={onGeometry}
              onClose={() => setIsEditing(false)}
              plane={plane}
            />
          ) : (
            <button className="measure-link" onClick={() => setIsEditing(true)} type="button">
              Edit position
            </button>
          )}
        </div>
      )}
      {hasSamples && value?.value === undefined ? null : children}
    </section>
  )
}
