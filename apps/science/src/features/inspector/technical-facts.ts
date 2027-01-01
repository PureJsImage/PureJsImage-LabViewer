import {
  type DatasetDescriptor,
  type FileDescription,
  formatBytes,
  formatCount,
  type OpenedSourceDescriptor,
  type PlaneSelection,
  type SourceRangeDiagnostics,
  spatialReferenceFacts,
} from '@pji-workbench/contracts'
import { axisName } from '../source/axis-words.js'
import type { InfoFact } from './file-words.js'

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const fact = (label: string, value: unknown): readonly InfoFact[] =>
  typeof value === 'string' || typeof value === 'number' ? [{ label, value: String(value) }] : []

/** "512 × 512", for one number of each axis. */
const shape = (value: unknown): string =>
  Array.isArray(value) && value.length > 0 ? value.join(' × ') : 'none'

function levelFacts(metadata: DatasetDescriptor['metadata'], level: number): readonly InfoFact[] {
  const levels = metadata?.['omeZarrLevels']
  const shown = Array.isArray(levels)
    ? levels.find((item: unknown) => isRecord(item) && item['level'] === level)
    : undefined
  if (!isRecord(shown)) return []
  const codecs = shown['codecs']
  return [
    { label: 'Chunks', value: shape(shown['logicalChunkShape']) },
    { label: 'Stored chunks', value: shape(shown['storageChunkShape']) },
    { label: 'Level scale', value: shape(shown['scale']) },
    { label: 'Level start', value: shape(shown['translation']) },
    { label: 'Codecs', value: Array.isArray(codecs) ? codecs.join(', ') : 'none' },
    ...fact('Shard index', shown['shardIndexLocation']),
  ]
}

function channelFacts(metadata: DatasetDescriptor['metadata']): readonly InfoFact[] {
  const display = metadata?.['omeZarrDisplay']
  const channels = isRecord(display) ? display['channels'] : undefined
  if (!Array.isArray(channels)) return []
  return channels.filter(isRecord).map(({ color, label }, index) => ({
    label: `Channel ${index + 1}`,
    value: [
      ...(typeof label === 'string' ? [label] : []),
      ...(typeof color === 'number' ? [`#${color.toString(16).padStart(6, '0')}`] : []),
    ].join(' '),
  }))
}

function networkFacts(diagnostics: SourceRangeDiagnostics | undefined): readonly InfoFact[] {
  const network = diagnostics?.omeZarrNetwork
  if (diagnostics === undefined || network === undefined) return []
  return [
    { label: 'Object requests', value: formatCount(network.objectRequests) },
    { label: 'Range requests', value: formatCount(network.rangeRequests) },
    { label: 'Metadata read', value: formatBytes(network.metadataBytesFetched) },
    { label: 'Image data read', value: formatBytes(network.arrayBytesFetched) },
    {
      label: 'Different bytes read',
      value: formatBytes(diagnostics.uniqueBytes ?? network.uniqueBytes),
    },
    { label: 'Kept in memory', value: formatBytes(diagnostics.rangeCacheBytes) },
    { label: 'Answered from memory', value: formatCount(diagnostics.rangeCacheHits) },
    { label: 'Cancelled requests', value: formatCount(network.abortedConsumers) },
  ]
}

/** For a person who checks how the Lab reads a file. Closed until somebody asks. */
export function technicalFacts({
  dataset,
  description,
  diagnostics,
  selection,
  source,
}: {
  readonly dataset: DatasetDescriptor
  readonly description: FileDescription
  readonly diagnostics?: SourceRangeDiagnostics | undefined
  readonly selection?: PlaneSelection | undefined
  readonly source: OpenedSourceDescriptor
}): readonly InfoFact[] {
  const { axes } = description
  const { metadata, spatialReference } = dataset
  return [
    { label: 'Reader', value: `${source.reader.id} ${source.reader.version}` },
    { label: 'Image', value: dataset.name ?? dataset.id },
    ...fact('Kind of image', metadata?.['kind']),
    { label: 'Number type', value: dataset.sampleType },
    ...axes.flatMap((axis) =>
      axis.locators.length === 0
        ? []
        : [{ label: `${axisName(axis)} scale`, value: axis.locators.join(', ') }],
    ),
    ...(spatialReference === undefined ? [] : spatialReferenceFacts(spatialReference)),
    ...fact('OME-Zarr version', source.metadata['omeNgffVersion']),
    ...fact('Zarr version', source.metadata['zarrFormat']),
    ...(selection === undefined || dataset.levels.length < 2
      ? []
      : [
          { label: 'Level', value: `${selection.resolutionLevel} of ${dataset.levels.length - 1}` },
        ]),
    ...(selection === undefined ? [] : levelFacts(metadata, selection.resolutionLevel)),
    ...channelFacts(metadata),
    ...networkFacts(diagnostics),
  ]
}
