import type { ReaderDescriptor } from '@pji-workbench/contracts'
import type { ImageSource } from 'purejsimage'
import {
  createScientificLibrary,
  type ScientificDocument,
  type ScientificOpenContext,
  type ScientificReader,
} from 'purejsimage/scientific'
import {
  candidateScientificBrowserReaders,
  loadScientificBrowserReader,
} from 'purejsimage/scientific/browser'

import { READER_LIST } from './reader-list.js'
import { tiffOpenLimits } from './tiff-open-limits.js'

// Only these fields cross the Worker boundary. Reader implementations stay in the package's
// separate dynamic chunks until we have the resource's header.
export const SUPPORTED_READERS: readonly ReaderDescriptor[] = Object.freeze(
  READER_LIST.map((reader) => Object.freeze(reader)),
)

export const OME_ZARR_ZIP_FILE_ACCEPT = '.ozx,.zip,.zarr.zip,.ome.zarr.zip'

export function fileAcceptForReaders(readers: readonly ReaderDescriptor[]): string {
  const extensions = new Set<string>()
  for (const { id, extensions: suffixes } of readers) {
    for (const ext of suffixes) {
      if (!['gz', 'zarr', 'ozx', 'n5', 'precomputed'].includes(ext)) extensions.add(ext)
    }
    if (id === 'purejsimage/envi') extensions.add('envi')
    if (id === 'purejsimage/cbf') extensions.add('imgcif')
    if (id === 'purejsimage/ome-tiff') extensions.add('ome.tiff').add('ome.tif')
    if (id === 'purejsimage/nifti') extensions.add('nii.gz')
    if (id === 'purejsimage/fits') extensions.add('fits.gz').add('fit.gz').add('fts.gz')
    if (id === 'purejsimage/mgh') extensions.add('mgh.gz')
  }
  return [...extensions]
    .sort()
    .map((ext) => `.${ext}`)
    .join(',')
}

export const SUPPORTED_FILE_ACCEPT = fileAcceptForReaders(SUPPORTED_READERS)

export async function loadOmeZarrReader(): Promise<ScientificReader> {
  return loadScientificBrowserReader('purejsimage/ome-zarr')
}

// Candidate hints only narrow imports. The registry must still probe the bytes, including
// every matching dialect of shared containers such as TIFF and HDF5.
export function readerIdsForSource(
  name: string,
  header: Uint8Array,
  companionNames: readonly string[] = [],
): readonly string[] {
  // OME-Zarr uses dedicated store APIs for identity, display, and bounded directory access.
  return candidateScientificBrowserReaders({ name, header, companionNames })
    .map(({ id }) => id)
    .filter((id) => id !== 'purejsimage/ome-zarr')
}

// A .hdf5 file can be a HyperSpy experiment even without a .hspy suffix.
// Only retry generic HDF5 with the experiment layout. Let the public HSpy
// reader validate the format and axes, including pre-versioned files.
export async function openScientificSource(
  readers: readonly ScientificReader[],
  context: ScientificOpenContext,
): Promise<ScientificDocument> {
  const document = await createScientificLibrary({ readers }).open(context)
  if (
    context.readerId !== undefined ||
    document.reader.id !== 'purejsimage/hdf5' ||
    !document.datasets.some(({ id }) => /^\/Experiments\/[^/]+\/data$/u.test(id))
  )
    return document
  let specialized: ScientificDocument
  try {
    const reader = await loadScientificBrowserReader('purejsimage/hspy')
    specialized = await createScientificLibrary({ readers: [reader] }).open({
      ...context,
      readerId: reader.descriptor.id,
    })
  } catch (error: unknown) {
    // An unrelated experiment may use the same path. Keep its generic data.
    if (
      !context.signal?.aborted &&
      error instanceof Error &&
      'code' in error &&
      error.code === 'INVALID_INPUT'
    )
      return document
    await document.close?.()
    throw error
  }
  await document.close?.()
  return specialized
}

/** Starts to load the readers that list the ending of the name. The bytes still decide later. */
export function loadReadersByExtension(name: string): void {
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  for (const { id, extensions } of SUPPORTED_READERS)
    if (extensions.includes(extension)) void loadScientificBrowserReader(id).catch(() => undefined)
}

export async function loadReadersForSource(
  name: string,
  source: ImageSource,
  signal: AbortSignal,
  companionNames: readonly string[] = [],
  readerId?: string,
  arrayPath?: string,
): Promise<readonly ScientificReader[]> {
  signal.throwIfAborted()
  const ids =
    readerId === undefined
      ? readerIdsForSource(
          name,
          await source.read(0, Math.min(2048, source.size), { signal }),
          companionNames,
        )
      : [readerId]
  signal.throwIfAborted()
  return Promise.all(
    ids.map(async (id) => {
      if (id === 'purejsimage/astro-zarr' && arrayPath !== undefined) {
        const { createAstroZarrReader } = await import('purejsimage/scientific/readers/astro-zarr')
        return createAstroZarrReader({ arrayPath })
      }
      if (id === 'purejsimage/tiff') {
        const { createTiffReader } = await import('purejsimage/scientific/readers/tiff')
        return createTiffReader({ limits: tiffOpenLimits(source.size) })
      }
      if (id === 'purejsimage/netcdf4') {
        const { createNetcdf4Reader } = await import('purejsimage/scientific/readers/netcdf4')
        return createNetcdf4Reader({ coordinates: true })
      }
      return loadScientificBrowserReader(id)
    }),
  )
}
