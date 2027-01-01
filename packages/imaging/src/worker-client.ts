import {
  type AnalysisCatalog,
  type AnalysisDatasetTileRequest,
  type AnalysisDryRunResponse,
  type AnalysisExecutionResponse,
  type AnalysisGraphRequest,
  type AnalysisNormalizeRequest,
  type AnalysisOverlayTile,
  type AnalysisOverlayTileRequest,
  type AnalysisParameterNormalization,
  type AnalysisReleaseRequest,
  type AnalysisRoiNormalization,
  type AnalysisSeriesExport,
  type AnalysisSeriesExportRequest,
  type AnalysisTablePage,
  type AnalysisTablePageRequest,
  type DatasetHandleId,
  type DerivedDisplayTile,
  type DerivedDisplayTileRequest,
  type DerivedRasterDryRunReport,
  type DerivedRasterDryRunRequest,
  type DerivedRasterLineProfileRequest,
  type DerivedRasterLineProfileResponse,
  type DerivedRasterReleaseRequest,
  type DerivedRasterStatisticsRequest,
  type DerivedRasterStatisticsResponse,
  type DisplayStatistics,
  type DisplayStatisticsRequest,
  type DisplayTile,
  type DisplayTileRequest,
  type DocumentId,
  type InventoryGroup,
  type InventoryReview,
  type OpenedDatasetDescriptor,
  type OpenedSourceDescriptor,
  type PlaneSelection,
  type RasterPointSample,
  type RasterPointSampleRequest,
  type RegisteredMeasurementRequest,
  type RegisteredMeasurementResponse,
  type RenderTile,
  type RenderTileRequest,
  RPC_SCHEMA_VERSION,
  SERIES_PAGE_SIZE,
  type SeriesPreview,
  type SeriesReadRequest,
  type SourceId,
  type StructuredRpcError,
  type WorkerDiagnostics,
  type WorkerRequest,
  type WorkerResponse,
} from '@pji-workbench/contracts'
import { type LocalReaderSelection, matchingDataset } from './local-files.js'
import {
  isOpenProgressMessage,
  type OpenProgress,
  type OpenProgressMessage,
} from './open-progress.js'
import { RequestSlots } from './request-slots.js'

export class ImagingRpcError extends Error {
  readonly detail: StructuredRpcError

  constructor(detail: StructuredRpcError) {
    super(detail.message)
    this.name = 'ImagingRpcError'
    this.detail = detail
  }
}

export function isStaleIdError(error: unknown): boolean {
  if (error instanceof ImagingRpcError) return error.detail.code === 'STALE_ID'
  if (typeof error === 'object' && error !== null && 'detail' in error) {
    const detail = (error as { readonly detail?: { readonly code?: unknown } }).detail
    if (detail?.code === 'STALE_ID') return true
  }
  return error instanceof Error && /^Unknown or stale /u.test(error.message)
}

/** What every call says after an error that nothing in the Worker caught. */
export class ImagingWorkerStoppedError extends Error {
  constructor(reason: string) {
    super(`The imaging Worker stopped. ${reason}`.trim())
    this.name = 'ImagingWorkerStoppedError'
  }
}

/** Requests that need nothing from before. They start a stopped Worker again. */
const startsAgain = (kind: WorkerRequest['kind']): boolean =>
  kind.startsWith('source.open-') || kind === 'source.review-inventory'

/** Enough to keep the Worker busy. With more of them the next file waits behind them. */
const TILE_SLOTS = 6

type CrashListener = (error: Error) => void
type SuccessfulResponse = Extract<WorkerResponse, { ok: true }>
type ResponseKind = SuccessfulResponse['kind']
type ResponsePayload<Kind extends ResponseKind> =
  Extract<SuccessfulResponse, { kind: Kind }> extends { payload: infer Payload } ? Payload : never

export interface ImagingWorkerClientOptions {
  // Each app supplies its own Worker entry. A fallback here bundles a second copy of every reader.
  readonly workerFactory: () => Worker
  /** Science keeps one live source. Atlas retains independent sources. */
  readonly sourcePolicy?: 'replace-one' | 'retain'
}

export class NoImagePlaneError extends Error {
  constructor(
    readonly preview: SeriesPreview,
    /** What the file holds. It is closed already. */
    readonly source: OpenedSourceDescriptor,
  ) {
    super('This source contains a one-dimensional series without an image plane.')
  }
}

interface OpenDocument {
  readonly sourceId: SourceId
  readonly documentId: DocumentId
  readonly generation: number
  /** One of its datasets was opened. */
  shown?: true
}

/** The Worker reads only parts of a file from the network. This reads all of it. */
async function download(url: string, name: string, signal?: AbortSignal): Promise<File> {
  const response = await fetch(url, signal ? { signal } : {})
  if (!response.ok) throw new Error(`The file could not be loaded (${response.status}).`)
  return new File([await response.blob()], name)
}

export class ImagingWorkerClient {
  #worker: Worker
  readonly #workerFactory: () => Worker
  readonly #sourcePolicy: 'replace-one' | 'retain'
  /** The document on the screen, for `replace-one`. */
  #retained: OpenDocument | undefined
  /** An open document without an open dataset. It replaces `#retained` when a dataset opens. */
  #candidate: OpenDocument | undefined
  #pending = new Map<
    string,
    {
      readonly resolve: (response: WorkerResponse) => void
      readonly reject: (error: Error) => void
    }
  >()
  /** Open sources that are one file. A source has no entry when it is made or has several files. */
  readonly #files = new WeakMap<OpenedSourceDescriptor, (signal?: AbortSignal) => Promise<File>>()
  #nextRequest = 1
  /** Set from an uncaught error to the next start. */
  #stopped: ImagingWorkerStoppedError | undefined
  #crashListeners = new Set<CrashListener>()
  readonly #progressListeners = new Set<(progress: OpenProgress) => void>()
  readonly #tiles = new RequestSlots(TILE_SLOTS)

  constructor(workerFactoryOrOptions: (() => Worker) | ImagingWorkerClientOptions) {
    const options =
      typeof workerFactoryOrOptions === 'function'
        ? { workerFactory: workerFactoryOrOptions }
        : workerFactoryOrOptions
    this.#workerFactory = options.workerFactory
    this.#sourcePolicy = options.sourcePolicy ?? 'retain'
    this.#worker = this.#workerFactory()
    this.#bindWorker()
  }

  /** The Worker ended by itself. All handles are gone, and the next file gets a new Worker. */
  get hasStopped(): boolean {
    return this.#stopped !== undefined
  }

  onCrash(listener: CrashListener): () => void {
    this.#crashListeners.add(listener)
    return () => this.#crashListeners.delete(listener)
  }

  /**
   * Tells how much of an example or of local files the Worker has read while it opens them. It is
   * called at most ten times per second, and not at all for an opening below a tenth of a second.
   */
  onOpenProgress(listener: (progress: OpenProgress) => void): () => void {
    this.#progressListeners.add(listener)
    return () => this.#progressListeners.delete(listener)
  }

  /** False for a source that is made, or that has several files. */
  isOneFile(source: OpenedSourceDescriptor): boolean {
    return this.#files.has(source)
  }

  /**
   * The whole file of an open source, or nothing when the source is not exactly one file. A file
   * from the network is loaded again, and the signal ends that.
   */
  async fileOf(source: OpenedSourceDescriptor, signal?: AbortSignal): Promise<File | undefined> {
    return this.#files.get(source)?.(signal)
  }

  async initialize(
    payload: Extract<WorkerRequest, { kind: 'worker.initialize' }>['payload'] = null,
  ): Promise<Extract<WorkerResponse, { kind: 'worker.initialize' }>['payload']> {
    return this.#payload(await this.#call('worker.initialize', payload), 'worker.initialize')
  }

  async openSample(
    generation: number,
    signal?: AbortSignal,
    sampleId = 'generated.calibrated-particles',
  ): Promise<OpenedSourceDescriptor> {
    return this.#opened(
      this.#payload(
        await this.#call('source.open-sample', { generation, sampleId }, signal),
        'source.opened',
      ),
    )
  }

  async registeredMeasurement(
    request: RegisteredMeasurementRequest,
    signal?: AbortSignal,
  ): Promise<RegisteredMeasurementResponse> {
    return this.#payload(
      await this.#call('registered.measure', request, signal),
      'registered.ready',
    )
  }

  async openLocal(
    files: readonly File[],
    primary: File,
    generation: number,
    signal?: AbortSignal,
    selection?: LocalReaderSelection,
    seriesMode?: 'paged',
  ): Promise<OpenedSourceDescriptor> {
    return this.#opened(
      await this.#localSource(files, primary, generation, signal, selection),
      seriesMode,
    )
  }

  async reviewInventory(blob: Blob, signal: AbortSignal): Promise<InventoryReview> {
    return this.#payload(
      await this.#call('source.review-inventory', { blob }, signal),
      'source.inventory-reviewed',
    )
  }

  async openReviewed(
    files: readonly File[],
    group: InventoryGroup,
    index: number,
    generation: number,
    signal: AbortSignal,
  ) {
    const primary = files[0]
    const plane = group.planes.find((p) => p.index === index)
    if (
      !primary ||
      !plane ||
      group.reason ||
      !group.reader ||
      group.members.length !== files.length ||
      group.members.some(
        (m, i) =>
          !m.sha256 ||
          m.byteLength !== files[i]?.size ||
          m.path.split('/').at(-1) !== files[i]?.name.normalize('NFC'),
      )
    )
      throw new Error('Choose all the original files for a compatible dataset.')
    const source = await this.#localSource(
      files,
      primary,
      generation,
      signal,
      { readerId: group.reader.id },
      group,
    )
    try {
      signal.throwIfAborted()
      const id = matchingDataset(source, group, plane)
      const dataset = await this.openDataset(
        source.documentId,
        id,
        generation,
        signal,
        source.sourceId,
      )
      signal.throwIfAborted()
      this.#replacePreviousSource(source, true)
      return { source, dataset }
    } catch (error) {
      await this.closeSource(source.sourceId, generation)
      throw error
    }
  }

  async #localSource(
    files: readonly File[],
    primary: File,
    generation: number,
    signal?: AbortSignal,
    selection?: LocalReaderSelection,
    group?: InventoryGroup,
  ): Promise<OpenedSourceDescriptor> {
    const attachments = files.map((file, index) => {
      const sha256 = group?.members[index]?.sha256
      return {
        ...(sha256 === undefined ? {} : { sha256 }),
        id: `file-${index}`,
        name: file.name,
        size: file.size,
        type: file.type,
        lastModified: file.lastModified,
        blob: file,
      }
    })
    const index = files.indexOf(primary)
    if (index < 0) throw new Error('The primary file must be present in the file list')
    const source = this.#payload(
      await this.#call(
        'source.open-local',
        { generation, primaryId: `file-${index}`, files: attachments, ...selection },
        signal,
      ),
      'source.opened',
    )
    if (files.length === 1) this.#files.set(source, async () => primary)
    return source
  }

  async openBundled(
    locator: Readonly<{
      path: string
      name: string
      size: number
      sha256: string
      mediaType: string
    }>,
    generation: number,
    signal?: AbortSignal,
  ): Promise<Readonly<{ source: OpenedSourceDescriptor; dataset: OpenedDatasetDescriptor }>> {
    const opened = this.#payload(
      await this.#call('source.open-bundled', { generation, ...locator }, signal),
      'source-bundled.opened',
    )
    this.#files.set(opened.source, (signal) => download(locator.path, locator.name, signal))
    this.#replacePreviousSource(opened.source, true)
    return opened
  }

  async openRemote(
    url: string,
    generation: number,
    signal?: AbortSignal,
    seriesMode?: 'paged',
  ): Promise<OpenedSourceDescriptor> {
    const source = this.#payload(
      await this.#call('source.open-remote', { generation, url }, signal),
      'source.opened',
    )
    this.#files.set(source, (signal) => download(url, source.source.name, signal))
    return this.#opened(source, seriesMode)
  }

  async openOmeZarrRemote(
    url: string,
    generation: number,
    signal?: AbortSignal,
  ): Promise<OpenedSourceDescriptor> {
    return this.#opened(
      this.#payload(
        await this.#call('source.open-ome-zarr-remote', { generation, url }, signal),
        'source.opened',
      ),
    )
  }

  async openGeoZarrRemote(
    url: string,
    generation: number,
    signal?: AbortSignal,
  ): Promise<OpenedSourceDescriptor> {
    return this.#opened(
      this.#payload(
        await this.#call('source.open-geozarr-remote', { generation, url }, signal),
        'source.opened',
      ),
    )
  }

  async openGeoZarrBundled(
    files: readonly File[],
    primary: File,
    generation: number,
    signal?: AbortSignal,
  ): Promise<OpenedSourceDescriptor> {
    const primaryIndex = files.indexOf(primary)
    if (primaryIndex < 0) throw new Error('The GeoZarr root must be present in the fixture files')
    return this.#opened(
      this.#payload(
        await this.#call(
          'source.open-geozarr-bundled',
          {
            generation,
            primaryId: `file-${primaryIndex}`,
            files: files.map((file, index) => ({
              id: `file-${index}`,
              name: file.name,
              relativePath: file.name,
              size: file.size,
              type: file.type,
              lastModified: file.lastModified,
              blob: file as Blob,
            })),
          },
          signal,
        ),
        'source.opened',
      ),
    )
  }

  async openOmeZarrDirectory(
    files: readonly File[],
    storeRoot: string,
    generation: number,
    signal?: AbortSignal,
  ): Promise<OpenedSourceDescriptor> {
    const attachments = files.map((file, index) => ({
      id: `file-${index}`,
      name: file.name,
      size: file.size,
      type: file.type,
      lastModified: file.lastModified,
      relativePath:
        typeof file.webkitRelativePath === 'string' && file.webkitRelativePath.length > 0
          ? file.webkitRelativePath
          : file.name,
      blob: file as Blob,
    }))
    return this.#opened(
      this.#payload(
        await this.#call(
          'source.open-ome-zarr-directory',
          { generation, primaryId: 'file-0', storeRoot, files: attachments },
          signal,
        ),
        'source.opened',
      ),
    )
  }

  async openOmeZarrZip(
    file: File,
    generation: number,
    signal?: AbortSignal,
  ): Promise<OpenedSourceDescriptor> {
    const source = await this.#opened(
      this.#payload(
        await this.#call(
          'source.open-ome-zarr-zip',
          {
            generation,
            primaryId: 'file-0',
            files: [
              {
                id: 'file-0',
                name: file.name,
                size: file.size,
                type: file.type,
                lastModified: file.lastModified,
                blob: file as Blob,
              },
            ],
          },
          signal,
        ),
        'source.opened',
      ),
    )
    this.#files.set(source, async () => file)
    return source
  }

  async closeSource(sourceId: SourceId, generation: number): Promise<void> {
    await this.#call('source.close', { sourceId, generation })
    if (this.#retained?.sourceId === sourceId && this.#retained.generation === generation) {
      this.#retained = undefined
    }
    if (this.#candidate?.sourceId === sourceId && this.#candidate.generation === generation) {
      this.#candidate = undefined
    }
  }

  async openDataset(
    documentId: DocumentId,
    datasetId: string,
    generation: number,
    signal?: AbortSignal,
    sourceId?: SourceId,
  ): Promise<OpenedDatasetDescriptor> {
    const candidate = this.#candidate?.documentId === documentId ? this.#candidate : undefined
    try {
      const dataset = this.#payload(
        await this.#call(
          'dataset.open',
          {
            documentId,
            datasetId,
            generation,
            ...(sourceId === undefined ? {} : { sourceId }),
          },
          signal,
        ),
        'dataset.opened',
      )
      if (candidate) this.#replacePreviousSource(candidate)
      if (this.#retained?.documentId === documentId) this.#retained.shown = true
      return dataset
    } catch (error) {
      if (candidate && this.#candidate === candidate) {
        this.#candidate = undefined
        await this.#closeDocument(candidate)
      }
      throw error
    }
  }

  /**
   * Reads one page of a series, at most `SERIES_PAGE_SIZE` samples from `start`. The Worker
   * answers in parts when it needs one read for each plane. `onProgress` is called after each part.
   */
  async readSeries(
    request: SeriesReadRequest,
    signal?: AbortSignal,
    onProgress?: (done: number, total: number) => void,
  ): Promise<SeriesPreview> {
    const read = async (start: number) =>
      this.#payload(await this.#call('series.read', { ...request, start }, signal), 'series.ready')
    let part = await read(request.start)
    const total = Math.min(SERIES_PAGE_SIZE, part.length - request.start)
    onProgress?.(part.x.length, total)
    if (part.x.length === total) return part
    const x = new Float64Array(total)
    const y = new Float64Array(total)
    let done = 0
    for (;;) {
      if (part.x.length === 0 || part.x.length > total - done)
        throw new Error('Incomplete series preview.')
      x.set(part.x, done)
      y.set(part.y, done)
      done += part.x.length
      if (done === total) return { ...part, x, y }
      part = await read(request.start + done)
      onProgress?.(done + part.x.length, total)
    }
  }

  async closeDataset(handleId: DatasetHandleId, generation: number): Promise<void> {
    await this.#call('dataset.close', { handleId, generation })
  }

  async setPlane(
    handleId: DatasetHandleId,
    generation: number,
    selection: PlaneSelection,
  ): Promise<void> {
    await this.#call('plane.set', { handleId, generation, selection })
  }

  async requestTile(request: RenderTileRequest, signal?: AbortSignal): Promise<RenderTile> {
    const send = () => this.#call('tile.request', request, signal)
    const { height, width } = request.region
    // A person points at a single pixel. It does not wait for the rest of a large picture.
    const response = await (width * height === 1 ? send() : this.#tiles.run(send, signal))
    return this.#payload(response, 'tile.ready')
  }

  requestDisplayTile(request: DisplayTileRequest, signal?: AbortSignal): Promise<DisplayTile> {
    return this.#call('display.tile.request', request, signal).then((response) =>
      this.#payload(response, 'display.tile.ready'),
    )
  }

  requestDisplayStatistics(
    request: DisplayStatisticsRequest,
    signal?: AbortSignal,
  ): Promise<DisplayStatistics> {
    return this.#call('display.statistics.request', request, signal).then((response) =>
      this.#payload(response, 'display.statistics.ready'),
    )
  }

  async invalidateDisplayStatistics(
    input: Readonly<{
      sourceIdentity?: string
      datasetHandleId?: DatasetHandleId
    }> = {},
  ): Promise<number> {
    const response = await this.#call('display.statistics.invalidate', input)
    return this.#payload(response, 'display.statistics.invalidated').removed
  }

  sampleRasterPoint(
    request: RasterPointSampleRequest,
    signal?: AbortSignal,
  ): Promise<RasterPointSample> {
    return this.#call('raster.sample_point', request, signal).then((response) =>
      this.#payload(response, 'raster.point_sampled'),
    )
  }

  dryRunDerivedRaster(
    request: DerivedRasterDryRunRequest,
    signal?: AbortSignal,
  ): Promise<DerivedRasterDryRunReport> {
    return this.#call('geo.analysis.dry_run', request, signal).then((response) =>
      this.#payload(response, 'geo.analysis.dry_run'),
    )
  }

  requestDerivedDisplayTile(
    request: DerivedDisplayTileRequest,
    signal?: AbortSignal,
  ): Promise<DerivedDisplayTile> {
    return this.#call('geo.analysis.tile', request, signal).then((response) =>
      this.#payload(response, 'geo.analysis.tile'),
    )
  }

  requestDerivedStatistics(
    request: DerivedRasterStatisticsRequest,
    signal?: AbortSignal,
  ): Promise<DerivedRasterStatisticsResponse> {
    return this.#call('geo.analysis.region_statistics', request, signal).then((response) =>
      this.#payload(response, 'geo.analysis.region_statistics'),
    )
  }

  requestDerivedLineProfile(
    request: DerivedRasterLineProfileRequest,
    signal?: AbortSignal,
  ): Promise<DerivedRasterLineProfileResponse> {
    return this.#call('geo.analysis.line_profile', request, signal).then((response) =>
      this.#payload(response, 'geo.analysis.line_profile'),
    )
  }

  async releaseDerivedRaster(request: DerivedRasterReleaseRequest): Promise<void> {
    await this.#call('geo.analysis.release', request)
  }

  analysisCatalog(
    dataset: Pick<AnalysisGraphRequest, 'datasetHandleId' | 'generation'>,
    signal?: AbortSignal,
  ): Promise<AnalysisCatalog> {
    return this.#call('analysis.catalog', dataset, signal).then((response) =>
      this.#payload(response, 'analysis.catalog'),
    )
  }

  normalizeAnalysisParameters(
    request: AnalysisNormalizeRequest,
    signal?: AbortSignal,
  ): Promise<AnalysisParameterNormalization> {
    return this.#call('analysis.normalize-parameters', request, signal).then((response) =>
      this.#payload(response, 'analysis.parameters-normalized'),
    )
  }

  normalizeRoi(
    request: Extract<WorkerRequest, { kind: 'analysis.normalize-roi' }>['payload'],
    signal?: AbortSignal,
  ): Promise<AnalysisRoiNormalization> {
    return this.#call('analysis.normalize-roi', request, signal).then((response) =>
      this.#payload(response, 'analysis.roi-normalized'),
    )
  }

  dryRunAnalysis(
    request: AnalysisGraphRequest,
    signal?: AbortSignal,
  ): Promise<AnalysisDryRunResponse> {
    return this.#call('analysis.dry-run', request, signal).then((response) =>
      this.#payload(response, 'analysis.dry-run'),
    )
  }

  executeAnalysis(
    request: AnalysisGraphRequest,
    signal?: AbortSignal,
  ): Promise<AnalysisExecutionResponse> {
    return this.#call('analysis.execute', request, signal).then((response) =>
      this.#payload(response, 'analysis.executed'),
    )
  }

  requestAnalysisOverlay(
    request: AnalysisOverlayTileRequest,
    signal?: AbortSignal,
  ): Promise<AnalysisOverlayTile> {
    return this.#tiles
      .run(() => this.#call('analysis.overlay-tile', request, signal), signal)
      .then((response) => this.#payload(response, 'analysis.overlay-tile'))
  }

  requestAnalysisDatasetTile(
    request: AnalysisDatasetTileRequest,
    signal?: AbortSignal,
  ): Promise<RenderTile> {
    return this.#tiles
      .run(() => this.#call('analysis.dataset-tile', request, signal), signal)
      .then((response) => this.#payload(response, 'analysis.dataset-tile'))
  }

  requestAnalysisTablePage(
    request: AnalysisTablePageRequest,
    signal?: AbortSignal,
  ): Promise<AnalysisTablePage> {
    return this.#call('analysis.table-page', request, signal).then((response) =>
      this.#payload(response, 'analysis.table-page'),
    )
  }

  requestAnalysisSeriesExport(
    request: AnalysisSeriesExportRequest,
    signal?: AbortSignal,
  ): Promise<AnalysisSeriesExport> {
    return this.#call('analysis.series-export', request, signal).then((response) =>
      this.#payload(response, 'analysis.series-export'),
    )
  }

  async releaseAnalysis(request: AnalysisReleaseRequest): Promise<void> {
    await this.#call('analysis.release', request)
  }

  async diagnostics(sourceId?: SourceId): Promise<WorkerDiagnostics> {
    return this.#payload(
      await this.#call('diagnostics.get', sourceId === undefined ? null : { sourceId }),
      'diagnostics',
    )
  }

  async crashForTest(): Promise<void> {
    await this.#call('worker.test-crash', null)
  }

  async restart(): Promise<void> {
    const error = new Error(
      'Imaging Worker restarted; reopen the source to restore runtime handles.',
    )
    this.#retained = undefined
    this.#candidate = undefined
    this.#stopped = undefined
    this.#worker.terminate()
    this.#rejectPending(error)
    this.#worker = this.#workerFactory()
    this.#bindWorker()
    await this.initialize()
  }

  dispose(): void {
    this.#worker.terminate()
    this.#rejectPending(new Error('Imaging Worker client disposed'))
  }

  async #call<Kind extends WorkerRequest['kind']>(
    kind: Kind,
    payload: Extract<WorkerRequest, { readonly kind: Kind }>['payload'],
    signal?: AbortSignal,
  ): Promise<WorkerResponse> {
    signal?.throwIfAborted()
    if (this.#stopped) {
      if (!startsAgain(kind)) throw this.#stopped
      await this.restart()
      signal?.throwIfAborted()
    }
    const requestId = `rpc-${this.#nextRequest}`
    this.#nextRequest += 1
    const response = new Promise<WorkerResponse>((resolve, reject) => {
      this.#pending.set(requestId, { resolve, reject })
    })
    this.#worker.postMessage({
      schemaVersion: RPC_SCHEMA_VERSION,
      requestId,
      kind,
      payload,
    } as WorkerRequest)
    const cancel = (): void => {
      this.#worker.postMessage({
        schemaVersion: RPC_SCHEMA_VERSION,
        requestId: `cancel-${requestId}`,
        kind: 'request.cancel',
        payload: { targetRequestId: requestId },
      } satisfies WorkerRequest)
    }
    signal?.addEventListener('abort', cancel, { once: true })
    try {
      const answer = await response
      if (signal?.aborted) await this.#closeCancelled(answer, signal)
      return answer
    } finally {
      signal?.removeEventListener('abort', cancel)
    }
  }

  async #opened(
    source: OpenedSourceDescriptor,
    seriesMode?: 'paged',
  ): Promise<OpenedSourceDescriptor> {
    // A paged preview owns its own handle until dismissal. It never replaces
    // the current image. Background callers retain the single-page policy.
    if (seriesMode === 'paged' && source.seriesPreview) return source
    if (
      this.#sourcePolicy === 'replace-one' &&
      !source.datasets.some(({ capabilities }) => capabilities.planeReads.kind !== 'none')
    ) {
      await this.closeSource(source.sourceId, source.generation)
      if (source.seriesPreview) throw new NoImagePlaneError(source.seriesPreview, source)
      throw new Error(
        source.datasets.length === 0
          ? 'The document contains no scientific datasets.'
          : 'This source has no two-dimensional planes. The workbench cannot display a one-dimensional spectrum.',
      )
    }
    if (this.#sourcePolicy === 'replace-one' && this.#retained?.shown) {
      // The new document can still fail. Until then the image on the screen needs its own.
      const { sourceId, documentId, generation } = source
      const previous = this.#candidate
      this.#candidate = { sourceId, documentId, generation }
      if (previous) this.#leaveDocument(previous)
    } else this.#replacePreviousSource(source)
    return source
  }

  #replacePreviousSource({ sourceId, documentId, generation }: OpenDocument, shown = false): void {
    if (this.#sourcePolicy !== 'replace-one') return
    const previous = [this.#retained, this.#candidate]
    this.#retained = { sourceId, documentId, generation, ...(shown ? { shown } : {}) }
    this.#candidate = undefined
    for (const document of previous)
      if (document && document.sourceId !== sourceId) this.#leaveDocument(document)
  }

  /**
   * Closes a document that another one replaced. Nobody waits for it: until the caller shows the
   * new one, a person works with an image whose handles are gone.
   */
  #leaveDocument(document: OpenDocument): void {
    void this.#closeDocument(document).catch(() => undefined)
  }

  async #closeDocument({ sourceId, generation }: OpenDocument): Promise<void> {
    try {
      await this.#call('source.close', { sourceId, generation })
    } catch (error) {
      if (!isStaleIdError(error)) throw error
    }
  }

  /** A cancel can come too late for the Worker. Nobody waits for the result then. */
  async #closeCancelled(response: WorkerResponse, signal: AbortSignal): Promise<void> {
    if (!response.ok) return
    if (response.kind === 'source.opened') await this.#closeDocument(response.payload)
    else if (response.kind === 'source-bundled.opened')
      await this.#closeDocument(response.payload.source)
    else if (response.kind === 'dataset.opened')
      await this.closeDataset(response.payload.handleId, response.payload.generation)
    else return
    signal.throwIfAborted()
  }

  #payload<Kind extends ResponseKind>(response: WorkerResponse, kind: Kind): ResponsePayload<Kind> {
    if (!response.ok) throw new ImagingRpcError(response.error)
    if (response.kind !== kind) throw new Error(`Expected ${kind}, received ${response.kind}`)
    return response.payload as unknown as ResponsePayload<Kind>
  }

  #bindWorker(): void {
    this.#worker.addEventListener(
      'message',
      (event: MessageEvent<WorkerResponse | OpenProgressMessage>) => {
        if (isOpenProgressMessage(event.data)) {
          for (const listener of this.#progressListeners) listener(event.data.payload)
          return
        }
        const pending = this.#pending.get(event.data.requestId)
        if (pending === undefined) return
        this.#pending.delete(event.data.requestId)
        if (event.data.ok) pending.resolve(event.data)
        else pending.reject(new ImagingRpcError(event.data.error))
      },
    )
    const worker = this.#worker
    worker.addEventListener('error', (event) => {
      event.preventDefault()
      if (this.#worker !== worker) return
      // It may still run, but nobody knows with what. It may also never have started.
      const error = new ImagingWorkerStoppedError(event.message ?? '')
      this.#stopped = error
      worker.terminate()
      this.#rejectPending(error)
      for (const listener of this.#crashListeners) listener(error)
    })
  }

  #rejectPending(error: Error): void {
    this.#tiles.rejectWaiting(error)
    for (const pending of this.#pending.values()) pending.reject(error)
    this.#pending.clear()
  }
}

export function createImagingWorkerClient(
  options: ImagingWorkerClientOptions,
): ImagingWorkerClient {
  return new ImagingWorkerClient(options)
}
