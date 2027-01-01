import type { OpenedPaper } from '@pji-workbench/contracts'

import { PageCanvas } from './PageCanvas.js'
import { PageStrip } from './PageStrip.js'
import { PaperPanel, type PaperPanelProps } from './PaperPanel.js'
import { PaperStatus } from './PaperStatus.js'
import { PaperTools } from './PaperTools.js'
import { type EvidenceCalls, PaperSession } from './paper-session.js'
import type { PaperView } from './paper-view-types.js'
import type { Screen } from './sheet.js'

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
export function viewOf({ credit, onChooseFile, onClose, session }: PaperPanelProps): PaperView {
  const key = session.paper.paperId
  return {
    name: session.paper.name,
    pages: <PageStrip key={key} session={session} />,
    viewBar: <PaperTools key={key} onClose={onClose} session={session} />,
    page: <PageCanvas key={key} session={session} />,
    panel: (
      <PaperPanel
        credit={credit}
        key={key}
        onChooseFile={onChooseFile}
        onClose={onClose}
        session={session}
      />
    ),
    status: <PaperStatus key={key} session={session} />,
    ...(credit ? { credit: credit.short } : {}),
  }
}
