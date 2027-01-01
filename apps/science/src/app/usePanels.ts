import type { DomainUiContributions } from '@pji-workbench/workbench-core'
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import type { InspectorTab } from '../features/inspector/inspector-tabs.js'
import type { BottomTab } from '../features/pipeline/BottomContent.js'

/** Which tabs, dialogs and panels are open. */
export function usePanels(
  layout: DomainUiContributions['defaultLayout'],
  workbenchRoot: RefObject<HTMLDivElement | null>,
) {
  const defaultLayout = layout ?? {
    inspectorTab: 'info' as const,
    bottomTab: 'histogram' as const,
  }
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>(defaultLayout.inspectorTab)
  const [bottomTab, setBottomTab] = useState<BottomTab>(defaultLayout.bottomTab)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [paletteOperationId, setPaletteOperationId] = useState<string>()
  const [galleryQuery, setGalleryQuery] = useState<string>()
  const [showEmptyHistogram, setShowEmptyHistogram] = useState(false)
  const [showInspector, setShowInspector] = useState(false)
  const inspectorTrigger = useRef<HTMLElement>(null)
  const openInspector = useCallback((tab: InspectorTab) => {
    setInspectorTab(tab)
    if (!window.matchMedia('(max-width: 760px)').matches) return
    inspectorTrigger.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    setShowInspector(true)
  }, [])
  const closeInspector = useCallback(() => {
    setShowInspector(false)
    inspectorTrigger.current?.focus()
  }, [])
  useEffect(() => {
    if (!showInspector) return
    const viewport = window.matchMedia('(max-width: 760px)')
    const reset = () => setShowInspector(false)
    viewport.addEventListener('change', reset)
    workbenchRoot.current
      ?.querySelector<HTMLButtonElement>('.inspector-panel [role="tab"][aria-selected="true"]')
      ?.focus()
    return () => viewport.removeEventListener('change', reset)
  }, [showInspector, workbenchRoot])

  const exampleGalleryReturnFocus = useRef<HTMLElement>(null)

  /** The gallery with a search. `trigger` gets the focus back when the gallery closes. */
  const openGallery = (query: string, trigger: HTMLElement): void => {
    exampleGalleryReturnFocus.current = trigger
    setGalleryQuery(query)
  }

  return {
    bottomTab,
    closeInspector,
    exampleGalleryReturnFocus,
    galleryQuery,
    inspectorTab,
    openGallery,
    openInspector,
    paletteOpen,
    paletteOperationId,
    setBottomTab,
    setGalleryQuery,
    setInspectorTab,
    setPaletteOpen,
    setPaletteOperationId,
    setShowEmptyHistogram,
    setShowInspector,
    showEmptyHistogram,
    showInspector,
  } as const
}

export type Panels = ReturnType<typeof usePanels>
