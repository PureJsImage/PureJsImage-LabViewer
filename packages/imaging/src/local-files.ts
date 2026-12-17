import { RPC_LIMITS } from '@pji-workbench/contracts'
import { normalizeScientificRelativeName } from 'purejsimage/scientific'

export interface LocalReaderSelection {
  readonly readerId: string
  readonly arrayPath?: string
}

// For Astronomy Zarr the dataset ID is the array path relative to the group.
export function savedReaderSelection(readerId: string, datasetId: string): LocalReaderSelection {
  return readerId === 'purejsimage/astro-zarr' ? { readerId, arrayPath: datasetId } : { readerId }
}

const folderRoots: ReadonlyMap<string, RegExp> = new Map([
  ['purejsimage/astro-zarr', /^(?:zarr\.json|\.zgroup)$/u],
  ['purejsimage/zarr', /^(?:zarr\.json|\.zgroup|\.zarray)$/u],
  ['purejsimage/zspy', /^\.zgroup$/u],
  ['purejsimage/n5', /^attributes\.json$/u],
  ['purejsimage/neuroglancer', /^info$/u],
  ['purejsimage/sentinel1', /^manifest\.safe$/iu],
  ['purejsimage/mirax', /^[^/]+\.mrxs$/iu],
  ['purejsimage/bdv', /^[^/]+\.(?:bdv|xml)$/iu],
  ['purejsimage/eiger', /^[^/]+_master\.(?:h5|hdf5|nxs)$/iu],
  ['purejsimage/pds4', /^[^/]+\.xml$/iu],
])

export function supportsLocalFolder(readerId: string): boolean {
  return folderRoots.has(readerId)
}

export function requiresLocalFolder(readerId: string): boolean {
  return [
    'purejsimage/astro-zarr',
    'purejsimage/zarr',
    'purejsimage/n5',
    'purejsimage/neuroglancer',
    'purejsimage/sentinel1',
    'purejsimage/mirax',
  ].includes(readerId)
}

const headerName =
  /(?:\.(?:hdr|envi|rpl|mhd|nhdr|imzml|head|par|lbl|xml|emi|mrxs|safe)|_master\.(?:h5|hdf5|nxs))$/iu

/** Keep paths relative to the selected folder. Browser file selection order is not significant for a single header and its companions. */
export function prepareLocalFiles(
  input: readonly File[],
  readerId?: string,
  savedPrimary?: string,
): readonly File[] {
  if (input.length > RPC_LIMITS.maxItems)
    throw new Error(`Choose up to ${RPC_LIMITS.maxItems} files for a local source.`)
  const folder = input.some((file) => file.webkitRelativePath)
  const files = folder
    ? input.map((file) => {
        const path = normalizeScientificRelativeName(file.webkitRelativePath)
        const slash = path.indexOf('/')
        if (slash < 1 || path.split('/')[0] !== input[0]?.webkitRelativePath.split('/')[0])
          throw new Error('Choose one source folder.')
        return new File([file], path.slice(slash + 1), {
          type: file.type,
          lastModified: file.lastModified,
        })
      })
    : input
  if (new Set(files.map((f) => f.name)).size !== files.length)
    throw new Error('Choose files with distinct relative names.')
  const root = folder && readerId !== undefined ? folderRoots.get(readerId) : undefined
  // Merlin images have their own header. Their .hdr sibling is not an ENVI header.
  const mib = files.find((file) => /\.mib$/iu.test(file.name))
  const candidates = files.filter((file) =>
    root ? root.test(file.name) : mib ? file === mib : headerName.test(file.name),
  )
  const saved =
    savedPrimary === undefined ? undefined : files.find((file) => file.name === savedPrimary)
  if (root && saved === undefined && candidates.length !== 1)
    throw new Error(
      'Select the dataset folder containing exactly one root metadata file for this reader.',
    )
  const primary = saved ?? (candidates.length === 1 ? candidates[0] : undefined)
  if (primary === undefined || files[0] === primary) return files
  return [primary, ...files.filter((file) => file !== primary)]
}
