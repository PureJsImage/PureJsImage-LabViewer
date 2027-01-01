import { Button, Icon, IconButton, Menu, Toolbar } from '@pji-workbench/ui'
import { useState } from 'react'

import { PaperIcon } from './paper-icons.js'
import { saveFile, toBlob } from './paper-output.js'
import { type PaperSession, sheetOf } from './paper-session.js'
import { drawingNotesTitle } from './paper-words.js'
import { zoomPercent } from './sheet.js'
import { usePaperState } from './usePaperState.js'

function PageField({ session }: { readonly session: PaperSession }) {
  const page = usePaperState(session, ({ stage }) => stage.page.page)
  const [typed, setTyped] = useState<string>()
  const go = (): void => {
    const number = Number.parseInt(typed ?? '', 10)
    setTyped(undefined)
    if (Number.isFinite(number)) session.showPage(number)
  }
  return (
    <>
      <IconButton
        disabled={page === 1}
        label="Page before"
        onClick={() => session.showPage(page - 1)}
        tooltip="Page before, Page Up"
      >
        <PaperIcon name="left" />
      </IconButton>
      <input
        aria-label="Page"
        className="paper-page-field"
        inputMode="numeric"
        onBlur={go}
        onChange={(event) => setTyped(event.target.value.replace(/\D/gu, ''))}
        onFocus={(event) => event.target.select()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') go()
          else if (event.key === 'Escape') setTyped(undefined)
        }}
        value={typed ?? String(page)}
      />
      <span className="paper-page-count">of {session.pageCount}</span>
      <IconButton
        disabled={page === session.pageCount}
        label="Next page"
        onClick={() => session.showPage(page + 1)}
        tooltip="Next page, Page Down"
      >
        <PaperIcon name="right" />
      </IconButton>
    </>
  )
}

/** The line above the page. */
export function PaperTools({
  onClose,
  onShowPanel,
  session,
}: {
  readonly onClose: () => void
  /** In a narrow window the panel lies over the page and opens on a click. */
  readonly onShowPanel: () => void
  readonly session: PaperSession
}) {
  const tool = usePaperState(session, (state) => state.tool)
  const stage = usePaperState(session, (state) => state.stage)
  const notes = usePaperState(session, (state) => state.notes)
  const zoom = usePaperState(session, (state) =>
    Math.round(zoomPercent(sheetOf(state.stage), state.view, state.screen)),
  )
  const saveView = (): void => {
    const canvas = document.querySelector<HTMLCanvasElement>('.paper-room > canvas')
    const base = session.paper.name.replace(/\.pdf$/iu, '')
    if (canvas) void toBlob(canvas).then((blob) => saveFile(`${base}-view.png`, blob))
  }
  const isPage = stage.kind === 'page'
  const fitLabel = isPage ? 'Fit page' : 'Fit picture'
  return (
    <div className="paper-tools">
      <Toolbar label="Page tools">
        <Button
          aria-pressed={tool === 'move'}
          onClick={() => session.setTool('move')}
          title="Move, V"
          variant="ghost"
        >
          <Icon name="pointer" size={16} /> <span>Move</span>
        </Button>
        <Button
          aria-pressed={tool === 'region'}
          onClick={() => session.setTool('region')}
          title="Region, R"
          variant="ghost"
        >
          <Icon name="roi" size={16} /> <span>Region</span>
        </Button>
        <span aria-hidden="true" className="paper-divider" />
        {stage.kind === 'page' ? (
          <>
            <PageField session={session} />
            <span className="paper-wide">
              <span aria-hidden="true" className="paper-divider" />
              <IconButton label="Turn the view" onClick={() => session.turnView()}>
                <PaperIcon name="turn" />
              </IconButton>
            </span>
          </>
        ) : (
          <Button onClick={() => session.backToPage()} variant="ghost">
            <PaperIcon name="left" /> Back to page {stage.page.page}
          </Button>
        )}
      </Toolbar>
      <span className="paper-space" />
      <Toolbar label="View">
        {notes.length === 0 ? null : (
          <Button
            className="paper-notes-mark"
            onClick={() => {
              session.setTab('info')
              onShowPanel()
            }}
            title="Show what the library says about this page"
            variant="ghost"
          >
            <PaperIcon name="warning" />{' '}
            <span>{drawingNotesTitle(notes.map(({ kind }) => kind))}</span>
          </Button>
        )}
        <span className="paper-zoom" data-testid="paper-zoom">
          {zoom} %
        </span>
        <span className="paper-wide">
          <IconButton
            label={fitLabel}
            onClick={() => session.fit('page')}
            tooltip={`${fitLabel}, F`}
          >
            <Icon name="fit" size={16} />
          </IconButton>
          {isPage ? (
            <IconButton
              label="Fit width"
              onClick={() => session.fit('width')}
              tooltip="Fit width, W"
            >
              <PaperIcon name="width" />
            </IconButton>
          ) : (
            <IconButton
              label="Actual pixels"
              onClick={() => session.fullSize()}
              tooltip="One stored pixel on one screen pixel, 1"
            >
              <span className="paper-one-to-one">1:1</span>
            </IconButton>
          )}
          <IconButton label="Save this view as PNG" onClick={saveView}>
            <Icon name="download" size={16} />
          </IconButton>
        </span>
        {/* The same tools, when there is no room for all. */}
        <Menu
          className="paper-narrow"
          items={[
            { id: 'fit', label: fitLabel, icon: 'fit', onSelect: () => session.fit('page') },
            ...(isPage
              ? [
                  { id: 'width', label: 'Fit width', onSelect: () => session.fit('width') },
                  { id: 'turn', label: 'Turn the view', onSelect: () => session.turnView() },
                ]
              : [{ id: 'pixels', label: 'Actual pixels', onSelect: () => session.fullSize() }]),
            {
              id: 'save',
              label: 'Save this view as PNG',
              icon: 'download',
              onSelect: saveView,
              separated: true,
            },
          ]}
          label="More"
        />
        <span className="viewport-toolbar__panel">
          <IconButton label="Open the panel" onClick={onShowPanel}>
            <Icon name="panel" size={16} />
          </IconButton>
        </span>
        <IconButton label="Close paper" onClick={onClose}>
          <Icon name="close" size={16} />
        </IconButton>
      </Toolbar>
    </div>
  )
}
