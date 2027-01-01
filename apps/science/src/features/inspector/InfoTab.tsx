import type {
  FileDescription,
  OpenedDatasetDescriptor,
  OpenedSourceDescriptor,
  PlaneSelection,
  SourceRangeDiagnostics,
} from '@pji-workbench/contracts'
import { describeFile, formatCount } from '@pji-workbench/contracts'
import { enabledExampleScenarios } from '@pji-workbench/test-corpus'
import { Button, Icon } from '@pji-workbench/ui'
import type { CalibrationOverride, SourceLocator } from '@pji-workbench/workspace'
import { useMemo } from 'react'
import { pixelSizeText, printResolutionText } from '../../app/open-file.js'
import { exampleOfFile } from '../examples/example-model.js'
import { Facts } from '../measure/Facts.js'
import { creditOf } from '../paper/example-paper.js'
import { Details } from './Details.js'
import { type FileWords, fileWords } from './file-words.js'
import { headerFields, MAX_HEADER_FIELDS } from './header-fields.js'
import { technicalFacts } from './technical-facts.js'

/** One thing that a person can do next with this file. */
export interface InfoAction {
  readonly label: string
  readonly onSelect: () => void
}

/** Who made an example of the Lab, its license and a link to its record. */
function ExampleSource({ locator }: { readonly locator: SourceLocator }) {
  const examples = enabledExampleScenarios()
  const example =
    locator.kind === 'sample'
      ? examples.find(({ id }) => id === locator.sampleId)
      : locator.kind === 'bundled'
        ? exampleOfFile(examples, ({ path }) => path === locator.path)
        : undefined
  if (example === undefined) return null
  const { attribution, citation, name, url } = example.license
  return (
    <section aria-label="Source" className="info-section">
      <h3>Source</h3>
      <p>{example.summary}</p>
      <p>{creditOf(example).short}</p>
      <p className="info-links">
        <a href={url} rel="noreferrer" target="_blank">
          {name}
        </a>
        {citation === undefined ? null : (
          <a href={citation} rel="noreferrer" target="_blank">
            Open the page of the data
          </a>
        )}
      </p>
      <Details summary="Full credit">{() => <p>{attribution}</p>}</Details>
    </section>
  )
}

/** The fields of the header with their own names, as the file gives them. */
function HeaderFields({
  dataset,
  source,
}: {
  readonly dataset: OpenedDatasetDescriptor['dataset']
  readonly source: OpenedSourceDescriptor
}) {
  const fields = useMemo(() => headerFields(source, dataset), [dataset, source])
  if (fields.length === 0) return <p>The Lab gets no header fields from this format.</p>
  return (
    <>
      <dl className="info-fields">
        {fields.slice(0, MAX_HEADER_FIELDS).map(({ label, value }) => (
          <div key={`${label}\n${value}`}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {fields.length > MAX_HEADER_FIELDS ? (
        <p>
          The first {formatCount(MAX_HEADER_FIELDS)} of {formatCount(fields.length)} fields.
        </p>
      ) : null}
    </>
  )
}

/** What a file is, in the order in which a person asks. Also used for a file without an image. */
export function FileInfo({
  actions,
  dataset,
  description,
  diagnostics,
  locator,
  selection,
  source,
  words,
}: {
  readonly actions: readonly InfoAction[]
  readonly dataset: OpenedDatasetDescriptor['dataset']
  readonly description: FileDescription
  readonly diagnostics?: SourceRangeDiagnostics | undefined
  readonly locator: SourceLocator | undefined
  readonly selection?: PlaneSelection | undefined
  readonly source: OpenedSourceDescriptor
  readonly words: FileWords
}) {
  const steps = words.axes.some(({ step }) => step !== '')
  return (
    <div className="info inspector-content" data-testid="file-info">
      <section aria-label="File" className="info-section">
        <h2>{words.title}</h2>
        <p>{words.about}</p>
      </section>
      <section aria-label="Axes" className="info-section">
        <h3>Axes</h3>
        <table className="info-axes">
          <thead>
            <tr>
              <th scope="col">Axis</th>
              <th scope="col">Length</th>
              {steps ? <th scope="col">Step</th> : null}
            </tr>
          </thead>
          <tbody>
            {words.axes.map(({ id, length, name, step }) => (
              <tr key={id}>
                <th scope="row">{name}</th>
                <td>{length}</td>
                {steps ? <td>{step}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
        {words.axisNotes.map((note) => (
          <p className="info-note" key={note}>
            {note}
          </p>
        ))}
      </section>
      <section aria-label="Values" className="info-section">
        <h3>Values</h3>
        <Facts facts={words.values} />
      </section>
      {actions.length === 0 ? null : (
        <section aria-label="What you can do next" className="info-section">
          <h3>What you can do next</h3>
          <div className="info-buttons">
            {actions.map(({ label, onSelect }) => (
              <Button key={label} onClick={onSelect}>
                {label}
              </Button>
            ))}
          </div>
        </section>
      )}
      {locator === undefined ? null : <ExampleSource locator={locator} />}
      <section aria-label="Details" className="info-section">
        <Details key={`fields ${source.sourceId}`} summary="All fields of the file header">
          {() => <HeaderFields dataset={dataset} source={source} />}
        </Details>
        <Details key={`technical ${source.sourceId}`} summary="Technical details">
          {() => (
            <Facts
              facts={technicalFacts({ dataset, description, diagnostics, selection, source })}
            />
          )}
        </Details>
      </section>
    </div>
  )
}

/** The companions of a local file. Other kinds of sources do not have a number for them. */
export function companionCount(locator: SourceLocator | undefined): number | undefined {
  if (locator?.kind === 'local') return locator.companionNames.length
  return locator?.kind === 'bundled' ? 0 : undefined
}

/** The Info tab of an image. */
export function InfoTab({
  calibration,
  dataset,
  diagnostics,
  locator,
  onMeasure,
  onPixelSize,
  onShowImages,
  onSpectrum,
  selection,
  source,
}: {
  /** The pixel size that a person set. */
  readonly calibration: CalibrationOverride | undefined
  /** With that pixel size. Without one, as the file has it. */
  readonly dataset: OpenedDatasetDescriptor['dataset']
  readonly diagnostics: SourceRangeDiagnostics | undefined
  readonly locator: SourceLocator | undefined
  readonly onMeasure: () => void
  readonly onPixelSize: () => void
  readonly onShowImages: () => void
  /** Missing when a spectrum is open already, or when none can be read. */
  readonly onSpectrum: (() => void) | undefined
  readonly selection: PlaneSelection
  readonly source: OpenedSourceDescriptor
}) {
  const description = useMemo(
    () => describeFile(source, { dataset, selection }, calibration?.axisIds),
    [calibration, dataset, selection, source],
  )
  const words = useMemo(() => {
    if (description === undefined) return undefined
    const dpi = description.pixelSize?.dpi
    return fileWords({
      companions: companionCount(locator),
      dataset,
      description,
      pixelSize: dpi
        ? printResolutionText(dpi)
        : pixelSizeText(dataset.axes, selection.displayAxes),
      source,
    })
  }, [dataset, description, locator, selection, source])
  if (description === undefined || words === undefined) return null
  const actions = description.next.flatMap((next): readonly InfoAction[] => {
    switch (next) {
      case 'show-all-images':
        return [{ label: 'Show all images', onSelect: onShowImages }]
      case 'read-spectrum':
        return onSpectrum === undefined ? [] : [{ label: 'Read a spectrum', onSelect: onSpectrum }]
      case 'set-pixel-size':
        return [{ label: 'Set pixel size…', onSelect: onPixelSize }]
      default:
        return [{ label: 'Measure a region', onSelect: onMeasure }]
    }
  })
  return (
    <FileInfo
      actions={actions}
      dataset={dataset}
      description={description}
      diagnostics={diagnostics}
      locator={locator}
      selection={selection}
      source={source}
      words={words}
    />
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
