import {
  axisSide,
  type OpenedDatasetDescriptor,
  type OpenedSourceDescriptor,
} from '@pji-workbench/contracts'

export const RECENT_SOURCE_KEY = 'pji-workbench.recent-source-names.v1'

export function fileSize(bytes: number): string {
  if (bytes < 1_024) return `${bytes} B`
  if (bytes < 1_024 * 1_024) return `${(bytes / 1_024).toFixed(1)} KB`
  return `${(bytes / (1_024 * 1_024)).toFixed(1)} MB`
}

export function readRecentSources(storage: Storage): readonly string[] {
  try {
    const value: unknown = JSON.parse(storage.getItem(RECENT_SOURCE_KEY) ?? '[]')
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string').slice(0, 6)
      : []
  } catch {
    return []
  }
}

/** The pairs of axes that can be on the screen: across first, then down. */
export function axisPairOptions(
  { dataset: { axes, capabilities } }: Pick<OpenedDatasetDescriptor, 'dataset'>,
  shown: readonly [string, string],
): readonly (readonly [string, string])[] {
  const { planeReads } = capabilities
  if (planeReads.kind === 'ordered-axis-pairs') return planeReads.pairs
  return axes.flatMap((first, index) =>
    axes.slice(index + 1).map((second): readonly [string, string] => {
      // The list has each pair once, and the one on the screen as it is there.
      if (shown.includes(first.id) && shown.includes(second.id)) return shown
      const isTurned =
        axisSide(first) !== 'across' &&
        (axisSide(second) === 'across' || axisSide(first) === 'down')
      return isTurned ? [second.id, first.id] : [first.id, second.id]
    }),
  )
}

export function sourceLocatorDetail(kind: string): string {
  if (kind === 'sample') return 'generated'
  if (kind === 'bundled') return 'example'
  if (kind === 'local') return 'local file'
  if (kind === 'remote') return 'web address'
  if (kind === 'ome-zarr-remote') return 'OME-Zarr, web'
  if (kind === 'ome-zarr-directory') return 'OME-Zarr folder'
  if (kind === 'ome-zarr-zip') return 'OME-Zarr ZIP'
  return kind
}

export function datasetNavigatorDetail(
  dataset: Readonly<{
    descriptor: Readonly<{
      axes: readonly Readonly<{ length: number }>[]
      levels: readonly unknown[]
      metadata?: Readonly<Record<string, unknown>>
    }>
  }>,
): string {
  const metadata = dataset.descriptor.metadata
  const kind = metadata?.['kind']
  const series = metadata?.['series']
  const well = metadata?.['well']
  const field =
    typeof well === 'object' && well !== null && 'field' in well
      ? (well as { field?: unknown }).field
      : undefined
  const parts = [
    typeof kind === 'string'
      ? kind
      : dataset.descriptor.axes.map(({ length }) => length).join(' × '),
    typeof series === 'number' ? `series ${series}` : undefined,
    typeof field === 'string' ? field : undefined,
    dataset.descriptor.levels.length > 1 ? `${dataset.descriptor.levels.length} levels` : undefined,
  ].filter((part): part is string => typeof part === 'string' && part.length > 0)
  return parts.join(' · ')
}

export function sourceSummary(source: OpenedSourceDescriptor | undefined): string {
  return source === undefined
    ? 'No source open'
    : `${source.source.name} · ${sourceLocatorDetail(source.source.kind)}`
}
