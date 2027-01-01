import {
  type OpenedDatasetDescriptor,
  type PlaneSelection,
  printResolution,
} from '@pji-workbench/contracts'
import { convertCalibration } from '@pji-workbench/materials-analysis'
import { Button } from '@pji-workbench/ui'
import type { CalibrationOverride } from '@pji-workbench/workspace'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { mapText, printResolutionText, scaleText } from '../../app/open-file.js'
import { NumberField } from './NumberField.js'
import type { PixelSize } from './region-shape.js'

const UNITS = ['pm', 'nm', 'µm', 'mm', 'cm', 'm', 'Å'] as const

type PixelSizeChange = Omit<CalibrationOverride, 'datasetReferenceId'>

/** The same size in another unit, when both units are lengths. */
function converted(size: { x: number; y: number; unit: string }, unit: string) {
  try {
    return convertCalibration(size, unit)
  } catch {
    return undefined
  }
}

function PixelSizeEditor({
  calibration,
  displayAxes,
  linePixels,
  onChange,
  onClose,
  size,
  sizeText,
}: {
  readonly calibration: CalibrationOverride | undefined
  readonly displayAxes: PlaneSelection['displayAxes']
  /** The length of the selected line. */
  readonly linePixels: number | undefined
  readonly onChange: (next: PixelSizeChange) => void
  readonly onClose: () => void
  readonly size: PixelSize | undefined
  readonly sizeText: string | undefined
}) {
  const start = size && { x: size.across.step, y: size.down.step, unit: size.across.unit }
  // 2e-11 m is hard to read and to type. The unit of the text on the screen takes its place.
  const shownUnit =
    start !== undefined && start.x < 0.01
      ? sizeText?.split(' ').find((word) => UNITS.some((known) => known === word))
      : undefined
  const first = (start && shownUnit ? converted(start, shownUnit) : undefined) ?? start
  const [across, setAcross] = useState(first?.x ?? Number.NaN)
  const [down, setDown] = useState(first?.y ?? Number.NaN)
  const [unit, setUnit] = useState(first?.unit ?? 'nm')
  const [known, setKnown] = useState(calibration?.knownDistance ?? Number.NaN)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => form.current?.querySelector('input')?.focus(), [])
  const isUsable = across > 0 && down > 0 && unit.trim() !== ''
  const save = (event: FormEvent): void => {
    event.preventDefault()
    if (!isUsable) return
    onChange({
      axisIds: displayAxes,
      unitsPerPixel: [across, down],
      unit: unit.trim(),
      source: 'manual',
    })
    onClose()
  }
  return (
    <form aria-label="Pixel size" className="measure-form" onSubmit={save} ref={form}>
      <div className="measure-fields">
        <NumberField label="Across" onChange={setAcross} value={across} />
        <NumberField label="Down" onChange={setDown} value={down} />
        <label>
          Unit
          <input
            list="pixel-size-units"
            maxLength={64}
            onChange={(event) => setUnit(event.target.value)}
            value={unit}
          />
          <datalist id="pixel-size-units">
            {UNITS.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>
      </div>
      <p className="measure-note">
        The size of one pixel on the object. It is saved in the project. The file stays as it is.
      </p>
      <div className="measure-buttons">
        <Button disabled={!isUsable} type="submit" variant="primary">
          Set pixel size
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
      <div className="measure-fields measure-fields--known">
        <NumberField label="Known line distance" onChange={setKnown} value={known} />
        <Button
          disabled={
            linePixels === undefined || linePixels <= 0 || !(known > 0) || unit.trim() === ''
          }
          onClick={() => {
            if (linePixels === undefined || linePixels <= 0) return
            onChange({
              axisIds: displayAxes,
              unitsPerPixel: [known / linePixels, known / linePixels],
              unit: unit.trim(),
              source: 'known-line',
              knownDistance: known,
              measuredPixels: linePixels,
            })
            onClose()
          }}
        >
          Calibrate from selected line
        </Button>
      </div>
      {linePixels === undefined ? (
        <p className="measure-note">
          Or draw a line over a scale bar, select it, and type its length here.
        </p>
      ) : (
        <p className="measure-note">
          {size !== undefined && size.across.step !== size.down.step
            ? 'Pixels are not square now. The line gives them one size, the same across and down.'
            : 'The line gives the same size across and down.'}
        </p>
      )}
    </form>
  )
}

/** The size of one pixel, where it comes from, and the way to change it. */
export function PixelSizePart({
  calibration,
  displayAxes,
  fileSize,
  isOpen,
  linePixels,
  onChange,
  onOpen,
  opened,
  shownLevel,
  size,
  sizeText,
}: {
  readonly calibration: CalibrationOverride | undefined
  readonly displayAxes: PlaneSelection['displayAxes']
  /** The size that the file gives, without the change of a person. */
  readonly fileSize: PixelSize | undefined
  readonly isOpen: boolean
  readonly linePixels: number | undefined
  readonly onChange: (next: PixelSizeChange | undefined) => void
  readonly onOpen: (isOpen: boolean) => void
  readonly opened: OpenedDatasetDescriptor
  /** The smaller resolution level on the screen, when it is not the full image. */
  readonly shownLevel: number | undefined
  readonly size: PixelSize | undefined
  /** "20.25 pm per pixel" */
  readonly sizeText: string | undefined
}) {
  const [across, down] = displayAxes.map((id) => {
    const axis = opened.dataset.axes.find((candidate) => candidate.id === id)
    return axis && printResolution(opened.dataset, axis)
  })
  const from =
    sizeText === undefined && across !== undefined
      ? printResolutionText([across, down ?? across])
      : scaleText(sizeText, 'file', calibration, mapText(opened.dataset))
  const hasLengths = size !== undefined && size.across.unit === size.down.unit
  return (
    <section aria-label="Pixel size" className="measure-section measure-scale">
      <p>
        {from}.{hasLengths ? '' : ' Lengths are in pixels.'}{' '}
        {isOpen ? null : (
          <button className="measure-link" onClick={() => onOpen(true)} type="button">
            {size === undefined ? 'Set pixel size…' : 'Change'}
          </button>
        )}{' '}
        {calibration === undefined ? null : (
          <button className="measure-link" onClick={() => onChange(undefined)} type="button">
            {fileSize === undefined ? 'Remove pixel size' : 'Use the file value'}
          </button>
        )}
      </p>
      {isOpen ? (
        <PixelSizeEditor
          calibration={calibration}
          displayAxes={displayAxes}
          key={sizeText ?? 'none'}
          linePixels={linePixels}
          onChange={onChange}
          onClose={() => onOpen(false)}
          size={size}
          sizeText={sizeText}
        />
      ) : null}
      {shownLevel === undefined ? null : (
        <p>
          The image shows level {shownLevel}. Pixels and numbers here belong to level 0, the full
          image.
        </p>
      )}
      <p>Contrast changes the picture, never these numbers.</p>
    </section>
  )
}
