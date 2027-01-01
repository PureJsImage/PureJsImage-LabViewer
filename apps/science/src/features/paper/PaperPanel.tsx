import { Tabs } from '@pji-workbench/ui'

import { PaperInfoTab } from './PaperInfoTab.js'
import { PicturesTab } from './PicturesTab.js'
import { PlaceTab } from './PlaceTab.js'
import type { PaperComparison } from './paper-comparison.js'
import type { PaperSession, PaperTab } from './paper-session.js'
import type { PaperCredit } from './paper-view-types.js'
import { usePaperState } from './usePaperState.js'

const TABS: readonly { readonly id: PaperTab; readonly label: string }[] = [
  { id: 'place', label: 'Place' },
  { id: 'pictures', label: 'Pictures' },
  { id: 'info', label: 'Info' },
]

export interface PaperPanelProps {
  readonly comparison: PaperComparison
  readonly credit: PaperCredit | undefined
  /** Opens the file dialog, for a citation that does not match. */
  readonly onChooseFile: (() => void) | undefined
  readonly onClose: () => void
  readonly session: PaperSession
}

/** The panel at the right of a paper. */
export function PaperPanel({
  comparison,
  credit,
  onChooseFile,
  onClose,
  session,
}: PaperPanelProps) {
  const tab = usePaperState(session, (state) => state.tab)
  return (
    <>
      <div className="inspector-panel__tabs">
        <Tabs
          compact
          items={TABS}
          label="Paper sections"
          onSelect={(next) => session.setTab(next)}
          selectedId={tab}
        />
      </div>
      <div className="paper-scroll" key={tab}>
        {tab === 'place' ? (
          <PlaceTab
            comparison={comparison}
            credit={credit}
            onChooseFile={onChooseFile}
            session={session}
          />
        ) : tab === 'pictures' ? (
          <PicturesTab session={session} />
        ) : (
          <PaperInfoTab credit={credit} onClose={onClose} session={session} />
        )}
      </div>
    </>
  )
}
