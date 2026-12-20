import type { AxisDescriptor } from '@pji-workbench/contracts'
import { convertCalibration } from '@pji-workbench/materials-analysis'

export function formatPhysical(value: number, digits = 2): string {
  return value !== 0 && Math.abs(value) < 10 ** -digits
    ? value.toExponential(digits)
    : value.toFixed(digits)
}

function originPosition(axis: AxisDescriptor): number {
  // Only the published GSF v1 formula reports the outer edge as the origin.
  const evidence = axis.calibration
  return evidence && 'formula' in evidence && evidence.formula === 'gsf-extent-per-sample-v1'
    ? 0
    : 0.5
}

/** Display units only. World and ROI coordinates start at the outer pixel boundary. */
export function displayCalibration(horizontal?: AxisDescriptor, vertical?: AxisDescriptor) {
  if (
    horizontal?.coordinates.type !== 'linear' ||
    vertical?.coordinates.type !== 'linear' ||
    !horizontal.unit ||
    horizontal.unit !== vertical.unit
  )
    return
  const x = horizontal.coordinates
  const y = vertical.coordinates
  const step = Math.min(Math.abs(x.step), Math.abs(y.step))
  let unit = horizontal.unit
  if (unit === 'm' && step < 0.01)
    unit = step >= 1e-3 ? 'mm' : step >= 1e-6 ? 'µm' : step >= 1e-9 ? 'nm' : 'pm'
  const scale = unit === horizontal.unit ? 1 : convertCalibration({ x: 1, y: 1, unit: 'm' }, unit).x
  const originX = originPosition(horizontal)
  const originY = originPosition(vertical)
  return {
    unit,
    stepX: Math.abs(x.step) * scale,
    stepY: Math.abs(y.step) * scale,
    position(point: { readonly x: number; readonly y: number }) {
      const px = (x.origin + (point.x - originX) * x.step) * scale
      const py = (y.origin + (point.y - originY) * y.step) * scale
      return { x: px, y: py, label: `${formatPhysical(px)}, ${formatPhysical(py)} ${unit}` }
    },
  }
}
