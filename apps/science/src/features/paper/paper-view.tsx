import type { OpenedPaper } from '@pji-workbench/contracts'

import type { PaperView } from '../../app/center-slots.js'
import { ComparedStage } from './ComparedStage.js'
import type { KnownPanel } from './known-panels.js'
import { PageStrip } from './PageStrip.js'
import { PaperPanel, type PaperPanelProps } from './PaperPanel.js'
import { PaperStatus } from './PaperStatus.js'
import { PaperTools } from './PaperTools.js'
import { PaperComparison } from './paper-comparison.js'
import { type EvidenceCalls, PaperSession } from './paper-session.js'
import { readSecondImage } from './second-image.js'
import type { Screen } from './sheet.js'

export { knownPanels } from './known-panels.js'

function canvasOf(
  rgba: Uint8ClampedArray<ArrayBuffer>,
  width: number,
  height: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')?.putImageData(new ImageData(rgba, width, height), 0, 0)
  return canvas
}

export const openSession = (paper: OpenedPaper, evidence: EvidenceCalls, screen: Screen) =>
  new PaperSession(paper, evidence, canvasOf, screen)

/** The parts of an open paper, for the places that the frame has for them. */
export function viewOf({
  credit,
  onChooseFile,
  onClose,
  onShowPanel,
  panels,
  session,
}: Omit<PaperPanelProps, 'comparison'> & {
  readonly onShowPanel: () => void
  readonly panels: readonly KnownPanel[]
}): PaperView {
  const key = session.paper.paperId
  const comparison = new PaperComparison(session, panels, readSecondImage)
  return {
    name: session.paper.name,
    pages: <PageStrip key={key} session={session} />,
    viewBar: <PaperTools key={key} onClose={onClose} onShowPanel={onShowPanel} session={session} />,
    page: <ComparedStage comparison={comparison} key={key} />,
    panel: (
      <PaperPanel
        comparison={comparison}
        credit={credit}
        key={key}
        onChooseFile={onChooseFile}
        onClose={onClose}
        session={session}
      />
    ),
    status: <PaperStatus key={key} session={session} />,
    ...(credit ? { credit: credit.short } : {}),
    showPage: (page) => {
      session.showPage(page)
      session.setTool('region')
    },
    choice: {
      isMade: () => session.getState().choice !== undefined,
      subscribe: session.subscribe,
    },
  }
}
