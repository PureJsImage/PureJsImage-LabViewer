import type { PaperSession } from './paper-session.js'
import { lengthText } from './paper-words.js'
import { usePaperState } from './usePaperState.js'

/** The left side of the line at the bottom: the page, the place under the pointer, and waiting. */
export function PaperStatus({ session }: { readonly session: PaperSession }) {
  const stage = usePaperState(session, (state) => state.stage)
  const pointer = usePaperState(session, (state) => state.pointer)
  const waiting = usePaperState(session, (state) => state.waiting)
  const stopped = usePaperState(session, (state) => state.stopped)
  const turn = usePaperState(session, (state) => state.view.turn)
  if (waiting)
    return (
      <span className="paper-status" role="status">
        <span>
          {stage.kind === 'page'
            ? `Drawing page ${stage.page.page}…`
            : 'Reading the stored picture…'}
        </span>
        <button className="paper-link" onClick={() => session.cancelDrawing()} type="button">
          Cancel
        </button>
      </span>
    )
  return (
    <span className="paper-status">
      {stage.kind === 'page' ? (
        <span>
          Page <b>{stage.page.page}</b>
        </span>
      ) : (
        <span>Stored picture</span>
      )}
      {stopped ? <span role="status">Drawing was stopped.</span> : null}
      {pointer === undefined ? null : stage.kind === 'page' ? (
        <>
          <span>
            From the left <b>{lengthText(pointer.x)}</b>
          </span>
          <span>
            From the top <b>{lengthText(pointer.y)}</b>
          </span>
        </>
      ) : (
        <span>
          Pixel{' '}
          <b>
            {Math.floor(pointer.x)}, {Math.floor(pointer.y)}
          </b>
        </span>
      )}
      {stage.kind === 'page' && turn !== 0 ? (
        <span>View turned by {turn}°. The citation keeps the place on the page.</span>
      ) : null}
    </span>
  )
}
