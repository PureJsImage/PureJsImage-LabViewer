import { formatCount } from '@pji-workbench/contracts'
import { Button } from '@pji-workbench/ui'

import { Rows } from './PlaceTab.js'
import type { PaperSession } from './paper-session.js'
import type { PaperCredit } from './paper-view-types.js'
import { drawingNotesTitle, NOT_IN_A_PROJECT, pageNotes, sizeText } from './paper-words.js'
import { usePaperState } from './usePaperState.js'

export function PaperInfoTab({
  credit,
  onClose,
  session,
}: {
  readonly credit: PaperCredit | undefined
  readonly onClose: () => void
  readonly session: PaperSession
}) {
  const page = usePaperState(session, ({ stage }) => stage.page)
  const contents = usePaperState(session, (state) => state.contents)
  const notes = usePaperState(session, (state) => state.notes)
  const { paper } = session
  const words = pageNotes(contents?.pages[page.page - 1])
  return (
    <>
      <div className="paper-block">
        <h2 className="paper-title">{paper.name}</h2>
        <Rows>
          {[
            ['Kind', 'Paper, PDF'],
            ['Size', `${formatCount(paper.bytes)} bytes`],
            ['Pages', formatCount(paper.pages.length)],
            contents
              ? ['Stored pictures', formatCount(contents.pictures.length + contents.omitted)]
              : undefined,
          ]}
        </Rows>
      </div>
      <div className="paper-block">
        <h3 className="paper-label">Page {page.page}</h3>
        <Rows>{[['Size of the page', sizeText({ x: 0, y: 0, ...page })]]}</Rows>
        {page.rotation === 0 ? null : (
          <p className="paper-note">
            The file turns this page by {page.rotation}°, and the Lab shows it that way.
          </p>
        )}
        {words.map((note) => (
          <p className="paper-note" key={note}>
            {note}
          </p>
        ))}
        {notes.length === 0 ? null : (
          <>
            <p>{drawingNotesTitle(notes.map(({ kind }) => kind))}.</p>
            <ul className="paper-drawing-notes">
              {notes.map(({ kind, count }) => (
                <li key={kind}>
                  {kind}
                  {count > 1 ? `, ${formatCount(count)} times` : ''}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      {credit ? (
        <div className="paper-block">
          <h3 className="paper-label">Source</h3>
          <p>{credit.full}</p>
          <div className="paper-links">
            {credit.url ? (
              <a href={credit.url} rel="noreferrer" target="_blank">
                Open the page of the publisher
              </a>
            ) : null}
            <a href={credit.licenseUrl} rel="noreferrer" target="_blank">
              License
            </a>
          </div>
        </div>
      ) : null}
      <div className="paper-block">
        <p className="paper-note">{NOT_IN_A_PROJECT}</p>
        <div className="paper-buttons">
          <Button onClick={onClose}>Close paper</Button>
        </div>
      </div>
    </>
  )
}
