import {
  type InventoryGroup,
  type InventoryPlane,
  type OpenedSourceDescriptor,
  RPC_LIMITS,
} from '@pji-workbench/contracts'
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

/** The user picks a group and then its files, all from one directory. */
export function prepareInventoryFiles(
  input: readonly File[],
  group: InventoryGroup,
): readonly File[] {
  if (group.reason || !group.reader) throw new Error(group.reason ?? 'Choose a reader manually.')
  const selected = prepareLocalFiles(input)
  const byName = new Map(selected.map((file) => [file.name.normalize('NFC'), file]))
  const files = group.members.map((member) => {
    const leaf = member.path.slice(member.path.lastIndexOf('/') + 1)
    const file = byName.get(leaf)
    if (!file) throw new Error(`Include ${leaf} in the same selection.`)
    if (!member.sha256 || member.byteLength !== file.size)
      throw new Error(`Check the size and checksum for ${leaf}. Choose the original files.`)
    byName.delete(leaf)
    return file
  })
  if (byName.size || files.length !== selected.length)
    throw new Error('Choose only the files listed for this group.')
  return files
}

export function matchingDataset(
  source: OpenedSourceDescriptor,
  group: InventoryGroup,
  plane: InventoryPlane,
) {
  const data = source.datasets[plane.index]
  if (
    !data ||
    source.reader.id !== group.reader?.id ||
    source.reader.version !== group.reader.version ||
    source.datasets.length !== group.datasetCount ||
    (plane.id !== undefined && data.id !== plane.id) ||
    data.capabilities.planeReads.kind === 'none' ||
    data.sampleType !== plane.sampleType ||
    data.components.length !== plane.components.length ||
    data.axes.length !== plane.axes.length ||
    !data.components.every(
      (c, i) => c.kind === plane.components[i]?.kind && c.unit === plane.components[i]?.unit,
    ) ||
    !data.axes.every((axis, i) => {
      const expected = plane.axes[i]
      if (
        !expected ||
        axis.id !== expected.id ||
        axis.kind !== expected.kind ||
        axis.length !== expected.length ||
        axis.unit !== expected.unit
      )
        return false
      const evidence = axis.calibration
      const calibration = new Set(
        (!evidence ? [] : 'kind' in evidence ? [evidence] : evidence).map((e) => e.kind),
      )
      if (
        calibration.size !== expected.calibration.length ||
        !expected.calibration.every((key) => calibration.has(key))
      )
        return false
      const live = axis.coordinates
      const listed = expected.coordinates
      if (live.type === 'linear')
        return (
          listed.type === 'linear' && live.origin === listed.origin && live.step === listed.step
        )
      if (live.type === 'lookup')
        return (
          listed.type === 'lookup' &&
          live.values.length === axis.length &&
          live.values[0] === listed.first &&
          live.values.at(-1) === listed.last
        )
      return live.type === listed.type
    })
  )
    throw new Error(
      'This dataset differs from the inventory. Check the reader, dimensions and calibration, or scan again.',
    )
  return data.id
}
