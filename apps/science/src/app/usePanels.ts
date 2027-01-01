import type { DomainUiContributions } from '@pji-workbench/workbench-core'
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import type { InspectorTab } from '../features/inspector/inspector-tabs.js'
import { PANELS_OVER_IMAGE, useWindowWidth } from './window-width.js'

/**
 * What a saved project names. The Lab shows two of them: `results` and, as "Steps", `pipeline`.
 */
export type BottomTab = 'pipeline' | 'history' | 'histogram' | 'profile' | 'results' | 'log'

/** The tab that shows what a project of an older Lab names. */
export function shownBottomTab(tab: BottomTab): 'results' | 'pipeline' {
  return tab === 'pipeline' || tab === 'history' || tab === 'log' ? 'pipeline' : 'results'
}

/** Which tabs, dialogs and panels are open. The image has all the room until a panel is needed. */
export function usePanels(
  layout: DomainUiContributions['defaultLayout'],
  workbenchRoot: RefObject<HTMLDivElement | null>,
) {
  const defaultLayout = layout ?? {
    inspectorTab: 'info' as const,
    bottomTab: 'results' as const,
  }
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>(defaultLayout.inspectorTab)
  const [bottomTab, chooseBottomTab] = useState<BottomTab>(defaultLayout.bottomTab)
  const [filesOpen, setFilesOpen] = useState(false)
  const [formatsOpen, setFormatsOpen] = useState(false)
  const [keysOpen, setKeysOpen] = useState(false)
  const [bottomOpen, setBottomOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [paletteOperationId, setPaletteOperationId] = useState<string>()
  const [galleryQuery, setGalleryQuery] = useState<string>()
  const [showInspector, setShowInspector] = useState(false)
  const overImage = useWindowWidth(PANELS_OVER_IMAGE)
  const inspectorTrigger = useRef<HTMLElement>(null)
  const tabBeforeAgent = useRef<InspectorTab>('info')
  if (inspectorTab !== 'agent') tabBeforeAgent.current = inspectorTab
  /** Open the panel below the image. `chooseBottomTab` only says what it shows when it opens. */
  const setBottomTab = useCallback((tab: BottomTab) => {
    chooseBottomTab(tab)
    setBottomOpen(true)
  }, [])
  /** A file with several images shows them. In a narrow window the panel would cover the image. */
  const showSeveralFiles = useCallback(() => {
    if (!window.matchMedia(PANELS_OVER_IMAGE).matches) setFilesOpen(true)
  }, [])
  /** The list of all formats, at the end of the Files panel. */
  const showFormats = useCallback(() => {
    setFilesOpen(true)
    setFormatsOpen(true)
  }, [])
  const openInspector = useCallback((tab: InspectorTab) => {
    setInspectorTab(tab)
    if (!window.matchMedia(PANELS_OVER_IMAGE).matches) return
    inspectorTrigger.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    setShowInspector(true)
  }, [])
  const closeAgent = useCallback(() => setInspectorTab(tabBeforeAgent.current), [])
  const closeInspector = useCallback(() => {
    setShowInspector(false)
    inspectorTrigger.current?.focus()
  }, [])
  useEffect(() => {
    if (!showInspector) return
    const viewport = window.matchMedia(PANELS_OVER_IMAGE)
    const reset = () => setShowInspector(false)
    viewport.addEventListener('change', reset)
    workbenchRoot.current
      ?.querySelector<HTMLButtonElement>(
        '.inspector-panel :is([role="tab"][aria-selected="true"], .panel-heading button)',
      )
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
    bottomOpen,
    bottomTab,
    chooseBottomTab,
    closeAgent,
    closeInspector,
    exampleGalleryReturnFocus,
    filesOpen,
    formatsOpen,
    galleryQuery,
    inspectorTab,
    keysOpen,
    openGallery,
    openInspector,
    paletteOpen,
    paletteOperationId,
    setBottomOpen,
    setBottomTab,
    setFilesOpen,
    setFormatsOpen,
    setGalleryQuery,
    setInspectorTab,
    setKeysOpen,
    setPaletteOpen,
    setPaletteOperationId,
    setShowInspector,
    /** The open tab of the right panel, or nothing when a narrow window hides the panel. */
    shownTab: overImage && !showInspector ? undefined : inspectorTab,
    showFormats,
    showInspector,
    showSeveralFiles,
  } as const
}

export type Panels = ReturnType<typeof usePanels>
