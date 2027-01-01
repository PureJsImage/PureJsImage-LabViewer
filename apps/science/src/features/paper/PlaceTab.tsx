import { formatCount, type PageArea, type PaperPicture } from '@pji-workbench/contracts'
import { Button, CopyButton, Icon } from '@pji-workbench/ui'
import { type ReactNode, useEffect, useMemo, useState } from 'react'

import { CitationBlock } from './CitationBlock.js'
import { CompareBlock } from './CompareBlock.js'
import { PaperThumbnail } from './PaperThumbnail.js'
import type { PaperComparison } from './paper-comparison.js'
import { PaperIcon } from './paper-icons.js'
import { citationFile, pngOf, saveFile } from './paper-output.js'
import { type Choice, codeOf, type PaperSession, pageOf, sheetOf } from './paper-session.js'
import type { PaperCredit } from './paper-view-types.js'
import {
  choiceName,
  citedText,
  fileNameFor,
  lengthText,
  NOT_THE_INSTRUMENT_FILE,
  NOTHING_CHOSEN,
  PAGE_REGION,
  pageNotes,
  pagesText,
  pictureText,
  pixelsText,
  problemText,
  STORED_PICTURE,
  sizeText,
  textBelow,
  WHAT_A_PICTURE_IS,
  WHAT_A_REGION_IS,
  wordsIn,
} from './paper-words.js'
import { areaBetween, holds, millimetres, pointsOf } from './sheet.js'
import { usePaperState } from './usePaperState.js'

export function Rows({
  children,
}: {
  readonly children: readonly (readonly [name: string, value: ReactNode] | undefined)[]
}) {
  return (
    <dl className="paper-rows">
      {children.map((row) =>
        row ? (
          <div key={row[0]}>
            <dt>{row[0]}</dt>
            <dd>{row[1]}</dd>
          </div>
        ) : null,
      )}
    </dl>
  )
}

/** The smallest stored picture that holds the whole region. */
function pictureBehind(
  choice: Choice,
  pictures: readonly PaperPicture[] | undefined,
): { readonly entry: PaperPicture; readonly copy: number } | undefined {
  if (choice.kind !== 'page-region') return undefined
  let found: { entry: PaperPicture; copy: number; size: number } | undefined
  for (const entry of pictures ?? [])
    for (const { page, picture, area } of entry.places) {
      const size = area.width * area.height
      if (page !== choice.page || !holds(area, choice.area, 0.75)) continue
      if (!found || size < found.size) found = { entry, copy: picture, size }
    }
  return found
}

const FIELDS = [
  ['x', 'Left'],
  ['y', 'Top'],
  ['width', 'Width'],
  ['height', 'Height'],
] as const

/** Numbers for the region: millimetres on a page, pixels in a stored picture. */
function PositionFields({
  area,
  session,
}: {
  readonly area: PageArea
  readonly session: PaperSession
}) {
  const stage = usePaperState(session, (state) => state.stage)
  const [typed, setTyped] = useState<Partial<Record<keyof PageArea, string>>>({})
  const page = stage.kind === 'page'
  const unit = page ? 'mm' : 'px'
  const shown = (key: keyof PageArea): string =>
    typed[key] ?? (page ? millimetres(area[key]).toFixed(1) : String(area[key]))
  const use = (key: keyof PageArea): void => {
    const text = typed[key]
    setTyped(({ [key]: _, ...rest }) => rest)
    const number = Number(text?.replace(',', '.'))
    if (text === undefined || text.trim() === '' || !Number.isFinite(number)) return
    const value = page ? pointsOf(number) : Math.round(number)
    const next = {
      ...area,
      [key]: key === 'width' || key === 'height' ? Math.max(1, value) : value,
    }
    const sheet = sheetOf(stage)
    const x = Math.max(0, Math.min(sheet.width - 1, next.x))
    const y = Math.max(0, Math.min(sheet.height - 1, next.y))
    session.chooseArea(areaBetween(sheet, { x, y }, { x: x + next.width, y: y + next.height }))
  }
  return (
    <div className="paper-fields">
      {FIELDS.map(([key, name]) => (
        <label key={key}>
          <span>{name}</span>
          <input
            inputMode="decimal"
            onBlur={() => use(key)}
            onChange={(event) => {
              const { value } = event.target
              setTyped((current) => ({ ...current, [key]: value }))
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') use(key)
            }}
            value={shown(key)}
          />
          <span>{unit}</span>
        </label>
      ))}
    </div>
  )
}

function CiteBlock({
  choice,
  credit,
  session,
}: {
  readonly choice: Choice
  readonly credit: PaperCredit | undefined
  readonly session: PaperSession
}) {
  const cite = usePaperState(session, (state) => state.cite)
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState<string>()
  // biome-ignore lint/correctness/useExhaustiveDependencies: another place has nothing copied yet.
  useEffect(() => {
    setCopied(false)
    setSaving(undefined)
  }, [choice])
  const savePixels = (): void => {
    setSaving('Making the picture…')
    session
      .pixelsOf(choice, new AbortController().signal)
      .then(pngOf)
      .then((blob) => {
        saveFile(`${fileNameFor(session.paper.name, choice)}.png`, blob)
        setSaving(undefined)
      })
      .catch((error: unknown) => setSaving(problemText(codeOf(error))))
  }
  const pixels = (
    <Button onClick={savePixels} disabled={saving === 'Making the picture…'}>
      <Icon name="download" size={16} /> Save as PNG
    </Button>
  )
  const note = saving ? (
    <p className="paper-note" role="status">
      {saving}
    </p>
  ) : null
  if (cite.state === 'checking')
    return (
      <div className="paper-block">
        <p className="paper-state" role="status">
          <span>
            Checking the {choice.kind === 'page-region' ? 'region' : 'picture'} against the file…
          </span>
        </p>
        <div className="paper-buttons">
          <Button onClick={() => session.cancelCite()}>Cancel</Button>
        </div>
      </div>
    )
  const answer = cite.state === 'done' ? cite.answer : undefined
  const citation = answer?.citation
  if (!answer || !citation)
    return (
      <div className="paper-block">
        {cite.state === 'failed' || answer ? (
          <>
            <p className="paper-state" data-mood="bad" role="alert">
              <PaperIcon name="bad" />
              <span>No citation was made</span>
            </p>
            <p className="paper-note">
              {cite.state === 'failed'
                ? cite.code === 'CANNOT_CITE'
                  ? 'The library cannot name this place in a citation. Choose a smaller or another region.'
                  : problemText(cite.code)
                : 'The second reading of the file gave another result.'}{' '}
              {cite.state === 'failed' ? cite.reason : answer?.check.reason}
            </p>
          </>
        ) : null}
        <div className="paper-buttons">
          <Button onClick={() => session.startCite()} variant="primary">
            {cite.state === 'failed' ? 'Try again' : 'Cite'}
          </Button>
          {pixels}
        </div>
        {note}
      </div>
    )
  const { check } = answer
  const { content } = check
  const text = citedText({ choice, paper: session.paper, content, credit: credit?.full })
  const place =
    choice.kind === 'page-region'
      ? `page ${choice.page} of ${session.pageCount}`
      : pagesText({
          ...choice.entry,
          places: choice.entry.places.filter(({ picture }) => picture === choice.copy),
        }).replace(/^On p/u, 'p')
  return (
    <div className="paper-block">
      {check.verdict === 'yes' ? (
        <p className="paper-state" data-mood="good" role="status">
          <PaperIcon name="good" />
          <span>Citation checked against the file</span>
        </p>
      ) : (
        <>
          <p className="paper-state" data-mood="doubt" role="status">
            <PaperIcon name="warning" />
            <span>The citation could not be checked completely</span>
          </p>
          <p className="paper-note">{check.reason} You can save it, or choose a smaller region.</p>
        </>
      )}
      <Rows>
        {[
          [
            'File',
            <>
              {session.paper.name}
              <small>{formatCount(session.paper.bytes)} bytes</small>
            </>,
          ],
          [
            'SHA-256',
            <code key="sha" title={content.file.sha256}>
              {content.file.sha256.slice(0, 12)}…
            </code>,
          ],
          [
            'Place',
            choice.kind === 'page-region' ? (
              <>
                {place}
                <small>in whole pixels of the page</small>
              </>
            ) : (
              place
            ),
          ],
        ]}
      </Rows>
      <div className="paper-buttons">
        <Button
          onClick={() =>
            saveFile(
              `${fileNameFor(session.paper.name, choice)}.citation.json`,
              citationFile(citation, choice, credit?.full),
            )
          }
          variant="primary"
        >
          <Icon name="download" size={16} /> Save citation
        </Button>
        <Button
          onClick={() =>
            void navigator.clipboard.writeText(text).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          <Icon name={copied ? 'check' : 'copy'} size={16} /> {copied ? 'Copied' : 'Copy as text'}
        </Button>
        {pixels}
      </div>
      {note}
    </div>
  )
}

function Words({ label, text }: { readonly label: string; readonly text: string }) {
  if (text === '') return null
  return (
    <div className="paper-block">
      <div className="paper-heading">
        <h3 className="paper-label">{label}</h3>
        <CopyButton label={`Copy: ${label}`} text={text} />
      </div>
      <p className="paper-words">{text}</p>
      <p className="paper-note">Raised and lowered characters are written on the line.</p>
    </div>
  )
}

function ChosenPlace({
  choice,
  comparison,
  credit,
  session,
}: {
  readonly choice: Choice
  readonly comparison: PaperComparison
  readonly credit: PaperCredit | undefined
  readonly session: PaperSession
}) {
  const stage = usePaperState(session, (state) => state.stage)
  const contents = usePaperState(session, (state) => state.contents)
  const text = usePaperState(session, (state) => state.text)
  const [editing, setEditing] = useState(false)
  const behind = useMemo(() => pictureBehind(choice, contents?.pictures), [choice, contents])
  const copyPlace =
    choice.kind === 'stored-picture'
      ? choice.entry.places.find(({ picture }) => picture === choice.copy)
      : undefined
  const region = choice.kind === 'page-region' ? choice.area : choice.region
  const page = pageOf(choice)
  const open = stage.kind === 'page' ? stage.page.page : undefined
  const onStage =
    choice.kind === 'page-region'
      ? open === choice.page
      : stage.kind === 'picture' && stage.copy === choice.copy
  const area = choice.kind === 'page-region' ? choice.area : copyPlace?.area
  const shownPicture = choice.kind === 'stored-picture' ? choice.copy : behind?.copy
  useEffect(() => {
    session.wantPictures(shownPicture === undefined ? [] : [shownPicture])
  }, [session, shownPicture])
  return (
    <>
      <div className="paper-block">
        <div className="paper-heading">
          <h2 className="paper-title">
            {choice.kind === 'page-region'
              ? choiceName(choice)
              : region
                ? 'Region of a stored picture'
                : pixelsText(choice.entry)}
          </h2>
          <span className="paper-chip">
            {choice.kind === 'page-region' ? PAGE_REGION : STORED_PICTURE}
          </span>
        </div>
        <p className="paper-note">
          {choice.kind === 'page-region' ? WHAT_A_REGION_IS : WHAT_A_PICTURE_IS}
        </p>
        {choice.kind === 'page-region' ? (
          <Rows>
            {[
              ['Size on the page', sizeText(choice.area)],
              ['From the left', lengthText(choice.area.x)],
              ['From the top', lengthText(choice.area.y)],
            ]}
          </Rows>
        ) : (
          <Rows>
            {[
              region ? ['Region', pixelsText(region)] : undefined,
              region ? ['Its corner', `${region.x}, ${region.y} px`] : undefined,
              ['Stored', pictureText(choice.entry)],
              copyPlace && !region ? ['Size on the page', sizeText(copyPlace.area)] : undefined,
              copyPlace && !region ? ['From the left', lengthText(copyPlace.area.x)] : undefined,
              copyPlace && !region ? ['From the top', lengthText(copyPlace.area.y)] : undefined,
            ]}
          </Rows>
        )}
        {choice.kind === 'stored-picture' &&
        (choice.entry.places.length === 0 || choice.entry.places.length > 1) ? (
          <p className="paper-note">
            {pagesText(choice.entry)}
            {copyPlace ? `. The citation names page ${copyPlace.page}.` : ''}
          </p>
        ) : null}
        <div className="paper-links">
          {onStage && region ? (
            <>
              <button
                aria-expanded={editing}
                className="paper-link"
                onClick={() => setEditing(!editing)}
                type="button"
              >
                Edit position
              </button>
              <button className="paper-link" onClick={() => session.removeRegion()} type="button">
                Remove region
              </button>
            </>
          ) : null}
          {choice.kind === 'stored-picture' && stage.kind === 'page' ? (
            <button
              className="paper-link"
              onClick={() => session.showPicture(choice.entry, choice.copy)}
              type="button"
            >
              Show the stored picture
            </button>
          ) : null}
          {stage.kind === 'picture' ? (
            <button className="paper-link" onClick={() => session.backToPage()} type="button">
              Back to page {stage.page.page}
            </button>
          ) : page !== undefined && open !== page && area ? (
            <button
              className="paper-link"
              onClick={() => session.showPage(page, { area })}
              type="button"
            >
              Back to page {page}
            </button>
          ) : null}
        </div>
        {editing && onStage && region ? <PositionFields area={region} session={session} /> : null}
      </div>
      <CiteBlock choice={choice} credit={credit} session={session} />
      {behind ? (
        <div className="paper-block">
          <h3 className="paper-label">The region lies in a stored picture</h3>
          <div className="paper-picture">
            <PaperThumbnail
              className="paper-picture__drawing"
              picture={behind.copy}
              session={session}
            />
            <p>
              {pictureText(behind.entry)}
              <br />
              <button
                className="paper-link"
                onClick={() => session.showPicture(behind.entry, behind.copy)}
                type="button"
              >
                Show the stored picture
              </button>
            </p>
          </div>
          {behind.entry.fillsPage ? null : <p className="paper-note">{NOT_THE_INSTRUMENT_FILE}</p>}
        </div>
      ) : choice.kind === 'stored-picture' && !choice.entry.fillsPage ? (
        <div className="paper-block">
          <p className="paper-note">{NOT_THE_INSTRUMENT_FILE}</p>
        </div>
      ) : null}
      <CompareBlock choice={choice} comparison={comparison} />
      {text && choice.kind === 'page-region' ? (
        <Words label="Words in this region" text={wordsIn(text, choice.area)} />
      ) : null}
      {text && (behind || choice.kind === 'stored-picture') ? (
        <Words
          label="Text below the picture"
          text={textBelow(
            text,
            behind?.entry.places.find(({ picture }) => picture === behind.copy)?.area ??
              area ?? { x: 0, y: 0, width: 0, height: 0 },
          )}
        />
      ) : null}
    </>
  )
}

/** The chosen place, its citation, and a citation that was opened. */
export function PlaceTab({
  comparison,
  credit,
  onChooseFile,
  session,
}: {
  readonly comparison: PaperComparison
  readonly credit: PaperCredit | undefined
  readonly onChooseFile: (() => void) | undefined
  readonly session: PaperSession
}) {
  const choice = usePaperState(session, (state) => state.choice)
  const citation = usePaperState(session, (state) => state.citation)
  const contents = usePaperState(session, (state) => state.contents)
  const page = usePaperState(session, ({ stage }) => stage.page.page)
  const notes = pageNotes(contents?.pages[page - 1])
  return (
    <>
      {citation ? (
        <CitationBlock citation={citation} onChooseFile={onChooseFile} session={session} />
      ) : null}
      {choice ? (
        <ChosenPlace choice={choice} comparison={comparison} credit={credit} session={session} />
      ) : citation ? null : (
        <div className="paper-block">
          <p>{NOTHING_CHOSEN}</p>
        </div>
      )}
      {notes.length === 0 ? null : (
        <div className="paper-block">
          {notes.map((note) => (
            <p className="paper-note" key={note}>
              {note}
            </p>
          ))}
        </div>
      )}
    </>
  )
}
