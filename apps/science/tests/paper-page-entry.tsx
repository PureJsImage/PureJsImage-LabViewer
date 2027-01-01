import { Panel, type ThemeName, ThemeRoot } from '@pji-workbench/ui'
import '@pji-workbench/ui/styles.css'
import { type CSSProperties, StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { createScienceEvidenceClient } from '../src/evidence-client.js'
import { isPaper, PaperOpeningBar, usePaper } from '../src/features/paper/usePaper.js'
import '../src/styles.css'
import '../src/styles/tokens.css'
import '../src/styles/shell.css'
import '../src/styles/header.css'
import '../src/styles/paper.css'
import type {} from './evidence-page-entry.js'

const evidence = createScienceEvidenceClient()
window.evidence = evidence
const query = new URLSearchParams(window.location.search)
/** The app sets this from the preferences. */
const sizes = {
  '--right-panel-width': window.innerWidth >= 1600 ? '320px' : '288px',
} as CSSProperties
const theme: ThemeName = query.get('theme') === 'light' ? 'light' : 'dark'

/** Strip, tools, page, panel and status line, as the frame of the workbench puts them. */
function PaperPage() {
  const [problem, setProblem] = useState<string>()
  const { check, close, open, opening, view } = usePaper({
    evidence,
    room: () => ({ width: window.innerWidth - 44 - 160 - 288, height: window.innerHeight - 104 }),
  })
  useEffect(() => {
    const input = document.querySelector('input[aria-label="Choose local scientific files"]')
    if (!(input instanceof HTMLInputElement)) return
    const choose = async (): Promise<void> => {
      setProblem(undefined)
      for (const file of input.files ?? []) {
        if (await isPaper(file)) {
          await open({ name: file.name, blob: file })
          continue
        }
        const text = await file.text()
        check({ name: file.name, text, content: await evidence.readCitation(text) })
      }
    }
    const listener = (): void =>
      void choose().catch((error: unknown) =>
        setProblem(error instanceof Error ? error.message : String(error)),
      )
    input.addEventListener('change', listener)
    return () => input.removeEventListener('change', listener)
  }, [check, open])
  return (
    <ThemeRoot className="workbench-theme" theme={theme}>
      <div className="workbench" style={sizes}>
        <header className="app-bar">{view?.name}</header>
        <main className="workbench-main">
          <div className="workbench-primary">
            <nav className="mode-rail" />
            {view ? <div className="page-strip">{view.pages}</div> : null}
            <section aria-label="Image viewport" className="viewport-panel">
              {view ? <div className="viewport-toolbar">{view.viewBar}</div> : null}
              <div className="viewport-stage viewport-stage--has-data">
                {view?.page ?? <p>The image before</p>}
                {opening ? <PaperOpeningBar opening={opening} /> : null}
              </div>
            </section>
            {view ? (
              <Panel className="inspector-panel" label="Inspector">
                {view.panel}
              </Panel>
            ) : null}
          </div>
        </main>
        <footer className="status-bar">
          <span className="status-bar__pointer">{view?.status}</span>
          <span>{problem}</span>
          <button onClick={close} type="button">
            Close
          </button>
        </footer>
      </div>
    </ThemeRoot>
  )
}

const root = document.getElementById('root')
if (root)
  createRoot(root).render(
    <StrictMode>
      <PaperPage />
    </StrictMode>,
  )
