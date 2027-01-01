import {
  type AxisDescriptor,
  countsFromReferencePixel,
  formatLength,
  formatPosition,
} from '@pji-workbench/contracts'

interface Point {
  readonly x: number
  readonly y: number
}

/** How places of an image are told. The line at the bottom and the Measure tab both use this. */
export interface ImagePlaces {
  /** What the numbers count from: "from the image corner". */
  readonly from: string
  /** `point` is in pixels. A whole number is the corner of a pixel, as for a region. */
  texts(point: Point): readonly [x: string, y: string]
  /** The distance of planes that belongs to a place in a Fourier transform. */
  period(point: Point): string | undefined
}

/** Where the numbers of an axis are zero. */
type Zero = 'first edge' | 'last edge' | 'reference pixel' | 'elsewhere'

interface PlaceAxis {
  readonly zero: Zero
  readonly step: number
  readonly unit: string
  /** The largest number on the axis. */
  readonly largest: number
  at(pixel: number): number
}

function zeroOf(axis: AxisDescriptor, origin: number, step: number): Zero {
  if (countsFromReferencePixel(axis)) return 'reference pixel'
  // A file that starts or ends at zero means the edge of the image, and some readers put this zero
  // in the middle of the pixel there.
  const isZero = (value: number) => Math.abs(value) <= Math.abs(step) * 1e-3
  const last = origin + (axis.length - 1) * step
  if (isZero(origin) || isZero(origin - step / 2)) return 'first edge'
  return isZero(last) || isZero(last + step / 2) ? 'last edge' : 'elsewhere'
}

function placeAxis(
  axes: readonly AxisDescriptor[],
  id: string,
  sizeFrom: 'file' | 'person',
): PlaceAxis | undefined {
  const axis = axes.find((candidate) => candidate.id === id)
  if (axis?.coordinates.type !== 'linear' || axis.unit === undefined) return undefined
  const { origin } = axis.coordinates
  // The zero of the file says nothing in the unit of a person. A transform has its own zero.
  const isSet = sizeFrom === 'person' && !axis.unit.startsWith('1/')
  const step = isSet ? Math.abs(axis.coordinates.step) : axis.coordinates.step
  if (step === 0) return undefined
  const zero = isSet ? 'first edge' : zeroOf(axis, origin, step)
  const at = (pixel: number): number => {
    if (zero === 'first edge') return pixel * step
    if (zero === 'last edge') return (pixel - axis.length) * step
    // The library gives the middle of the first pixel.
    return origin + (pixel - 0.5) * step
  }
  return {
    zero,
    step,
    unit: axis.unit,
    largest: Math.max(Math.abs(at(0)), Math.abs(at(axis.length))),
    at,
  }
}

function fromText(across: Zero, down: Zero): string {
  const zeros = [across, down]
  // The reader gives the size of a step without its sign, so this is not the direction in the sky.
  if (zeros.includes('reference pixel'))
    return 'from the reference pixel, positive to the right and down'
  if (zeros.includes('elsewhere')) return 'from the zero point of the file'
  if (across === 'last edge')
    return `from the ${down === 'last edge' ? 'bottom' : 'top'} right corner`
  return down === 'last edge' ? 'from the bottom left corner' : 'from the image corner'
}

/**
 * Places in the units of the file, or nothing when the file gives no even steps with a unit. Pass
 * the axes of the full image without a resolution for printing.
 */
export function imagePlaces(
  axes: readonly AxisDescriptor[],
  [acrossId, downId]: readonly [string, string],
  sizeFrom: 'file' | 'person' = 'file',
): ImagePlaces | undefined {
  const across = placeAxis(axes, acrossId, sizeFrom)
  const down = placeAxis(axes, downId, sizeFrom)
  if (across === undefined || down === undefined) return undefined
  const sameUnit = across.unit === down.unit
  const largest = Math.max(across.largest, down.largest)
  // One prefix for the whole image. The half keeps an image of 1.02 µm in nm.
  const text = ({ at, largest: own, step, unit }: PlaceAxis, pixel: number) =>
    formatPosition(at(pixel), step, unit, (sameUnit ? largest : own) / 2)
  return {
    from: fromText(across.zero, down.zero),
    texts: ({ x, y }) => [text(across, x), text(down, y)],
    period: ({ x, y }) => {
      const named = across.zero === 'elsewhere' && down.zero === 'elsewhere'
      if (!named || !sameUnit || !across.unit.startsWith('1/')) return undefined
      const frequency = Math.hypot(across.at(x), down.at(y))
      return frequency > 0 ? formatLength(1 / frequency, across.unit.slice(2)) : undefined
    },
  }
}
