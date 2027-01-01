import { isEditableTarget } from '@pji-workbench/domain-science'
import { type RefObject, useEffect, useEffectEvent, useRef } from 'react'
import { focusNextArea } from './areas.js'
import { imageKey, isForImage } from './keys.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { Measurements } from './useMeasurements.js'
import type { Opening } from './useOpening.js'
import type { Panels } from './usePanels.js'
import type { View } from './useView.js'
import type { ViewChanges } from './useViewChanges.js'

/** The keys without Ctrl: the tools, the planes, the areas of the window and the help. */
export function useKeyboard({
  hasPaper,
  measurements,
  opening,
  panels,
  root,
  session,
  view,
  viewChanges,
}: {
  /** A paper has the same letters. Its page listens to them. */
  readonly hasPaper: boolean
  readonly measurements: Measurements
  readonly opening: Opening
  readonly panels: Panels
  readonly root: RefObject<HTMLElement | null>
  readonly session: AnalysisSession
  readonly view: View
  readonly viewChanges: ViewChanges
}): void {
  // One step back undoes all planes that a held key went through.
  const gesture = useRef<symbol>(undefined)
  const handleKey = useEffectEvent((event: KeyboardEvent): void => {
    if (event.defaultPrevented) return
    if (event.key === 'F6' && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault()
      if (root.current !== null) focusNextArea(root.current, event.shiftKey ? -1 : 1)
      return
    }
    if (isEditableTarget(event.target)) return
    if (event.key === '?' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      panels.setKeysOpen(true)
      return
    }
    if (!isForImage(event.target)) return
    if (event.key === 'Escape') {
      if (opening.status === 'opening') session.activity.current.cancelOpen()
      else if (session.analysisState.busy) session.activity.current.cancelAnalysis('Cancelled')
      return
    }
    if (hasPaper || !view.hasDataset) return
    // The files of a project are read again, and no image is on the screen.
    if (opening.status === 'opening' && opening.openingName === undefined) return
    const key = imageKey(event)
    if (key === undefined) return
    event.preventDefault()
    if (key.kind === 'tool') {
      measurements.setRoiTool(key.tool)
      // The next keys are for the image: Enter, Escape and the arrows.
      view.viewportApi.current?.focus()
    } else if (key.kind === 'zoom') view.viewportApi.current?.zoomBy(key.factor)
    else if (key.kind === 'plane') {
      if (!event.repeat || gesture.current === undefined) gesture.current = Symbol('plane')
      viewChanges.stepPlane(key.step, gesture.current)
    } else if (viewChanges.spectrum !== undefined) viewChanges.changeSpectrum(undefined)
  })
  useEffect(() => {
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [])
}
