import {
  type CitationCheck,
  type CitationContent,
  type EvidenceNumber,
  formatCount,
  formatSize,
  formatValue,
} from '@pji-workbench/contracts'
import { Button } from '@pji-workbench/ui'
import { type ReactNode, useRef } from 'react'
import { hasSameValue, numberName, numberText, verdictWords } from '../evidence/citation-words.js'
import { Facts } from '../measure/Facts.js'
import { Mark } from '../measure/marks.js'
import { shortHash } from './file-hash.js'
import { type LabBlock, readLabBlock } from './lab-block.js'
import type { CitationControls, OpenedCitation } from './useOpenedCitation.js'

/** One button that opens a file dialog. */
function FileButton({
  accept,
  children,
  label,
  onFile,
  variant = 'secondary',
}: {
  readonly accept?: string
  readonly children: ReactNode
  /** The name of the hidden field. */
  readonly label: string
  readonly onFile: (file: File) => void
  readonly variant?: 'primary' | 'secondary'
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <Button onClick={() => input.current?.click()} variant={variant}>
        {children}
      </Button>
      <input
        accept={accept}
        aria-label={label}
        hidden
        onChange={(event) => {
          const [file] = event.target.files ?? []
          // The same file can be chosen again after a change on the disk.
          event.target.value = ''
          if (file !== undefined) onFile(file)
        }}
        ref={input}
        type="file"
      />
    </>
  )
}

/** The button that stands in the Measure tab at all times. */
export function OpenCitationButton({ onOpen }: { readonly onOpen: (file: File) => void }) {
  return (
    <FileButton accept=".json,application/json" label="Citation file" onFile={onOpen}>
      Open a citation…
    </FileButton>
  )
}

function placeText({ page, place }: CitationContent): readonly string[] {
  const round = (value: number) => Number(value.toFixed(1))
  const { height, width, x, y } = place
  const unit = page === undefined ? 'px' : 'pt'
  return [
    ...(page === undefined ? [] : [`page ${page}`]),
    `${round(x)}, ${round(y)} ${unit}`,
    formatSize(round(width), round(height), unit),
  ]
}

const samplesText = (number: EvidenceNumber | undefined): string => {
  if (number?.samples === undefined) return 'none'
  const { missing, valid } = number.samples
  return `${formatCount(valid)}${missing === 0 ? '' : `, ${formatCount(missing)} missing`}`
}

function CompareTable({
  check,
  content,
  file,
  sha256,
}: {
  readonly check: CitationCheck
  readonly content: CitationContent
  readonly file: File
  readonly sha256: string | undefined
}) {
  const { cited, placeFound, present } = check
  const isSame = check.checks.value === true || hasSameValue(check)
  const isSameText =
    cited !== undefined &&
    present !== undefined &&
    !isSame &&
    numberText(cited) === numberText(present)
  const planes = Object.entries(content.at)
  return (
    <table className="measure-compare">
      <thead>
        <tr>
          <td />
          <th scope="col">Cited</th>
          <th scope="col">This file</th>
        </tr>
      </thead>
      <tbody>
        {cited === undefined ? null : (
          <tr data-different={!isSame || cited.unit !== present?.unit} data-main="true">
            <th scope="row">{content.stored === true ? 'Stored count' : numberName(cited)}</th>
            {/* Two numbers that differ behind the fourth digit are shown with all digits. */}
            <td>{numberText(cited, isSameText)}</td>
            <td>{present === undefined ? 'none' : numberText(present, isSameText)}</td>
          </tr>
        )}
        {samplesText(cited) === samplesText(present) || present === undefined ? null : (
          <tr data-different="true">
            <th scope="row">Samples</th>
            <td>{samplesText(cited)}</td>
            <td>{samplesText(present)}</td>
          </tr>
        )}
        <tr data-different={!check.checks.file}>
          <th scope="row">SHA-256</th>
          <td>
            <code title={content.file.sha256}>{shortHash(content.file.sha256)}</code>
          </td>
          <td>
            {sha256 === undefined ? (
              check.checks.file ? (
                'the same'
              ) : (
                'another one'
              )
            ) : (
              <code title={sha256}>{shortHash(sha256)}</code>
            )}
          </td>
        </tr>
        <tr>
          <th scope="row">Name</th>
          <td>{content.file.name ?? 'none'}</td>
          <td>{file.name}</td>
        </tr>
        <tr>
          <th scope="row">Bytes</th>
          <td>{formatCount(content.file.bytes)}</td>
          <td>{formatCount(file.size)}</td>
        </tr>
        <tr>
          <th scope="row">Place</th>
          <td>
            {placeText(content).map((line) => (
              <div key={line}>{line}</div>
            ))}
            {planes.map(([axis, index]) => (
              <div key={axis}>
                {axis} {formatCount(index + 1)}
              </div>
            ))}
          </td>
          <td>{placeFound ? 'same place' : 'not in this file'}</td>
        </tr>
      </tbody>
    </table>
  )
}

/** The block of the Lab in a citation. Nobody checks it, and the words say so. */
function LabFacts({ lab }: { readonly lab: LabBlock }) {
  const { credit, kind, pixelSize, region } = lab
  const size =
    pixelSize === undefined
      ? undefined
      : pixelSize.across === pixelSize.down && pixelSize.unitDown === undefined
        ? formatValue(pixelSize.across, pixelSize.unit)
        : pixelSize.unitDown === undefined
          ? formatSize(pixelSize.across, pixelSize.down, pixelSize.unit)
          : `${formatValue(pixelSize.across, pixelSize.unit)} across, ${formatValue(pixelSize.down, pixelSize.unitDown)} down`
  return (
    <>
      <Facts
        facts={[
          { label: 'Kind', value: kind },
          ...(region === undefined ? [] : [{ label: 'Region', value: region }]),
        ]}
      />
      {/* A reference is a sentence and no value, so it is read from the left. */}
      {credit === undefined ? null : (
        <p>
          <span className="measure-note">Credit</span> {credit}
        </p>
      )}
      <p className="measure-note">
        {size === undefined
          ? 'Written by the Lab, not checked.'
          : `Pixel size ${size}${pixelSize?.from === 'person' ? ', set by a person' : ''}, written by the Lab, not checked.`}
      </p>
    </>
  )
}

function About({
  children,
  citation,
}: {
  readonly children?: ReactNode
  readonly citation: Extract<OpenedCitation, { content: CitationContent }>
}) {
  const lab = readLabBlock(citation.content.lab)
  return (
    <div className="measure-section">
      <h4>Citation</h4>
      <Facts
        facts={[
          { label: 'Saved as', value: citation.savedAs },
          { label: 'Made with', value: citation.content.madeBy },
        ]}
      />
      {lab === undefined ? null : <LabFacts lab={lab} />}
      {children}
    </div>
  )
}

/**
 * One opened citation and the answer of the library. It is a question about a file, so nothing of it
 * enters the project.
 */
export function CitationPanel({
  controls,
  onShowPlace,
}: {
  readonly controls: CitationControls
  /** Given when the cited plane is in the open file and not on the screen. */
  readonly onShowPlace?: (() => void) | undefined
}) {
  const { chooseFile, citation, close, open, openExample } = controls
  if (citation === undefined) return null
  const closing = <Button onClick={close}>Close citation</Button>
  const choosing = (words: string, variant: 'primary' | 'secondary' = 'primary') => (
    <FileButton label="Cited file" onFile={(file) => void chooseFile(file)} variant={variant}>
      {words}
    </FileButton>
  )
  const body = ((): ReactNode => {
    switch (citation.state) {
      case 'reading':
        return <p role="status">Reading the citation…</p>
      case 'not-a-citation':
      case 'newer-format':
        return (
          <>
            <p role="alert">{citation.reason}</p>
            <div className="measure-buttons">
              <OpenCitationButton onOpen={(file) => void open(file)} />
              {closing}
            </div>
          </>
        )
      case 'file-needed': {
        const { bytes, name } = citation.content.file
        return (
          <>
            <p role="status">
              This citation needs {name ?? 'a file without a name'},{' '}
              <span className="measure-number">{formatCount(bytes)} bytes</span>.
            </p>
            <div className="measure-buttons">
              {citation.example === undefined || !controls.canOpen ? null : (
                <Button onClick={openExample} variant="primary">
                  Open the example
                </Button>
              )}
              {choosing(
                'Choose the file',
                citation.example === undefined || !controls.canOpen ? 'primary' : 'secondary',
              )}
              {closing}
            </div>
            <About citation={citation} />
          </>
        )
      }
      case 'checking':
        return (
          <div className="measure-state">
            <p role="status">Checking the number against the file…</p>
            <Button onClick={close}>Cancel</Button>
          </div>
        )
      case 'unreadable':
        return (
          <>
            <p role="alert">This file could not be read, so nothing was checked.</p>
            {citation.reason === '' ? null : <p className="measure-note">{citation.reason}</p>}
            <div className="measure-buttons">
              {choosing('Choose another file')}
              {closing}
            </div>
            <About citation={citation} />
          </>
        )
      default: {
        const { check, checked, content, state } = citation
        const { text, title } = verdictWords(check)
        return (
          <>
            <h3 className="measure-verdict" data-verdict={state}>
              <Mark name={state === 'yes' ? 'check' : 'warning'} />
              <span role={state === 'yes' ? 'status' : 'alert'}>{title}</span>
            </h3>
            <p>{text}</p>
            <CompareTable
              check={check}
              content={content}
              file={checked.file}
              sha256={checked.sha256}
            />
            {state === 'yes' && check.checks.pixels !== false ? null : (
              <p className="measure-note">The library says: {check.reason}</p>
            )}
            {check.notes.map((note) => (
              <p className="measure-note" key={note}>
                {note}
              </p>
            ))}
            <div className="measure-buttons">
              {state === 'yes' ? null : choosing('Choose another file')}
              {onShowPlace === undefined ? null : (
                <Button onClick={onShowPlace}>Show the cited place</Button>
              )}
              {closing}
            </div>
            <About citation={citation}>
              {state === 'yes' ? null : (
                <p className="measure-note">
                  You can look at this file and measure it. New measurements belong to this file,
                  not to the citation.
                </p>
              )}
            </About>
          </>
        )
      }
    }
  })()
  return (
    <section aria-label="Opened citation" className="measure-section measure-opened">
      {body}
    </section>
  )
}
