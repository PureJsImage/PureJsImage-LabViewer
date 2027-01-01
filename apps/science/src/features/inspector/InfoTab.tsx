import type {
  OpenedDatasetDescriptor,
  OpenedSourceDescriptor,
  PlaneSelection,
  SourceRangeDiagnostics,
} from '@pji-workbench/contracts'
import { spatialReferenceFacts } from '@pji-workbench/contracts'
import { Icon } from '@pji-workbench/ui'
import { calibrationLabel, fileSize } from '../source/source-model.js'
/** What the file says about itself. */
export function InfoTab({
  diagnostics,
  opened,
  selection,
  source,
}: {
  readonly diagnostics: SourceRangeDiagnostics | undefined
  readonly opened: OpenedDatasetDescriptor
  readonly selection: PlaneSelection
  readonly source: OpenedSourceDescriptor
}) {
  return (
    <dl className="inspector-facts">
      <div>
        <dt>Dataset</dt>
        <dd>{opened.dataset.name ?? opened.dataset.id}</dd>
      </div>
      <div>
        <dt>Axes</dt>
        <dd>{opened.dataset.axes.map(({ id, length }) => `${id} ${length}`).join(' × ')}</dd>
      </div>
      {opened.dataset.axes.some(({ unit }) => unit !== undefined) ? (
        <div>
          <dt>Axis units</dt>
          <dd>
            {opened.dataset.axes
              .flatMap(({ id, unit }) => (unit === undefined ? [] : [`${id} (${unit})`]))
              .join(' · ')}
          </dd>
        </div>
      ) : null}
      <div>
        <dt>Calibration</dt>
        <dd>{calibrationLabel(opened)}</dd>
      </div>
      {opened.dataset.spatialReference === undefined
        ? null
        : spatialReferenceFacts(opened.dataset.spatialReference).map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
      <div>
        <dt>Source</dt>
        <dd>{source.reader.format}</dd>
      </div>
      {typeof source.metadata['omeNgffVersion'] === 'string' ? (
        <div>
          <dt>NGFF version</dt>
          <dd>{source.metadata['omeNgffVersion']}</dd>
        </div>
      ) : null}
      {typeof source.metadata['zarrFormat'] === 'number' ? (
        <div>
          <dt>Zarr version</dt>
          <dd>{String(source.metadata['zarrFormat'])}</dd>
        </div>
      ) : null}
      {typeof opened.dataset.metadata?.['kind'] === 'string' ? (
        <div>
          <dt>Dataset kind</dt>
          <dd>{opened.dataset.metadata['kind']}</dd>
        </div>
      ) : null}
      {source.source.kind.startsWith('ome-zarr') ? (
        <div>
          <dt>Selected level</dt>
          <dd>{String(selection.resolutionLevel)}</dd>
        </div>
      ) : null}
      {Array.isArray(opened.dataset.metadata?.['omeZarrLevels'])
        ? (opened.dataset.metadata['omeZarrLevels'] as readonly Readonly<Record<string, unknown>>[])
            .filter((level) => level['level'] === selection.resolutionLevel)
            .flatMap((level) => [
              <div key="logical-chunks">
                <dt>Logical chunks</dt>
                <dd>{JSON.stringify(level['logicalChunkShape'] ?? [])}</dd>
              </div>,
              <div key="outer-shards">
                <dt>Outer shards</dt>
                <dd>{JSON.stringify(level['storageChunkShape'] ?? [])}</dd>
              </div>,
              <div key="scale">
                <dt>Scale</dt>
                <dd>{JSON.stringify(level['scale'] ?? [])}</dd>
              </div>,
              <div key="translation">
                <dt>Translation</dt>
                <dd>{JSON.stringify(level['translation'] ?? [])}</dd>
              </div>,
              <div key="codecs">
                <dt>Codecs</dt>
                <dd>{Array.isArray(level['codecs']) ? level['codecs'].join(', ') : 'none'}</dd>
              </div>,
              <div key="shard-index">
                <dt>Shard index</dt>
                <dd>
                  {typeof level['shardIndexLocation'] === 'string'
                    ? level['shardIndexLocation']
                    : 'n/a'}
                </dd>
              </div>,
            ])
        : null}
      {(() => {
        const display = opened.dataset.metadata?.['omeZarrDisplay']
        const channels =
          typeof display === 'object' &&
          display !== null &&
          !Array.isArray(display) &&
          Array.isArray((display as { channels?: unknown }).channels)
            ? (display as { channels: readonly unknown[] }).channels
            : undefined
        if (channels === undefined) return null
        return channels.map((channel) => {
          const record =
            typeof channel === 'object' && channel !== null
              ? (channel as Readonly<Record<string, unknown>>)
              : {}
          const key =
            typeof record['label'] === 'string'
              ? record['label']
              : `channel-${String(record['index'] ?? record['color'] ?? 'omero')}`
          return (
            <div key={key}>
              <dt>OMERO channel {key}</dt>
              <dd>
                {typeof record['label'] === 'string' ? record['label'] : key}
                {typeof record['color'] === 'number'
                  ? ` #${record['color'].toString(16).padStart(6, '0')}`
                  : ''}
              </dd>
            </div>
          )
        })
      })()}
      {diagnostics?.omeZarrNetwork === undefined ? null : (
        <>
          <div>
            <dt>Object requests</dt>
            <dd>{String(diagnostics.omeZarrNetwork.objectRequests)}</dd>
          </div>
          <div>
            <dt>Range requests</dt>
            <dd>{String(diagnostics.omeZarrNetwork.rangeRequests)}</dd>
          </div>
          <div>
            <dt>Metadata bytes</dt>
            <dd>{fileSize(diagnostics.omeZarrNetwork.metadataBytesFetched)}</dd>
          </div>
          <div>
            <dt>Array bytes</dt>
            <dd>{fileSize(diagnostics.omeZarrNetwork.arrayBytesFetched)}</dd>
          </div>
          <div>
            <dt>Unique bytes</dt>
            <dd>{fileSize(diagnostics.uniqueBytes ?? diagnostics.omeZarrNetwork.uniqueBytes)}</dd>
          </div>
          <div>
            <dt>Cache bytes</dt>
            <dd>{fileSize(diagnostics.rangeCacheBytes)}</dd>
          </div>
          <div>
            <dt>Cache hits</dt>
            <dd>{String(diagnostics.rangeCacheHits)}</dd>
          </div>
          <div>
            <dt>Cancelled requests</dt>
            <dd>{String(diagnostics.omeZarrNetwork.abortedConsumers)}</dd>
          </div>
        </>
      )}
      <div>
        <dt>Data type</dt>
        <dd>{opened.dataset.sampleType}</dd>
      </div>
      <div>
        <dt>File size</dt>
        <dd>{fileSize(source.source.size)}</dd>
      </div>
    </dl>
  )
}

/** The Info tab before a file is open. */
export function InfoGuide() {
  return (
    <div className="inspector-guide">
      <h3>Working with an image</h3>
      <div>
        <Icon name="sliders" />
        <p>
          <strong>Check the scale</strong>Review pixel size and units before measuring. Uncalibrated
          images use pixels.
        </p>
      </div>
      <div>
        <Icon name="roi" />
        <p>
          <strong>Mark a region</strong>Use the tools above the image to draw a line or an area.
        </p>
      </div>
      <div>
        <Icon name="chart" />
        <p>
          <strong>Inspect the results</strong>View a line profile or run an analysis on the selected
          region.
        </p>
      </div>
    </div>
  )
}
