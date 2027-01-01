import { BlobSource } from 'purejsimage/geo/browser'
import {
  createScientificFileContext,
  type ScientificFileContextOptions,
} from 'purejsimage/scientific/browser'

// Readers fetch a narrow tile row by row. In a browser each read of a file is a
// round trip, so rows that lie close together are read in one larger window.
const WINDOW_BYTES = 256 * 1_024
const MAX_GAP_BYTES = 64 * 1_024
const MAX_WINDOWS = 16
const MAX_TRAILS = 16

interface Window {
  readonly source: BlobSource
  readonly start: number
  readonly end: number
  readonly data: Promise<Uint8Array<ArrayBuffer>>
}

/** The files that a reader asked for and did not get, since it last read from a file. */
export interface MissingCompanions {
  names: string[]
  /** The reader asked without a name. */
  unnamed: boolean
}

/** Keeps the identity of `BlobSource`. All files of one document share `windows`. */
export class ReadAheadFileSource extends BlobSource {
  readonly #windows: Window[]
  readonly #onRead: (() => void) | undefined
  readonly #onBytes: ((bytes: number) => void) | undefined
  // Where recent small reads ended. Several tiles can read at the same time.
  readonly #trails: number[] = []

  constructor(
    file: Blob,
    windows: Window[] = [],
    onRead?: () => void,
    onBytes?: (bytes: number) => void,
  ) {
    super(file)
    this.#onBytes = onBytes
    this.#windows = windows
    this.#onRead = onRead
  }

  override async read(
    offset: number,
    length: number,
    options: Parameters<BlobSource['read']>[2] = {},
  ): Promise<Uint8Array<ArrayBuffer>> {
    this.#onRead?.()
    const end = offset + length
    if (!(offset >= 0 && length > 0 && length <= WINDOW_BYTES / 4 && end <= this.size))
      return this.#readFile(offset, length, options)
    const trail = this.#trails.findIndex((last) => offset >= last && offset - last <= MAX_GAP_BYTES)
    if (trail >= 0) this.#trails.splice(trail, 1)
    else if (this.#trails.length === MAX_TRAILS) this.#trails.shift()
    this.#trails.push(end)
    let window = this.#windows.find(
      (item) => item.source === this && offset >= item.start && end <= item.end,
    )
    if (!window) {
      // A single read far from the others stays small.
      if (trail < 0) return this.#readFile(offset, length, options)
      window = this.#open(offset)
    }
    const data = await window.data
    options.signal?.throwIfAborted()
    return data.slice(offset - window.start, end - window.start)
  }

  async #readFile(
    offset: number,
    length: number,
    options?: Parameters<BlobSource['read']>[2],
  ): Promise<Uint8Array<ArrayBuffer>> {
    const bytes = await super.read(offset, length, options)
    this.#onBytes?.(bytes.byteLength)
    return bytes
  }

  // No signal here, because other reads may wait for the same window.
  #open(start: number): Window {
    const window: Window = {
      source: this,
      start,
      end: Math.min(this.size, start + WINDOW_BYTES),
      data: this.#readFile(start, WINDOW_BYTES),
    }
    if (this.#windows.length === MAX_WINDOWS) this.#windows.shift()
    this.#windows.push(window)
    window.data.catch(() => {
      const index = this.#windows.indexOf(window)
      if (index >= 0) this.#windows.splice(index, 1)
    })
    return window
  }
}

/**
 * `createScientificFileContext` with read-ahead for the file and its companions. It keeps `missing`
 * up to date, so that a failed open can name the files that it needs. `onBytes` gets the size of each
 * read from one of the files.
 */
export function createFileContext(
  primary: File,
  options: Readonly<ScientificFileContextOptions> = {},
  missing?: MissingCompanions,
  onBytes?: (bytes: number) => void,
): ReturnType<typeof createScientificFileContext> {
  const windows: Window[] = []
  const found = () => {
    if (!missing) return
    missing.names = []
    missing.unnamed = false
  }
  const companions = [...(options.companions ?? [])]
  const context = createScientificFileContext(primary, {
    ...options,
    ...(options.companions === undefined ? {} : { companions }),
  })
  const resolver = context.companions
  const sources = new Map<string | undefined, ReadAheadFileSource>()
  for (const file of companions)
    sources.set(
      createScientificFileContext(file).primary.name,
      new ReadAheadFileSource(file, windows, found, onBytes),
    )
  return {
    ...context,
    primary: {
      ...context.primary,
      source: new ReadAheadFileSource(primary, windows, found, onBytes),
    },
    ...(resolver === undefined
      ? {}
      : {
          companions: {
            ...resolver,
            async resolve(request, resolveOptions) {
              const name = request.kind === 'relative-name' ? request.name : request.relativeName
              if (missing && name === undefined) missing.unnamed = true
              else if (missing && name !== undefined && !missing.names.includes(name))
                missing.names.push(name)
              const resource = await resolver.resolve(request, resolveOptions)
              if (resource) found()
              const source = sources.get(resource?.name)
              return resource && source ? { ...resource, source } : resource
            },
          },
        }),
  }
}
