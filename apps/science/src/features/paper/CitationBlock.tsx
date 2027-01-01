import { formatCount } from '@pji-workbench/contracts'
import { Button } from '@pji-workbench/ui'

import { verdictWords } from '../evidence/citation-words.js'
import { PaperIcon } from './paper-icons.js'
import type { OpenedCitation, PaperSession } from './paper-session.js'
import {
  labBlock,
  lengthText,
  PAGE_REGION,
  problemText,
  STORED_PICTURE,
  sizeText,
} from './paper-words.js'

const MOODS = { yes: 'good', unclear: 'doubt', no: 'bad' } as const
const SIGNS = { good: 'good', doubt: 'warning', bad: 'bad' } as const

/** A saved citation and what the library says about this file. */
export function CitationBlock({
  citation,
  onChooseFile,
  session,
}: {
  readonly citation: OpenedCitation
  readonly onChooseFile: (() => void) | undefined
  readonly session: PaperSession
}) {
  const { answer, content, name } = citation
  const lab = labBlock(content.lab)
  const kind = content.page === undefined ? STORED_PICTURE : PAGE_REGION
  const close = <Button onClick={() => session.closeCitation()}>Close citation</Button>
  if (answer.state === 'checking')
    return (
      <div className="paper-block">
        <p className="paper-state" role="status">
          <span>Checking the cited place in this file…</span>
        </p>
        <div className="paper-buttons">
          <Button onClick={() => session.closeCitation()}>Cancel</Button>
        </div>
      </div>
    )
  if (answer.state === 'failed')
    return (
      <div className="paper-block">
        <p className="paper-state" data-mood="bad" role="alert">
          <PaperIcon name="bad" />
          <span>Nothing was checked</span>
        </p>
        <p className="paper-note">
          {problemText(answer.code)} {answer.reason}
        </p>
        <div className="paper-buttons">{close}</div>
      </div>
    )
  const { check } = answer
  const mood = MOODS[check.verdict]
  const { title, text } = verdictWords(check, kind.toLowerCase())
  const { file: same, pixels, words } = check.checks
  const { paper } = session
  const rows: readonly (readonly [string, string, string, boolean])[] = [
    ['SHA-256', `${content.file.sha256.slice(0, 8)}…`, same ? 'the same' : 'different', !same],
    ['Name', content.file.name ?? 'not given', paper.name, false],
    [
      'Bytes',
      formatCount(content.file.bytes),
      formatCount(paper.bytes),
      content.file.bytes !== paper.bytes,
    ],
    ...(content.page === undefined
      ? []
      : ([
          [
            'Page',
            String(content.page),
            check.placeFound ? 'same place' : 'no such place',
            !check.placeFound,
          ],
        ] as const)),
    ...(words === undefined
      ? []
      : ([['Words', 'as cited', words ? 'the same' : 'different', !words]] as const)),
    [
      'Pixels',
      'as cited',
      pixels === undefined ? 'not compared' : pixels ? 'the same' : 'different',
      pixels === false,
    ],
  ]
  return (
    <div className="paper-block">
      <p
        className="paper-state"
        data-mood={mood}
        data-verdict={check.verdict}
        role={mood === 'good' ? 'status' : 'alert'}
      >
        <PaperIcon name={SIGNS[mood]} />
        <span>{title}</span>
      </p>
      <p>{text}</p>
      {check.verdict === 'yes' && pixels === true ? null : (
        <p className="paper-note">The library says: {check.reason}</p>
      )}
      <table className="paper-compare">
        <thead>
          <tr>
            <td />
            <th scope="col">Cited</th>
            <th scope="col">This file</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, cited, present, differs]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{cited}</td>
              <td data-differs={differs ? 'true' : undefined}>{present}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {check.area ? (
        <p className="paper-note">
          {sizeText(check.area)}, {lengthText(check.area.x)} from the left and{' '}
          {lengthText(check.area.y)} from the top.
        </p>
      ) : null}
      <div className="paper-buttons">
        {check.verdict === 'yes' || !onChooseFile ? null : (
          <Button onClick={onChooseFile} variant="primary">
            Choose another file
          </Button>
        )}
        {check.placeFound ? (
          <Button onClick={() => session.showCited()}>Show the cited place</Button>
        ) : null}
        {close}
      </div>
      <h3 className="paper-label">Citation</h3>
      <dl className="paper-rows">
        <div>
          <dt>Saved as</dt>
          <dd>{name}</dd>
        </div>
        <div>
          <dt>Made with</dt>
          <dd>{content.madeBy}</dd>
        </div>
        {lab.name ? (
          <div>
            <dt>Name</dt>
            <dd>{lab.name}</dd>
          </div>
        ) : null}
      </dl>
      {lab.credit ? <p className="paper-note">{lab.credit}</p> : null}
      {lab.name || lab.credit ? (
        <p className="paper-note">Name and credit were written by the Lab. They are not checked.</p>
      ) : null}
    </div>
  )
}
