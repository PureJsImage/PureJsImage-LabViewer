import { formatBytes } from '@pji-workbench/contracts'
import { Button } from '@pji-workbench/ui'
import { useRef, useSyncExternalStore } from 'react'

import type { PaperComparison } from './paper-comparison.js'
import type { Choice } from './paper-session.js'

/** Puts another image file beside the chosen place. The eyes compare, not the Lab. */
export function CompareBlock({
  choice,
  comparison,
}: {
  readonly choice: Choice
  readonly comparison: PaperComparison
}) {
  const compared = useSyncExternalStore(comparison.subscribe, comparison.getState)
  const input = useRef<HTMLInputElement>(null)
  const panel = comparison.panelOf(choice)
  const choose = <Button onClick={() => input.current?.click()}>Choose a file</Button>
  return (
    <div className="paper-block">
      <h3 className="paper-label">Compare with a file</h3>
      {compared.state === 'none' ? (
        <>
          <p className="paper-note">
            {panel
              ? `The authors published the original file of panel ${panel.letter}.`
              : 'See this place beside an image file, for example the original of a figure.'}
          </p>
          <div className="paper-buttons">
            {panel ? (
              <Button onClick={() => void comparison.show(choice)}>
                Open the original, {formatBytes(panel.original.sizeBytes)}
              </Button>
            ) : null}
            {choose}
          </div>
        </>
      ) : compared.state === 'reading' ? (
        <>
          <p role="status">Opening {compared.file}…</p>
          <div className="paper-buttons">
            <Button onClick={() => comparison.stop()}>Cancel</Button>
          </div>
        </>
      ) : compared.state === 'failed' ? (
        <>
          <p role="alert">
            Could not open {compared.file}. {compared.reason}
          </p>
          <div className="paper-buttons">
            {choose}
            <Button onClick={() => comparison.stop()}>Close</Button>
          </div>
        </>
      ) : (
        <>
          {compared.known ? (
            <>
              <ul className="paper-differences">
                {compared.known.differences.map((difference) => (
                  <li key={difference}>{difference}</li>
                ))}
              </ul>
              <p className="paper-note">
                This is from PureJsImage-corpus, which measured both files. The Lab did not measure
                it.
              </p>
              <p className="paper-note">{compared.known.credit}</p>
              <div className="paper-links">
                <a href={compared.known.source} rel="noreferrer" target="_blank">
                  Source
                </a>
                <a href={compared.known.licenseUrl} rel="noreferrer" target="_blank">
                  License
                </a>
              </div>
            </>
          ) : (
            <p className="paper-note">
              The Lab shows both side by side. It does not check if they belong together.
            </p>
          )}
          <div className="paper-buttons">
            <Button onClick={() => comparison.stop()}>Stop comparing</Button>
            {compared.known ? null : choose}
          </div>
        </>
      )}
      <input
        aria-label="Choose a file to compare"
        className="visually-hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void comparison.show(choice, file)
        }}
        ref={input}
        tabIndex={-1}
        type="file"
      />
    </div>
  )
}
