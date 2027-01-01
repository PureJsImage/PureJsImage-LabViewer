import {
  type AnalysisOverlayTile,
  type DisplayMapping,
  formatCount,
  formatValue,
  type OpenedDatasetDescriptor,
  type PlaneSelection,
  type RenderTile,
} from '@pji-workbench/contracts'
import { displayCalibration, type RoiTool, type ViewportRoi } from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import {
  type Camera,
  calculateScaleBar,
  createImageSpaceAdapter,
  fitCameraToBounds,
  type Point,
  panCamera,
  planVisibleTileRegions,
  resizeCamera,
  type Size,
  sampleViewportPointer,
  screenToWorld,
  type ViewportRenderFrame,
  visibleWorldBounds,
  worldToScreen,
  zoomCameraAtScreenPoint,
} from '@pji-workbench/viewport'
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react'
import { type CitationView, citedMark } from './app/center-slots.js'
import { tileProblem } from './app/open-problem.js'
import { type ReadoutItem, writeReadout } from './app/pointer-readout.js'
import { TILE_SIZE } from './display-range.js'
import {
  type AnalysisDatasetSelection,
  type AnalysisOverlaySelection,
  canRetryTile,
  displayedPlane,
} from './displayed-plane.js'
import {
  drawMark,
  drawScaleBar,
  type ImageMark,
  pixelMark,
  type TagBox,
  zeroFrequency,
} from './image-marks.js'
import { PendingTiles } from './pending-tiles.js'
import {
  corneredRegion,
  cornersNeeded,
  drawnRegion,
  moveRegion,
  moveRegionHandle,
  type RegionGeometry,
  regionHandles,
  regionInTheMiddle,
} from './region-editing.js'
import { measureUxNextPaint } from './ux-instrumentation.js'

export type { AnalysisDatasetSelection, AnalysisOverlaySelection, RoiTool, ViewportRoi }

const PREFETCH_TILES = 1
/** Most images are there before. */
const WAITING_NOTE_MS = 1000
/** Screen pixels between the whole image and the edge of its area. */
const FIT_MARGIN = 12
/** Screen pixels. A shorter movement is a click. */
const DRAG_DISTANCE = 3
/** Screen pixels around a handle that take hold of it. */
const HANDLE_DISTANCE = 9

export interface ScientificViewportApi {
  fit(): void
  oneToOne(): void
  /** Zooms around the middle of the view. */
  zoomBy(factor: number): void
  focus(): void
  exportPng(): Promise<Blob>
}

export interface RegionSize {
  readonly value: string
  readonly detail?: string
}

interface ScientificViewportProps {
  readonly probe?: Point | undefined
  readonly pinnedProbe?: Point | undefined
  readonly onProbe?: ((x: number, y: number) => void) | undefined
  readonly client: ImagingWorkerClient
  readonly opened: OpenedDatasetDescriptor
  readonly selection: PlaneSelection
  readonly component: number
  readonly mapping: DisplayMapping
  readonly onReady: (api: ScientificViewportApi | null) => void
  readonly onTile: (tile: RenderTile, first: boolean) => void
  readonly onRenderSettled?: (settled: boolean) => void
  readonly rois?: readonly ViewportRoi[]
  /** The number behind the name of a region, for example "Mean 663.2". */
  readonly regionNotes?: ReadonlyMap<string, string>
  /** The size of a shape while it is drawn or changed, and the same in pixels. */
  readonly sizeOf?: (geometry: RegionGeometry) => RegionSize | undefined
  readonly selectedRoiId?: string | undefined
  readonly roiTool?: RoiTool
  readonly onCreateRoi?: (geometry: RegionGeometry) => Promise<unknown>
  readonly onUpdateRoi?: (roiId: string, geometry: RegionGeometry) => Promise<unknown>
  readonly onSelectRoi?: (roiId?: string) => void
  readonly onDeleteRoi?: (roiId: string) => void
  readonly analysisOverlay?: AnalysisOverlaySelection | undefined
  readonly analysisDataset?: AnalysisDatasetSelection | undefined
  readonly analysisPoints?: readonly Readonly<{ x: number; y: number; label: string }>[]
  readonly analysisBoundary?: readonly Point[] | undefined
  /** An opened citation. Its place is drawn and is no region. */
  readonly citation?: CitationView | undefined
  /** A place in the units of the file. `at` is in pixels of the image on the screen. */
  readonly placeOf?: ((at: Point) => readonly ReadoutItem[]) | undefined
  /** Gets the place and the value under the pointer. */
  readonly pointerReadout: RefObject<HTMLElement | null>
  readonly zoomReadout: RefObject<HTMLElement | null>
  readonly selectedLabel?: number | undefined
  readonly onSelectLabel?: (label?: number) => void
}

interface CachedTile {
  readonly tile: RenderTile
  readonly canvas: HTMLCanvasElement
}

interface CachedOverlay {
  readonly tile: AnalysisOverlayTile
  readonly canvas: HTMLCanvasElement
}

function imageDataPixels(source: Uint8ClampedArray, copy: boolean): Uint8ClampedArray<ArrayBuffer> {
  if (!copy && source.buffer instanceof ArrayBuffer) {
    return new Uint8ClampedArray(source.buffer, source.byteOffset, source.length)
  }
  const pixels = new Uint8ClampedArray(source.length)
  pixels.set(source)
  return pixels
}

type TilePlace = Pick<RenderTile, 'region' | 'width' | 'height'>

interface ImageFrame extends ViewportRenderFrame {
  readonly overlays: readonly ImageMark[]
  /** A saved picture has the scale bar, but no note about a missing one. */
  readonly forExport: boolean
}

class CanvasScientificRenderer {
  readonly #canvas: HTMLCanvasElement
  #context: CanvasRenderingContext2D
  #viewport: Size = { width: 1, height: 1 }
  /** Pixels of the canvas for one pixel of the page. */
  #ratio = 1
  #tiles = new Map<string, CachedTile>()
  #overlays = new Map<string, CachedOverlay>()
  #selectedLabel: number | undefined
  calibration: { readonly unitsPerPixel: number; readonly unit: string } | undefined

  constructor(canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d')
    if (context === null) throw new Error('The scientific viewport requires a 2D canvas context.')
    this.#canvas = canvas
    this.#context = context
  }

  configure(viewport: Size): void {
    this.#viewport = viewport
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    this.#ratio = ratio
    this.#canvas.width = Math.max(1, Math.round(viewport.width * ratio))
    this.#canvas.height = Math.max(1, Math.round(viewport.height * ratio))
    this.#context = this.#canvas.getContext('2d') ?? this.#context
    this.#context.setTransform(ratio, 0, 0, ratio, 0, 0)
  }

  upload(tile: RenderTile): void {
    const canvas = document.createElement('canvas')
    canvas.width = tile.width
    canvas.height = tile.height
    const context = canvas.getContext('2d')
    if (context === null) throw new Error('Unable to allocate a bounded render tile.')
    const pixels = imageDataPixels(tile.rgba, false)
    context.putImageData(new ImageData(pixels, tile.width, tile.height), 0, 0)
    this.#tiles.set(tile.tileId, { tile, canvas })
  }

  uploadOverlay(tile: AnalysisOverlayTile): void {
    const canvas = document.createElement('canvas')
    canvas.width = tile.width
    canvas.height = tile.height
    const context = canvas.getContext('2d')
    if (context === null) throw new Error('Unable to allocate a bounded overlay tile.')
    const pixels = imageDataPixels(tile.rgba, this.#selectedLabel !== undefined)
    if (this.#selectedLabel !== undefined) {
      for (let index = 0; index < tile.labels.length; index += 1) {
        if (tile.labels[index] !== this.#selectedLabel) continue
        const offset = index * 4
        pixels[offset] = 255
        pixels[offset + 1] = 255
        pixels[offset + 2] = 255
        pixels[offset + 3] = 220
      }
    }
    context.putImageData(new ImageData(pixels, tile.width, tile.height), 0, 0)
    context.save()
    context.strokeStyle = 'rgba(255, 255, 255, 0.95)'
    context.fillStyle = 'rgba(255, 255, 255, 0.98)'
    context.lineWidth = 1.5
    context.font = '600 12px ui-monospace, monospace'
    context.textBaseline = 'bottom'
    for (const annotation of tile.annotations) {
      const x = annotation.x - tile.region.x
      const y = annotation.y - tile.region.y
      if (tile.view === 'numbered') {
        context.fillText(String(annotation.label), x + 4, y - 4)
      } else if (tile.view === 'centroids') {
        context.beginPath()
        context.moveTo(x - 5, y)
        context.lineTo(x + 5, y)
        context.moveTo(x, y - 5)
        context.lineTo(x, y + 5)
        context.stroke()
      } else if (
        tile.view === 'ellipses' &&
        annotation.majorAxis !== undefined &&
        annotation.minorAxis !== undefined
      ) {
        context.beginPath()
        context.ellipse(
          x,
          y,
          Math.max(0.5, annotation.majorAxis / 2),
          Math.max(0.5, annotation.minorAxis / 2),
          annotation.orientationRadians ?? 0,
          0,
          Math.PI * 2,
        )
        context.stroke()
      }
    }
    context.restore()
    this.#overlays.set(tile.tileId, { tile, canvas })
    this.#canvas.dataset['overlayTileCount'] = String(this.#overlays.size)
  }

  selectLabel(label?: number): void {
    if (label === this.#selectedLabel) return
    this.#selectedLabel = label
    for (const { tile } of [...this.#overlays.values()]) this.uploadOverlay(tile)
  }

  get tileCount(): number {
    return this.#tiles.size
  }

  has(tileId: string): boolean {
    return this.#tiles.has(tileId)
  }

  hasOverlay(tileId: string): boolean {
    return this.#overlays.has(tileId)
  }

  retain(tileIds: ReadonlySet<string>): void {
    for (const key of this.#tiles.keys()) {
      if (!tileIds.has(key)) this.#tiles.delete(key)
    }
  }

  retainOverlays(tileIds: ReadonlySet<string>): void {
    for (const key of this.#overlays.keys()) {
      if (!tileIds.has(key)) this.#overlays.delete(key)
    }
    this.#canvas.dataset['overlayTileCount'] = String(this.#overlays.size)
  }

  valueAt(point: Point): number | undefined {
    for (const { tile } of this.#tiles.values()) {
      const { region } = tile
      if (
        point.x < region.x ||
        point.y < region.y ||
        point.x >= region.x + tile.width ||
        point.y >= region.y + tile.height
      ) {
        continue
      }
      const x = Math.floor(point.x - region.x)
      const y = Math.floor(point.y - region.y)
      return tile.values[y * tile.width + x]
    }
    return undefined
  }

  labelAt(point: Point): number | undefined {
    for (const { tile } of this.#overlays.values()) {
      if (
        point.x < tile.region.x ||
        point.y < tile.region.y ||
        point.x >= tile.region.x + tile.width ||
        point.y >= tile.region.y + tile.height
      ) {
        continue
      }
      const x = Math.floor(point.x - tile.region.x)
      const y = Math.floor(point.y - tile.region.y)
      const label = tile.labels[y * tile.width + x]
      return label === 0 ? undefined : label
    }
    return undefined
  }

  /**
   * Tiles end on whole pixels of the screen. Two tiles that share a pixel would let the background
   * through, and it would look like a line in the image.
   */
  #drawTile(canvas: HTMLCanvasElement, tile: TilePlace, frame: ImageFrame): void {
    const { x, y } = tile.region
    const start = worldToScreen({ x, y }, frame.camera, frame.viewport)
    const end = worldToScreen(
      { x: x + tile.width, y: y + tile.height },
      frame.camera,
      frame.viewport,
    )
    const whole = (at: number): number => Math.round(at * this.#ratio) / this.#ratio
    const [left, top] = [whole(start.x), whole(start.y)]
    this.#context.drawImage(canvas, left, top, whole(end.x) - left, whole(end.y) - top)
  }

  render(frame: ImageFrame): void {
    const context = this.#context
    const { width, height } = this.#viewport
    context.clearRect(0, 0, width, height)
    context.fillStyle = '#030406'
    context.fillRect(0, 0, width, height)

    const topLeft = worldToScreen({ x: 0, y: 0 }, frame.camera, frame.viewport)
    const bottomRight = worldToScreen(
      { x: frame.imageBounds.width, y: frame.imageBounds.height },
      frame.camera,
      frame.viewport,
    )
    context.save()
    context.beginPath()
    context.rect(topLeft.x, topLeft.y, bottomRight.x - topLeft.x, bottomRight.y - topLeft.y)
    context.clip()
    for (const descriptor of frame.tiles) {
      const cached = this.#tiles.get(descriptor.id)
      if (cached === undefined) continue
      context.imageSmoothingEnabled = frame.camera.zoom < 1
      this.#drawTile(cached.canvas, cached.tile, frame)
    }
    for (const { tile, canvas } of this.#overlays.values()) {
      context.imageSmoothingEnabled = false
      this.#drawTile(canvas, tile, frame)
    }
    context.restore()
    context.strokeStyle = 'rgb(244 246 252 / 16%)'
    context.lineWidth = 1
    context.strokeRect(topLeft.x, topLeft.y, bottomRight.x - topLeft.x, bottomRight.y - topLeft.y)

    const names: TagBox[] = []
    for (const mark of frame.overlays) {
      const points = mark.points.map((point) => worldToScreen(point, frame.camera, frame.viewport))
      drawMark(context, mark, points, frame.viewport, names)
    }

    // Without a pixel size the bar counts pixels. The line at the bottom says why.
    const calibration = this.calibration ?? { unitsPerPixel: 1, unit: 'px' }
    drawScaleBar(context, calculateScaleBar(frame.camera, calibration), frame.viewport)
  }

  dispose(): void {
    this.#tiles.clear()
    this.#overlays.clear()
    this.#canvas.dataset['overlayTileCount'] = '0'
    this.#context.clearRect(0, 0, this.#viewport.width, this.#viewport.height)
  }
}

function regionMark(
  id: string,
  geometry: RegionGeometry,
  selected: boolean,
  words: Pick<ImageMark, 'below' | 'label' | 'note'> = {},
): ImageMark {
  const kind =
    geometry.kind === 'line-segment' || geometry.kind === 'polyline'
      ? ('line' as const)
      : geometry.kind === 'ellipse'
        ? ('ellipse' as const)
        : geometry.kind === 'polygon'
          ? ('polygon' as const)
          : ('rectangle' as const)
  return {
    id,
    kind,
    points: regionHandles(geometry),
    selected,
    style: 'region',
    ...words,
  }
}

function citedOverlay(cited: NonNullable<ReturnType<typeof citedMark>>): ImageMark {
  const { bounds, confirmed, label, note } = cited
  const { x, y, width, height } = bounds
  return {
    id: 'cited-place',
    kind: 'rectangle',
    points: regionHandles({ kind: 'rectangle', x, y, width, height }),
    selected: true,
    style: confirmed ? 'cited' : 'mismatch',
    label,
    note,
  }
}

export function ScientificViewport({
  probe,
  pinnedProbe,
  onProbe,
  client,
  opened,
  selection,
  component,
  mapping,
  onReady,
  onTile,
  onRenderSettled,
  rois = [],
  regionNotes,
  sizeOf,
  selectedRoiId,
  roiTool = 'select',
  onCreateRoi,
  onUpdateRoi,
  onSelectRoi,
  onDeleteRoi,
  analysisOverlay,
  analysisDataset,
  analysisPoints = [],
  analysisBoundary,
  citation,
  placeOf,
  pointerReadout,
  zoomReadout,
  selectedLabel,
  onSelectLabel,
}: ScientificViewportProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const probeCallback = useRef(onProbe)
  probeCallback.current = onProbe
  // Regions change often. They only redraw the view and must not load the tiles again.
  const regions = useRef({ rois, regionNotes, sizeOf, selectedRoiId, roiTool, onSelectLabel })
  regions.current = { rois, regionNotes, sizeOf, selectedRoiId, roiTool, onSelectLabel }
  const regionActions = useRef({ onCreateRoi, onUpdateRoi, onSelectRoi, onDeleteRoi })
  regionActions.current = { onCreateRoi, onUpdateRoi, onSelectRoi, onDeleteRoi }
  const cancelDrawing = useRef<() => void>(() => undefined)
  const probeMarker = useRef<HTMLSpanElement>(null)
  const pinnedMarker = useRef<HTMLSpanElement>(null)
  const points = useRef({ probe, pinnedProbe })
  const boundary = useRef(analysisBoundary)
  points.current = { probe, pinnedProbe }
  const cited = useRef(citedMark(citation))
  cited.current = citedMark(citation)
  const lastView = useRef<{ key: string; viewport: Size; camera: Camera } | undefined>(undefined)
  const rendererRef = useRef<CanvasScientificRenderer | null>(null)
  const redrawRef = useRef<(() => void) | null>(null)
  const selectedLabelRef = useRef(selectedLabel)
  selectedLabelRef.current = selectedLabel
  const mappingRef = useRef(mapping)
  mappingRef.current = mapping
  const scheduleTilesRef = useRef<() => void>(() => undefined)
  const problemRef = useRef<HTMLParagraphElement>(null)
  const waitingRef = useRef<HTMLParagraphElement>(null)
  const pointerAt = useRef<Point | undefined>(undefined)
  const placeOfRef = useRef(placeOf)
  placeOfRef.current = placeOf

  // The effect below runs after the first frame. Until then the image must not count as drawn.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each of these asks for a new drawing.
  useLayoutEffect(() => {
    onRenderSettled?.(false)
  }, [analysisDataset, analysisOverlay, component, onRenderSettled, opened, selection])

  useEffect(() => {
    const canvas = canvasRef.current
    if (canvas === null) return
    const plane = displayedPlane(client, opened, selection, analysisDataset)
    const { bounds } = plane
    const viewKey = JSON.stringify([
      opened.handleId,
      plane.dataset.id,
      plane.selection.displayAxes,
      plane.selection.resolutionLevel,
      bounds,
    ])
    const adapter = createImageSpaceAdapter(bounds)
    const [horizontalAxis, verticalAxis] = plane.selection.displayAxes.map((axisId) =>
      plane.dataset.axes.find(({ id }) => id === axisId),
    )
    const calibration = displayCalibration(horizontalAxis, verticalAxis)
    const renderer = new CanvasScientificRenderer(canvas)
    renderer.selectLabel(selectedLabelRef.current)
    rendererRef.current = renderer
    if (calibration)
      renderer.calibration = { unitsPerPixel: calibration.stepX, unit: calibration.unit }
    // The browser tells the size after the first frame. Until then there is no zoom to show.
    let hasSize = false
    let viewport: Size = { width: 1, height: 1 }
    let camera: Camera = {
      center: { x: bounds.width / 2, y: bounds.height / 2 },
      zoom: 1,
    }
    let frameRequest = 0
    let firstTile = true
    let rescheduleTimer = 0
    let waitingTimer: number | undefined
    let retryWhenIdle = false
    let panning = false
    let spacePressed = false
    let previousPointer: Point = { x: 0, y: 0 }
    const pending = new PendingTiles()
    let requiredTileIds: ReadonlySet<string> = new Set()
    // What a person sees: tiles and result overlays without the ones loaded ahead of a movement.
    let visibleIds: ReadonlySet<string> = new Set()
    const failedIds = new Set<string>()
    let exportsWaiting: { resolve: () => void; reject: (reason: Error) => void }[] = []

    // A region that is being drawn or changed. It is saved once, when the change is finished.
    let draft: { readonly roiId?: string; readonly geometry: RegionGeometry } | undefined
    let nudged: { readonly roiId: string; readonly geometry: RegionGeometry } | undefined
    let corners: readonly Point[] = []
    let press:
      | {
          readonly screen: Point
          readonly world: Point
          readonly handle?: { readonly roi: ViewportRoi; readonly index: number }
        }
      | undefined

    const frequencyWorkspace =
      analysisDataset?.output === 'magnitude' || analysisDataset?.output === 'power'
    const annotations = [
      ...(frequencyWorkspace ? [{ ...zeroFrequency(bounds), label: 'Beam center' }] : []),
      ...analysisPoints,
    ]
    canvas.dataset['analysisAnnotationCount'] = String(annotations.length)
    const sizeWords = (geometry: RegionGeometry): Pick<ImageMark, 'below' | 'note'> => {
      const size = regions.current.sizeOf?.(geometry)
      if (size === undefined) return {}
      return { note: size.value, ...(size.detail === undefined ? {} : { below: size.detail }) }
    }
    const frame = (forExport = false): ImageFrame => ({
      forExport,
      camera,
      viewport,
      imageBounds: bounds,
      tiles: [...requiredTileIds].map((id) => ({
        id,
        bounds: { x: 0, y: 0, width: 1, height: 1 },
        opacity: 1,
      })),
      overlays: [
        ...(boundary.current
          ? [
              {
                id: 'analysis-boundary',
                kind: 'polygon' as const,
                points: boundary.current,
                selected: false,
                style: 'result' as const,
                label: 'EDS region',
              },
            ]
          : []),
        ...(analysisDataset === undefined
          ? regions.current.rois.map((roi) => {
              const label = roi.name ?? roi.id
              if (draft?.roiId === roi.id)
                return regionMark(roi.id, draft.geometry, true, {
                  label,
                  ...sizeWords(draft.geometry),
                })
              const note = regions.current.regionNotes?.get(roi.id)
              return regionMark(roi.id, roi.geometry, roi.id === regions.current.selectedRoiId, {
                label,
                ...(note === undefined ? {} : { note }),
              })
            })
          : []),
        ...(draft !== undefined && draft.roiId === undefined
          ? [regionMark('drawing', draft.geometry, true, sizeWords(draft.geometry))]
          : []),
        ...annotations.map(pixelMark),
        ...(cited.current === undefined || analysisDataset !== undefined
          ? []
          : [citedOverlay(cited.current)]),
      ],
    })
    const placeMarker = (marker: HTMLSpanElement | null, point: Point | undefined) => {
      if (!marker || !point) return
      const at = worldToScreen({ x: point.x + 0.5, y: point.y + 0.5 }, camera, viewport)
      marker.style.transform = `translate(${at.x}px,${at.y}px) translate(-50%, -50%)`
    }
    const valueUnit = plane.dataset.components[component]?.unit
    /** What the line at the bottom says about a place. Nothing outside of the image. */
    const readout = (world: Point): readonly ReadoutItem[] => {
      if (world.x < 0 || world.y < 0 || world.x >= bounds.width || world.y >= bounds.height)
        return []
      const items: ReadoutItem[] = []
      items.push(...(placeOfRef.current?.(world) ?? []))
      items.push(['Pixel', `${Math.floor(world.x)}, ${Math.floor(world.y)}`])
      for (const { axisId, index } of plane.selection.fixedIndices) {
        const axis = plane.dataset.axes.find(({ id }) => id === axisId)
        if (axis === undefined || axis.length < 2) continue
        const name = plane.selection.fixedIndices.length === 1 ? 'Plane' : (axis.name ?? axis.id)
        items.push([name, `${formatCount(index + 1)} of ${formatCount(axis.length)}`])
      }
      const value = renderer.valueAt(world)
      if (value !== undefined) items.push(['Value', formatValue(value, valueUnit)])
      // The numbers of a region come from the full image, so they can differ from these.
      if (plane.selection.resolutionLevel > 0)
        items.push(['from', 'a smaller version of the image'])
      return items
    }
    // The pointer can rest while the view or the plane below it changes.
    const showPointer = (): void => {
      const point = pointerAt.current
      writeReadout(
        pointerReadout.current,
        point === undefined ? [] : readout(screenToWorld(point, camera, viewport)),
      )
    }
    const draw = (): void => {
      cancelAnimationFrame(frameRequest)
      frameRequest = requestAnimationFrame(() => {
        if (!hasSize) return
        renderer.render(frame())
        showPointer()
        placeMarker(probeMarker.current, points.current.probe)
        placeMarker(pinnedMarker.current, points.current.pinnedProbe)
        canvas.dataset['cameraCenterX'] = String(camera.center.x)
        canvas.dataset['cameraCenterY'] = String(camera.center.y)
        canvas.dataset['cameraZoom'] = String(camera.zoom)
        if (zoomReadout.current !== null)
          zoomReadout.current.textContent = `${Math.round(camera.zoom * 100)}\u00a0%`
        window.__PJI_WORKBENCH_METRICS__.viewportFrames += 1
        if (!isComplete()) return
        noteWaiting(false)
        onRenderSettled?.(true)
        for (const { resolve } of exportsWaiting) resolve()
        exportsWaiting = []
      })
    }
    redrawRef.current = draw
    const isComplete = (): boolean =>
      visibleIds.size > 0 &&
      [...visibleIds].every(
        (id) => renderer.has(id) || renderer.hasOverlay(id) || failedIds.has(id),
      )

    // A large file can take many seconds. Without a word its black image looks like a failure.
    const noteWaiting = (isWaiting: boolean): void => {
      if (!isWaiting) {
        window.clearTimeout(waitingTimer)
        waitingTimer = undefined
        if (waitingRef.current !== null) waitingRef.current.textContent = ''
        return
      }
      waitingTimer ??= window.setTimeout(() => {
        if (waitingRef.current !== null) waitingRef.current.textContent = 'Drawing the image…'
      }, WAITING_NOTE_MS)
    }

    const finishRequest = (id: string, signal: AbortSignal): void => {
      pending.finish(id, signal)
      if (!retryWhenIdle || !pending.idle || scheduleTilesRef.current !== scheduleTiles) return
      retryWhenIdle = false
      window.clearTimeout(rescheduleTimer)
      rescheduleTimer = window.setTimeout(() => {
        if (scheduleTilesRef.current === scheduleTiles) scheduleTiles()
      }, 0)
    }

    const reportFailure = (
      id: string,
      signal: AbortSignal,
      error: unknown,
      what: 'image' | 'result' = 'image',
    ): void => {
      if (signal.aborted) return
      if (canRetryTile(error)) {
        retryWhenIdle = true
        return
      }
      failedIds.add(id)
      if (problemRef.current !== null)
        problemRef.current.textContent = tileProblem(error, renderer.tileCount, what)
      draw()
    }

    const scheduleTiles = (): void => {
      onRenderSettled?.(false)
      const currentMapping = mappingRef.current
      // Tiles without one common range would each get their own contrast. Wait until it is known.
      const rangeMissing =
        currentMapping.range === 'auto' &&
        currentMapping.omeZarrChannels === undefined &&
        (currentMapping.minimum === undefined || currentMapping.maximum === undefined)
      const candidates = rangeMissing
        ? []
        : planVisibleTileRegions(
            adapter.pixelBounds(),
            visibleWorldBounds(camera, viewport, adapter),
            TILE_SIZE,
            PREFETCH_TILES,
          )
      const required = new Set<string>()
      const requiredOverlays = new Set<string>()
      const visible = new Set<string>()
      for (const candidate of candidates) {
        const region = {
          x: candidate.x,
          y: candidate.y,
          width: candidate.width,
          height: candidate.height,
        }
        const mappingKey = `${currentMapping.range}:${currentMapping.minimum}:${currentMapping.maximum}`
        const tileId = `${opened.generation}:${analysisDataset?.resultHandleId ?? 'source'}:${plane.selection.displayAxes.join('-')}:${plane.selection.resolutionLevel}:${component}:${mappingKey}:${candidate.column}:${candidate.row}`
        required.add(tileId)
        if (candidate.priority === 'visible') visible.add(tileId)
        const signal = renderer.has(tileId) ? undefined : pending.start(tileId)
        if (signal) {
          failedIds.delete(tileId)
          void plane
            .requestTile(
              { tileId, component, mapping: currentMapping, region, priority: candidate.priority },
              signal,
            )
            .then((tile) => {
              if (signal.aborted) return
              renderer.upload(tile)
              canvas.dataset['tileCount'] = String(renderer.tileCount)
              if (problemRef.current !== null && failedIds.size === 0)
                problemRef.current.textContent = ''
              onTile(tile, firstTile)
              firstTile = false
              draw()
            })
            .catch((error: unknown) => reportFailure(tileId, signal, error))
            .finally(() => finishRequest(tileId, signal))
        }

        if (analysisOverlay !== undefined) {
          const overlayTileId = `overlay:${analysisOverlay.resultHandleId}:${analysisOverlay.output}:${analysisOverlay.view ?? 'labels'}:${analysisOverlay.tableOutput ?? 'none'}:${candidate.column}:${candidate.row}`
          requiredOverlays.add(overlayTileId)
          if (candidate.priority === 'visible') visible.add(overlayTileId)
          const overlaySignal = renderer.hasOverlay(overlayTileId)
            ? undefined
            : pending.start(overlayTileId)
          if (overlaySignal) {
            failedIds.delete(overlayTileId)
            void client
              .requestAnalysisOverlay(
                {
                  tileId: overlayTileId,
                  datasetHandleId: opened.handleId,
                  generation: opened.generation,
                  resultHandleId: analysisOverlay.resultHandleId,
                  output: analysisOverlay.output,
                  view: analysisOverlay.view ?? 'labels',
                  ...(analysisOverlay.tableOutput === undefined
                    ? {}
                    : { tableOutput: analysisOverlay.tableOutput }),
                  selection,
                  component: 0,
                  region,
                },
                overlaySignal,
              )
              .then((tile) => {
                if (overlaySignal.aborted) return
                renderer.uploadOverlay(tile)
                draw()
              })
              .catch((error: unknown) =>
                reportFailure(overlayTileId, overlaySignal, error, 'result'),
              )
              .finally(() => finishRequest(overlayTileId, overlaySignal))
          }
        }
      }
      pending.retain(required, requiredOverlays)
      requiredTileIds = required
      visibleIds = visible
      renderer.retain(required)
      renderer.retainOverlays(requiredOverlays)
      noteWaiting(rangeMissing || (visible.size > 0 && !isComplete()))
      draw()
    }
    scheduleTilesRef.current = scheduleTiles

    const fit = (): void => {
      camera = fitCameraToBounds(bounds, viewport, FIT_MARGIN)
      scheduleTiles()
    }
    const oneToOne = (): void => {
      camera = resizeCamera({ center: camera.center, zoom: 1 }, viewport, viewport, bounds)
      scheduleTiles()
    }
    const zoomBy = (factor: number): void => {
      const middle = { x: viewport.width / 2, y: viewport.height / 2 }
      camera = zoomCameraAtScreenPoint(camera, middle, factor, viewport, bounds)
      scheduleTiles()
    }
    const focus = (): void => canvas.focus({ preventScroll: true })
    const exportPng = async (): Promise<Blob> => {
      if (!isComplete())
        await new Promise<void>((resolve, reject) => exportsWaiting.push({ resolve, reject }))
      if ([...visibleIds].some((id) => failedIds.has(id)))
        throw new Error('A part of the image could not be read. The picture was not saved.')
      renderer.render(frame(true))
      return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
          if (blob === null) reject(new Error('The rendered viewport could not be encoded as PNG.'))
          else resolve(blob)
        }, 'image/png')
      })
    }
    const resizeObserver = new ResizeObserver(([entry]) => {
      if (entry === undefined) return
      const previous = viewport
      hasSize = true
      viewport = {
        width: Math.max(1, entry.contentRect.width),
        height: Math.max(1, entry.contentRect.height),
      }
      renderer.configure(viewport)
      const saved = lastView.current
      const restore = previous.width <= 1 && previous.height <= 1
      const before = restore && saved?.key === viewKey ? saved : { camera, viewport: previous }
      const fit = fitCameraToBounds(bounds, before.viewport, FIT_MARGIN)
      const wasFitted =
        before.camera.zoom === fit.zoom &&
        before.camera.center.x === fit.center.x &&
        before.camera.center.y === fit.center.y
      camera =
        (restore && saved?.key !== viewKey) || wasFitted
          ? fitCameraToBounds(bounds, viewport, FIT_MARGIN)
          : resizeCamera(before.camera, before.viewport, viewport, bounds)
      scheduleTiles()
      // A new size empties the canvas, and the page is drawn before the next frame.
      renderer.render(frame())
    })
    resizeObserver.observe(canvas)

    const pointerPosition = (event: Pick<MouseEvent, 'clientX' | 'clientY'>): Point => {
      const canvasBounds = canvas.getBoundingClientRect()
      return { x: event.clientX - canvasBounds.left, y: event.clientY - canvasBounds.top }
    }
    const saveDraft = (geometry: RegionGeometry, roiId?: string): void => {
      corners = []
      const saving = { geometry, ...(roiId === undefined ? {} : { roiId }) }
      draft = saving
      draw()
      const { onCreateRoi: create, onUpdateRoi: update } = regionActions.current
      void Promise.resolve(
        roiId === undefined ? create?.(geometry) : update?.(roiId, geometry),
      ).finally(() => {
        if (draft !== saving) return
        draft = undefined
        draw()
      })
    }
    const stopDrawing = (): void => {
      press = undefined
      corners = []
      draft = undefined
      draw()
    }
    cancelDrawing.current = stopDrawing
    const screenDistance = (a: Point, b: Point): number => {
      const from = worldToScreen(a, camera, viewport)
      const to = worldToScreen(b, camera, viewport)
      return Math.hypot(to.x - from.x, to.y - from.y)
    }
    const finishCorners = (): void => {
      const tool = regions.current.roiTool
      if (corners.length >= cornersNeeded(tool)) saveDraft(corneredRegion(tool, corners, bounds))
    }
    const addCorner = (corner: Point): void => {
      const tool = regions.current.roiTool
      const [first] = corners
      const last = corners.at(-1)
      // A double click, or a click on the first corner, closes the region.
      if (last !== undefined && screenDistance(last, corner) < DRAG_DISTANCE) finishCorners()
      else if (
        tool === 'polygon' &&
        first !== undefined &&
        corners.length >= cornersNeeded(tool) &&
        screenDistance(first, corner) <= HANDLE_DISTANCE
      )
        finishCorners()
      else {
        corners = [...corners, corner]
        draft = { geometry: corneredRegion(tool, corners, bounds) }
        draw()
      }
    }
    /** The part of the image that is on the screen. */
    const shownPart = () => {
      const part = visibleWorldBounds(camera, viewport, adapter)
      const x = Math.max(0, part.x)
      const y = Math.max(0, part.y)
      return {
        x,
        y,
        width: Math.min(bounds.width, part.x + part.width) - x,
        height: Math.min(bounds.height, part.y + part.height) - y,
      }
    }
    const findHandle = (screen: Point): { roi: ViewportRoi; index: number } | undefined => {
      if (analysisDataset !== undefined) return undefined
      const { rois: shown, selectedRoiId: selected } = regions.current
      // The handles of the selected region come first. Then the region on top.
      const ordered = [
        ...shown.filter(({ id }) => id === selected),
        ...shown.filter(({ id }) => id !== selected).toReversed(),
      ]
      for (const roi of ordered) {
        const distances = regionHandles(roi.geometry).map((point) => {
          const at = worldToScreen(point, camera, viewport)
          return Math.hypot(at.x - screen.x, at.y - screen.y)
        })
        const nearest = Math.min(...distances)
        if (nearest <= HANDLE_DISTANCE) return { roi, index: distances.indexOf(nearest) }
      }
      return undefined
    }
    /** The region as it is when the pointer is released at `screen`. */
    const draggedRegion = (screen: Point): RegionGeometry | undefined => {
      if (press === undefined) return undefined
      if (Math.hypot(screen.x - press.screen.x, screen.y - press.screen.y) < DRAG_DISTANCE)
        return undefined
      const world = screenToWorld(screen, camera, viewport)
      if (press.handle === undefined)
        return drawnRegion(regions.current.roiTool, press.world, world, bounds)
      const { roi, index } = press.handle
      const from = regionHandles(roi.geometry)[index]
      if (from === undefined) return undefined
      return moveRegionHandle(
        roi.geometry,
        index,
        { x: from.x + world.x - press.world.x, y: from.y + world.y - press.world.y },
        bounds,
      )
    }
    const handlePointerDown = (event: PointerEvent): void => {
      const screen = pointerPosition(event)
      const world = screenToWorld(screen, camera, viewport)
      canvas.focus({ preventScroll: true })
      if (event.button === 0 && !spacePressed) {
        const drawing = regions.current.roiTool !== 'select'
        const handle = drawing ? undefined : findHandle(screen)
        if (drawing || handle !== undefined) {
          event.preventDefault()
          press = { screen, world, ...(handle === undefined ? {} : { handle }) }
          canvas.setPointerCapture(event.pointerId)
          return
        }
        if (world.x >= 0 && world.x < bounds.width && world.y >= 0 && world.y < bounds.height)
          probeCallback.current?.(Math.floor(world.x), Math.floor(world.y))
        const label = renderer.labelAt(world)
        canvas.dataset['lastHitLabel'] = String(label ?? 0)
        canvas.dataset['lastHitX'] = String(world.x)
        canvas.dataset['lastHitY'] = String(world.y)
        regions.current.onSelectLabel?.(label)
        draw()
        return
      }
      if (event.button !== 1 && !(event.button === 0 && spacePressed)) return
      event.preventDefault()
      panning = true
      previousPointer = screen
      canvas.setPointerCapture(event.pointerId)
      canvas.setAttribute('data-panning', 'true')
    }
    const handlePointerLeave = (): void => {
      pointerAt.current = undefined
      showPointer()
    }
    const handlePointerMove = (event: PointerEvent): void => {
      const point = pointerPosition(event)
      const { world } = sampleViewportPointer(point, camera, viewport, adapter)
      pointerAt.current = point
      showPointer()
      if (panning) {
        measureUxNextPaint('viewport.pan')
        camera = panCamera(
          camera,
          { x: point.x - previousPointer.x, y: point.y - previousPointer.y },
          viewport,
          bounds,
        )
        previousPointer = point
        scheduleTiles()
        return
      }
      const dragged = draggedRegion(point)
      if (dragged !== undefined) {
        const roiId = press?.handle?.roi.id
        draft = { geometry: dragged, ...(roiId === undefined ? {} : { roiId }) }
        draw()
      } else if (corners.length > 0) {
        draft = {
          geometry: corneredRegion(regions.current.roiTool, [...corners, world], bounds),
        }
        draw()
      }
    }
    const handlePointerUp = (event: PointerEvent): void => {
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
      if (panning) {
        panning = false
        canvas.setAttribute('data-panning', 'false')
        return
      }
      if (press === undefined) return
      const { handle } = press
      const screen = pointerPosition(event)
      const world = screenToWorld(screen, camera, viewport)
      const dragged = draggedRegion(screen)
      const tool = regions.current.roiTool
      press = undefined
      if (handle !== undefined) {
        if (dragged === undefined) regionActions.current.onSelectRoi?.(handle.roi.id)
        else saveDraft(dragged, handle.roi.id)
      } else if (tool === 'polygon' || tool === 'polyline') addCorner(world)
      else {
        const geometry = tool === 'point' ? drawnRegion(tool, world, world, bounds) : dragged
        if (geometry === undefined) stopDrawing()
        else saveDraft(geometry)
      }
    }
    const handlePointerCancel = (): void => {
      panning = false
      canvas.setAttribute('data-panning', 'false')
      press = undefined
      draft = undefined
      draw()
    }
    const handleWheel = (event: WheelEvent): void => {
      event.preventDefault()
      measureUxNextPaint('viewport.zoom')
      camera = zoomCameraAtScreenPoint(
        camera,
        pointerPosition(event),
        Math.exp(-event.deltaY * 0.0012),
        viewport,
        bounds,
      )
      scheduleTiles()
    }
    // Space also works right after opening, when nothing has the focus yet.
    const handleSpace = (event: KeyboardEvent): void => {
      if (event.code === 'Space' && (event.target === canvas || event.target === document.body))
        spacePressed = true
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      const { rois, roiTool, selectedRoiId } = regions.current
      if (event.key === 'Escape') {
        stopDrawing()
        return
      }
      if (event.key === 'Enter') {
        if (corners.length > 0) finishCorners()
        else if (roiTool !== 'select' && press === undefined) {
          const geometry = regionInTheMiddle(roiTool, shownPart(), bounds)
          if (geometry !== undefined) saveDraft(geometry)
        }
        return
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        if (corners.length > 0) {
          corners = corners.slice(0, -1)
          draft =
            corners.length === 0
              ? undefined
              : { geometry: corneredRegion(roiTool, corners, bounds) }
          draw()
        } else if (
          press === undefined &&
          selectedRoiId !== undefined &&
          rois.some(({ id }) => id === selectedRoiId)
        )
          regionActions.current.onDeleteRoi?.(selectedRoiId)
        return
      }
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
      event.preventDefault()
      const dx = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
      const dy = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
      const selected = rois.find(({ id }) => id === selectedRoiId)
      if (event.shiftKey && selected !== undefined && points.current.probe === undefined) {
        if (press !== undefined) return
        const from = [nudged, draft].find((step) => step?.roiId === selected.id) ?? selected
        nudged = {
          geometry: moveRegion(from.geometry, { x: dx, y: dy }, bounds),
          roiId: selected.id,
        }
        draft = nudged
        draw()
        return
      }
      if (event.shiftKey && probeCallback.current && roiTool === 'select') {
        const current = points.current.probe ?? {
          x: Math.floor(camera.center.x),
          y: Math.floor(camera.center.y),
        }
        const x = Math.max(0, Math.min(bounds.width - 1, current.x + dx))
        const y = Math.max(0, Math.min(bounds.height - 1, current.y + dy))
        if (!points.current.probe || x !== current.x || y !== current.y) probeCallback.current(x, y)
        return
      }
      measureUxNextPaint('viewport.pan')
      camera = panCamera(camera, { x: dx * 30, y: dy * 30 }, viewport, bounds)
      scheduleTiles()
    }
    // All steps until Shift is let go are one change of the region.
    const saveNudged = (): void => {
      if (nudged === undefined) return
      const { geometry, roiId } = nudged
      nudged = undefined
      saveDraft(geometry, roiId)
    }
    const handleKeyUp = (event: KeyboardEvent): void => {
      if (event.code === 'Space') spacePressed = false
      if (event.key === 'Shift') saveNudged()
    }

    canvas.addEventListener('pointerdown', handlePointerDown)
    canvas.addEventListener('pointermove', handlePointerMove)
    canvas.addEventListener('pointerup', handlePointerUp)
    canvas.addEventListener('pointercancel', handlePointerCancel)
    canvas.addEventListener('pointerleave', handlePointerLeave)
    canvas.addEventListener('wheel', handleWheel, { passive: false })
    canvas.addEventListener('keydown', handleKeyDown)
    canvas.addEventListener('blur', saveNudged)
    window.addEventListener('keydown', handleSpace)
    window.addEventListener('keyup', handleKeyUp)
    onReady({ exportPng, fit, focus, oneToOne, zoomBy })

    return () => {
      if (viewport.width > 1 && viewport.height > 1)
        lastView.current = { key: viewKey, viewport, camera }
      scheduleTilesRef.current = () => undefined
      cancelDrawing.current = () => undefined
      for (const { reject } of exportsWaiting)
        reject(new Error('The image changed before the picture was ready. Save it again.'))
      window.clearTimeout(rescheduleTimer)
      noteWaiting(false)
      onReady(null)
      onRenderSettled?.(false)
      // Another image must not keep the numbers of this one.
      writeReadout(pointerReadout.current, [])
      pending.clear()
      cancelAnimationFrame(frameRequest)
      resizeObserver.disconnect()
      canvas.removeEventListener('pointerdown', handlePointerDown)
      canvas.removeEventListener('pointermove', handlePointerMove)
      canvas.removeEventListener('pointerup', handlePointerUp)
      canvas.removeEventListener('pointercancel', handlePointerCancel)
      canvas.removeEventListener('pointerleave', handlePointerLeave)
      canvas.removeEventListener('wheel', handleWheel)
      canvas.removeEventListener('keydown', handleKeyDown)
      canvas.removeEventListener('blur', saveNudged)
      window.removeEventListener('keydown', handleSpace)
      window.removeEventListener('keyup', handleKeyUp)
      if (rendererRef.current === renderer) rendererRef.current = null
      if (redrawRef.current === draw) redrawRef.current = null
      renderer.dispose()
    }
  }, [
    analysisOverlay,
    analysisDataset,
    analysisPoints,
    client,
    component,
    onReady,
    onRenderSettled,
    onTile,
    opened,
    pointerReadout,
    selection,
    zoomReadout,
  ])

  // biome-ignore lint/correctness/useExhaustiveDependencies: these values are drawn from a ref.
  useEffect(() => {
    redrawRef.current?.()
  }, [citation, regionNotes, rois, selectedRoiId])
  // biome-ignore lint/correctness/useExhaustiveDependencies: another tool ends the open drawing.
  useEffect(() => {
    cancelDrawing.current()
  }, [roiTool])

  useEffect(() => {
    if (analysisBoundary === boundary.current) return
    boundary.current = analysisBoundary
    redrawRef.current?.()
  }, [analysisBoundary])
  useEffect(() => {
    if (probe || pinnedProbe) redrawRef.current?.()
  }, [probe, pinnedProbe])
  useEffect(() => {
    rendererRef.current?.selectLabel(selectedLabel)
    redrawRef.current?.()
  }, [selectedLabel])

  const mappingKey = `${mapping.range}:${mapping.minimum ?? 'pending'}:${mapping.maximum ?? 'pending'}`
  // biome-ignore lint/correctness/useExhaustiveDependencies: mappingKey is the refetch signal; the effect only calls the latest scheduler.
  useEffect(() => {
    scheduleTilesRef.current()
  }, [mappingKey])

  return (
    <div className="mock-viewport scientific-viewport">
      <canvas
        aria-label={`Scientific image viewport for ${opened.dataset.name ?? opened.dataset.id}`}
        aria-keyshortcuts={
          onProbe ? 'Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown' : undefined
        }
        data-analysis-overlay={analysisOverlay?.output ?? 'none'}
        data-analysis-overlay-view={analysisOverlay?.view ?? 'labels'}
        data-panning="false"
        ref={canvasRef}
        role="img"
        tabIndex={0}
      />
      {pinnedProbe ? (
        <span className="probe-marker probe-marker--pinned" aria-hidden="true" ref={pinnedMarker} />
      ) : null}
      {probe ? <span className="probe-marker" aria-hidden="true" ref={probeMarker} /> : null}
      <p
        className="viewport-problem"
        data-testid="viewport-problem"
        ref={problemRef}
        role="status"
      />
      <p className="viewport-problem viewport-waiting" ref={waitingRef} role="status" />
    </div>
  )
}
