import {
  describeFile,
  type OpenedSourceDescriptor,
  type SeriesPreview,
} from '@pji-workbench/contracts'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { Icon, IconButton } from '@pji-workbench/ui'
import type { SourceLocator, SpectrumSelection } from '@pji-workbench/workspace'
import { useCallback, useEffect, useRef, useState } from 'react'
import { fileWords } from '../features/inspector/file-words.js'
import { companionCount, FileInfo } from '../features/inspector/InfoTab.js'
import { isCompanion, seriesPageRequest } from '../features/source/spectrum.js'
import type { PaperView } from './center-slots.js'
import { fileKind } from './open-file.js'
import { SpectrumPanel } from './SpectrumPanel.js'
import type { Panels } from './usePanels.js'

/** A file with spectra and no image. */
export interface SpectrumFile {
  readonly source: OpenedSourceDescriptor
  readonly locator?: SourceLocator
  /** The first samples of its first spectrum. */
  readonly preview: SeriesPreview
  /** False when its source is closed already. Then only these samples can be shown. */
  readonly isOpen: boolean
}

type SeriesSelection = Extract<SpectrumSelection, { kind: 'series' }>

/** Like a paper, the spectrum lies over the image. Its source stays open until it is closed. */
export function useSpectrumFile(
  client: ImagingWorkerClient,
  projectId: string,
  openInspector: Panels['openInspector'],
) {
  const [file, setFile] = useState<SpectrumFile>()
  const [selection, setSelection] = useState<SeriesSelection>()
  useEffect(() => {
    if (!file?.isOpen) return
    const { generation, sourceId } = file.source
    return () => void client.closeSource(sourceId, generation).catch(() => undefined)
  }, [client, file])

  const close = useCallback(() => setFile(undefined), [])
  const show = useCallback((next: SpectrumFile) => {
    const first = next.source.datasets.find(isCompanion)
    setFile(next)
    setSelection(first && { kind: 'series', datasetId: first.id, sample: 0 })
  }, [])

  // It is no part of a project. Another project starts without it.
  const project = useRef(projectId)
  useEffect(() => {
    if (project.current === projectId) return
    project.current = projectId
    close()
  }, [close, projectId])

  const spectra = file?.source.datasets.filter(isCompanion) ?? []
  const dataset = spectra.find(({ id }) => id === selection?.datasetId)
  const axis = dataset?.axes[0]
  const view: PaperView | undefined =
    file && selection && dataset && axis
      ? {
          name: file.source.source.name,
          kind: fileKind(file.source),
          page: (
            <div className="viewer-controls spectrum-file">
              <div className="plane-navigator">
                {file.isOpen && spectra.length > 1 ? (
                  <div className="plane-sources">
                    <select
                      aria-label="Spectrum of the file"
                      onChange={({ target }) =>
                        setSelection({ kind: 'series', datasetId: target.value, sample: 0 })
                      }
                      value={dataset.id}
                    >
                      {spectra.map(({ id, name }) => (
                        <option key={id} value={id}>
                          {name ?? id}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
                <FileSpectrum
                  axis={axis}
                  client={client}
                  file={file}
                  name={dataset === spectra[0] ? file.preview.name : (dataset.name ?? dataset.id)}
                  onChange={(next) => {
                    if (next?.kind === 'series') setSelection(next)
                    else {
                      close()
                      requestAnimationFrame(() =>
                        document.querySelector<HTMLElement>('.scientific-viewport canvas')?.focus(),
                      )
                    }
                  }}
                  preview={dataset === spectra[0] ? file.preview : undefined}
                  selection={selection}
                  tools={
                    <span className="viewport-toolbar__panel">
                      <IconButton label="Open the panel" onClick={() => openInspector('info')}>
                        <Icon name="panel" size={16} />
                      </IconButton>
                    </span>
                  }
                />
              </div>
            </div>
          ),
          panel: <SpectrumFileInfo dataset={dataset} file={file} />,
          status: null,
        }
      : undefined

  return { close, show, view } as const
}

export type SpectrumFiles = ReturnType<typeof useSpectrumFile>

function FileSpectrum({
  file,
  preview,
  selection,
  ...panel
}: Pick<Parameters<typeof SpectrumPanel>[0], 'axis' | 'client' | 'name' | 'onChange' | 'tools'> & {
  readonly file: SpectrumFile
  readonly preview: SeriesPreview | undefined
  readonly selection: SeriesSelection
}) {
  const request = file.isOpen ? seriesPageRequest(file.source, selection) : undefined
  const isFirst = preview !== undefined && (request?.start ?? 0) === 0
  return (
    <SpectrumPanel
      {...panel}
      first={isFirst ? { current: preview, ...(request ? { request } : {}) } : undefined}
      key={`${selection.datasetId} ${request?.start ?? 0}`}
      keys={false}
      onCite={undefined}
      pinnedRequest={undefined}
      plane={undefined}
      request={request}
      selection={selection}
      throughPlanes={false}
    />
  )
}

function SpectrumFileInfo({
  dataset,
  file: { locator, source },
}: {
  readonly dataset: OpenedSourceDescriptor['datasets'][number]
  readonly file: SpectrumFile
}) {
  // The description starts with the spectrum on the screen.
  const datasets = [dataset, ...source.datasets.filter(({ id }) => id !== dataset.id)]
  const description = describeFile({ datasets, reader: source.reader })
  if (description === undefined) return null
  return (
    <>
      <div className="panel-heading">
        <h2>Info</h2>
      </div>
      <div className="inspector-scroll">
        <FileInfo
          actions={[]}
          dataset={dataset}
          description={description}
          locator={locator}
          source={source}
          words={fileWords({
            companions: companionCount(locator),
            dataset,
            description,
            pixelSize: undefined,
            source,
          })}
        />
      </div>
    </>
  )
}
