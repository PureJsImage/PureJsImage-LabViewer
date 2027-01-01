import { workbenchTokens } from '@pji-workbench/ui'
import type { OverlayDescriptor, Point, ScaleBarDescriptor, Size } from '@pji-workbench/viewport'

/**
 * `region` belongs to the project. `result` comes from an analysis. A cited place is no region:
 * `cited` when the file matches the citation, `mismatch` when it does not.
 */
export type MarkStyle = 'region' | 'result' | 'cited' | 'mismatch'

export interface ImageMark extends OverlayDescriptor {
  readonly style: MarkStyle
  /** Stands behind the name, for example a number. */
  readonly note?: string
  /** Stands below both, for example the size in pixels. */
  readonly below?: string
}

type Context = Pick<
  CanvasRenderingContext2D,
  | 'arc'
  | 'beginPath'
  | 'closePath'
  | 'ellipse'
  | 'fill'
  | 'fillRect'
  | 'fillStyle'
  | 'fillText'
  | 'font'
  | 'lineTo'
  | 'lineWidth'
  | 'measureText'
  | 'moveTo'
  | 'rect'
  | 'restore'
  | 'roundRect'
  | 'save'
  | 'setLineDash'
  | 'stroke'
  | 'strokeStyle'
  | 'textAlign'
  | 'textBaseline'
>

// The image area is dark in both themes, so these colors are the same in both.
const INK = '#f4f6fc'
/** Without any color, as the image itself. A mark is then never taken for a missing part. */
const SHADE = '#050505'
const HALO = 'rgb(0 0 0 / 60%)'
const COLORS: Readonly<Record<MarkStyle, string>> = {
  region: '#55b7ef',
  result: '#35d6c3',
  cited: '#55b7ef',
  mismatch: '#f1bb58',
}
const FONT = `600 11px ${workbenchTokens.typography.ui}`
const TAG_HEIGHT = 20
const LINE_HEIGHT = 15
const HANDLE_SIZE = 8

function outline(context: Context, mark: ImageMark, points: readonly Point[]): void {
  const [first, second, third, fourth] = points
  context.beginPath()
  if (first === undefined) return
  if (mark.kind === 'ellipse' && second && third && fourth) {
    context.ellipse(
      (first.x + third.x) / 2,
      (second.y + fourth.y) / 2,
      Math.abs(third.x - first.x) / 2,
      Math.abs(fourth.y - second.y) / 2,
      0,
      0,
      Math.PI * 2,
    )
    return
  }
  context.moveTo(first.x, first.y)
  for (const point of points.slice(1)) context.lineTo(point.x, point.y)
  if (mark.kind !== 'line') context.closePath()
}

function handle(context: Context, at: Point, round: boolean): void {
  const half = HANDLE_SIZE / 2
  context.beginPath()
  if (round) context.arc(at.x, at.y, half, 0, Math.PI * 2)
  else context.rect(at.x - half, at.y - half, HANDLE_SIZE, HANDLE_SIZE)
  context.fill()
  context.stroke()
}

/** Where a text already stands. */
export interface TagBox extends Point, Size {}

const GAP = 2
const overlap = (a: TagBox, b: TagBox): boolean =>
  a.x < b.x + b.width + GAP &&
  b.x < a.x + a.width + GAP &&
  a.y < b.y + b.height + GAP &&
  b.y < a.y + a.height + GAP

/**
 * The place of a name: above its mark and inside the image area, or at another side when a name is
 * there. Without a free side a region keeps its name, because a person gave it. The names of a
 * result can be many and close together, so they are left out then.
 */
function tagBox(
  { style }: ImageMark,
  points: readonly Point[],
  { height, width }: Size,
  area: Size,
  taken: readonly TagBox[],
): TagBox | undefined {
  const xs = points.map(({ x }) => x)
  const ys = points.map(({ y }) => y)
  const [left, right] = [Math.min(...xs), Math.max(...xs)]
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)]
  const inside = (x: number, y: number): TagBox => ({
    x: Math.max(4, Math.min(area.width - width - 4, x)),
    y: Math.max(4, Math.min(area.height - height - 4, y)),
    width,
    height,
  })
  const above = inside(left, top - height - 6)
  const middle = (top + bottom - height) / 2
  const free = [
    above,
    inside(left, bottom + 6),
    inside(right + 6, middle),
    inside(left - width - 6, middle),
  ].find((box) => !taken.some((other) => overlap(box, other)))
  return free ?? (style === 'result' ? undefined : above)
}

/** The name of a mark, and a number behind it. */
function tag(
  context: Context,
  mark: ImageMark,
  points: readonly Point[],
  area: Size,
  taken: TagBox[],
): void {
  const { below, label, note } = mark
  if (label === undefined && note === undefined) return
  context.font = FONT
  context.textAlign = 'left'
  context.textBaseline = 'middle'
  const widthOf = (text = '') => (text === '' ? 0 : context.measureText(text).width)
  // A region has no name while it is drawn. Its size stands alone then.
  const noteAt = label === undefined ? 0 : widthOf(label) + 6
  const width =
    Math.max(note === undefined ? widthOf(label) : noteAt + widthOf(note), widthOf(below)) + 12
  const height = TAG_HEIGHT + (below === undefined ? 0 : LINE_HEIGHT)
  const box = tagBox(mark, points, { width, height }, area, taken)
  if (box === undefined) return
  taken.push(box)
  const { x, y } = box
  context.fillStyle = `${SHADE}e0`
  context.beginPath()
  context.roundRect(x, y, width, height, 6)
  context.fill()
  const line = y + TAG_HEIGHT / 2 + 0.5
  if (label !== undefined) {
    context.fillStyle = COLORS[mark.style]
    context.fillText(label, x + 6, line)
  }
  context.fillStyle = INK
  if (note !== undefined) context.fillText(note, x + 6 + noteAt, line)
  if (below !== undefined) context.fillText(below, x + 6, line + LINE_HEIGHT)
}

/**
 * Draw one mark over the image. `points` are its points on the screen. Give the same list `taken`
 * for all marks of one picture, so that a name does not cover another one.
 */
export function drawMark(
  context: Context,
  mark: ImageMark,
  points: readonly Point[],
  area: Size,
  taken: TagBox[] = [],
): void {
  const [first] = points
  if (first === undefined) return
  context.save()
  outline(context, mark, points)
  // A dark line below the colored one keeps it visible on a light image.
  context.setLineDash([])
  context.strokeStyle = HALO
  context.lineWidth = 4
  context.stroke()
  context.strokeStyle = COLORS[mark.style]
  context.lineWidth = mark.selected || mark.style === 'mismatch' ? 1.75 : 1.25
  context.setLineDash(mark.style === 'mismatch' || mark.style === 'result' ? [6, 4] : [])
  context.stroke()
  context.setLineDash([])
  if (mark.style === 'region') {
    context.fillStyle = mark.selected ? SHADE : COLORS.region
    context.lineWidth = 1.75
    const round = mark.kind === 'line' || mark.kind === 'polygon'
    for (const point of points) handle(context, point, round || points.length === 1)
  }
  tag(context, mark, points, area, taken)
  context.restore()
}

/** The scale bar stands alone in the corner at the bottom right. */
export function drawScaleBar(context: Context, scale: ScaleBarDescriptor, area: Size): void {
  const right = area.width - 14
  const left = Math.max(14, right - scale.screenLength)
  const bottom = area.height - 12
  context.save()
  for (const [color, width] of [
    [HALO, 4],
    [INK, 1.5],
  ] as const) {
    context.strokeStyle = color
    context.lineWidth = width
    context.beginPath()
    context.moveTo(left, bottom - 7)
    context.lineTo(left, bottom)
    context.lineTo(right, bottom)
    context.lineTo(right, bottom - 7)
    context.stroke()
  }
  cornerText(context, scale.label, (left + right) / 2, bottom - 17)
  context.restore()
}

function cornerText(context: Context, text: string, x: number, y: number): void {
  context.font = FONT
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  const width = context.measureText(text).width + 8
  context.fillStyle = 'rgb(3 4 6 / 55%)'
  context.beginPath()
  context.roundRect(x - width / 2, y - 8, width, 16, 4)
  context.fill()
  context.fillStyle = INK
  context.fillText(text, x, y + 0.5)
}

/** The pixel with the frequency zero in a transform that has it in the middle. */
export function zeroFrequency({
  height,
  width,
}: Readonly<{ width: number; height: number }>): Point {
  return { x: Math.floor(width / 2), y: Math.floor(height / 2) }
}

/** A square with the middle of a pixel in its center, such as around a peak. */
export function pixelMark(
  { label, x, y }: Point & Readonly<{ label: string }>,
  index: number,
): ImageMark {
  const [left, right] = [x - 1.5, x + 2.5]
  const [top, bottom] = [y - 1.5, y + 2.5]
  return {
    id: `analysis-annotation-${index}`,
    kind: 'rectangle',
    points: [
      { x: left, y: top },
      { x: right, y: top },
      { x: right, y: bottom },
      { x: left, y: bottom },
    ],
    selected: false,
    style: 'result',
    label,
  }
}
