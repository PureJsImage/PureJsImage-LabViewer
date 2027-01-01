import { Button } from '@pji-workbench/ui'
import { type FormEvent, useState } from 'react'
import type { RegionGeometry } from '../../region-editing.js'
import { NumberField } from './NumberField.js'
import { pixelOf } from './region-shape.js'

type Editable = Extract<RegionGeometry, { kind: 'point' | 'rectangle' }>

/** Exact places in whole pixels, also for work without a mouse. */
export function PositionEditor({
  geometry,
  onChange,
  onClose,
  plane,
}: {
  readonly geometry: Editable
  readonly onChange: (next: Editable) => void
  readonly onClose: () => void
  /** The size of the plane in pixels. */
  readonly plane: Readonly<{ width: number; height: number }>
}) {
  const isPoint = geometry.kind === 'point'
  const corner = isPoint ? pixelOf(geometry.point) : geometry
  const [x, setX] = useState(corner.x)
  const [y, setY] = useState(corner.y)
  const [width, setWidth] = useState(isPoint ? 1 : geometry.width)
  const [height, setHeight] = useState(isPoint ? 1 : geometry.height)
  const isInside =
    [x, y, width, height].every(Number.isInteger) &&
    x >= 0 &&
    y >= 0 &&
    width > 0 &&
    height > 0 &&
    x + width <= plane.width &&
    y + height <= plane.height
  const save = (event: FormEvent): void => {
    event.preventDefault()
    if (!isInside) return
    onChange(
      isPoint
        ? // The middle of the pixel, where a click on it would be.
          { kind: 'point', point: { x: x + 0.5, y: y + 0.5 } }
        : { kind: 'rectangle', x, y, width, height },
    )
    onClose()
  }
  return (
    <form aria-label="Position" className="measure-form" onSubmit={save}>
      <div className="measure-fields measure-fields--four">
        <NumberField label="x" onChange={setX} value={x} />
        <NumberField label="y" onChange={setY} value={y} />
        {isPoint ? null : (
          <>
            <NumberField label="width" onChange={setWidth} value={width} />
            <NumberField label="height" onChange={setHeight} value={height} />
          </>
        )}
      </div>
      <p className="measure-note" role={isInside ? undefined : 'alert'}>
        {isInside
          ? 'Pixels count from 0.'
          : `Whole pixels inside of ${plane.width} × ${plane.height} px.`}
      </p>
      <div className="measure-buttons">
        <Button disabled={!isInside} type="submit" variant="primary">
          Move region
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </form>
  )
}
