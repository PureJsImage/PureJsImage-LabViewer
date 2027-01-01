import { ImagingRpcError } from '@pji-workbench/imaging'
import type { ExampleScenarioV1, ExampleWorkflowV1 } from '@pji-workbench/test-corpus'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import type { PaperView } from '../../app/center-slots.js'
import type { Measurements } from '../../app/useMeasurements.js'
import type { Messages } from '../../app/useMessages.js'
import type { Opening } from '../../app/useOpening.js'
import type { View } from '../../app/useView.js'
import type { ViewChanges } from '../../app/useViewChanges.js'
import { pixelSpectrum } from '../source/spectrum.js'
import { readRecentExampleIds, rememberRecentExample, taskIsDone } from './example-model.js'

/** The example that is on its way, or the one that did not open. */
export interface ExampleAttempt {
  readonly id: string
  readonly failed: boolean
}

/** `overtaken`: another file took its place while it was on its way. */
export type ExampleOutcome = 'open' | 'overtaken' | 'not-open'

const noPaper = {
  isMade: () => undefined,
  subscribe: () => () => undefined,
}

/** The image, or the page of a paper. The button that had the focus is gone. */
const IMAGE = '.viewport-stage [tabindex="0"]'

/** The Worker gives a code, and everything else that stops throws what the browser throws. */
const cancelled = (error: unknown): boolean =>
  error instanceof ImagingRpcError
    ? error.detail.code === 'ABORTED'
    : error instanceof DOMException && error.name === 'AbortError'

/** Opens an example from its card, sets its view, and keeps its first task on the screen. */
export function useExamples({
  enabled,
  measurements,
  messages,
  opening,
  paper,
  view,
  viewChanges,
}: {
  readonly enabled: readonly ExampleScenarioV1[]
  readonly measurements: Measurements
  readonly messages: Messages
  readonly opening: Opening
  readonly paper: PaperView | undefined
  readonly view: View
  readonly viewChanges: ViewChanges
}) {
  const { appendLog } = messages
  const { openExample, runExampleWorkflow } = opening
  const [attempt, setAttempt] = useState<ExampleAttempt>()
  const [recent, setRecent] = useState(() => readRecentExampleIds(window.localStorage))
  const [opened, setOpened] = useState<ExampleScenarioV1>()
  const openedFile = useRef<string>(undefined)
  const focusNext = useRef(false)
  const running = useRef<AbortController>(undefined)

  /** A failure is shown at its card and does not reject. */
  const open = useCallback(
    async (scenario: ExampleScenarioV1, script?: ExampleWorkflowV1): Promise<ExampleOutcome> => {
      running.current?.abort()
      const control = new AbortController()
      running.current = control
      const { id, title } = scenario
      setAttempt({ id, failed: false })
      try {
        if (script === undefined) await openExample(scenario, control.signal)
        else await runExampleWorkflow(scenario, script, control.signal)
        if (running.current !== control) return 'not-open'
        setRecent((current) => rememberRecentExample(window.localStorage, current, id))
        openedFile.current = undefined
        // A new object, because the same example can be opened again and gets its view again.
        setOpened({ ...scenario })
        setAttempt(undefined)
        if (script === undefined) focusNext.current = true
        return 'open'
      } catch (error) {
        if (running.current !== control) return 'not-open'
        if (cancelled(error) && !control.signal.aborted) {
          setAttempt(undefined)
          return 'overtaken'
        }
        if (control.signal.aborted) setAttempt(undefined)
        else {
          appendLog(`${title} did not open: ${error instanceof Error ? error.message : error}`)
          setAttempt({ id, failed: true })
        }
        return 'not-open'
      }
    },
    [appendLog, openExample, runExampleWorkflow],
  )

  const cancel = useCallback((): void => running.current?.abort(), [])
  const closeTask = useCallback((): void => setOpened(undefined), [])

  const { selection, source } = view
  const { changeSpectrum, probeAxis, spectrum } = viewChanges
  const { planeRois, setRoiTool } = measurements

  // The render that shows the opened example also has its axes. Then its tool and its spectrum
  // can be set.
  const latest = useRef({ changeSpectrum, paper, probeAxis, selection, setRoiTool })
  latest.current = { changeSpectrum, paper, probeAxis, selection, setRoiTool }
  useEffect(() => {
    if (focusNext.current) document.querySelector<HTMLElement>(IMAGE)?.focus()
    focusNext.current = false
    if (opened?.view === undefined) return
    const { plane, point, tool } = opened.view
    const now = latest.current
    if (now.paper !== undefined) {
      if (plane !== undefined) now.paper.showPage?.(plane + 1)
      return
    }
    now.setRoiTool(tool === undefined || tool === 'move' ? 'select' : tool)
    if (point !== undefined && now.selection !== undefined && now.probeAxis !== undefined)
      now.changeSpectrum(pixelSpectrum(now.selection, now.probeAxis.id, point.x, point.y))
  }, [opened])

  // Another file, and the first result, take the task away. It does not come back.
  const file = paper === undefined ? source?.sourceId : paper.name
  const choice = paper?.choice ?? noPaper
  const place = useSyncExternalStore(choice.subscribe, choice.isMade)
  const done =
    opened !== undefined &&
    taskIsDone(opened.view, {
      regions: planeRois.length,
      plane: selection?.fixedIndices[0]?.index,
      point: spectrum?.kind === 'pixel' ? spectrum : undefined,
      place,
    })
  useEffect(() => {
    if (opened === undefined) return
    openedFile.current ??= file
    if (done || openedFile.current !== file) setOpened(undefined)
  }, [done, file, opened])

  const featured = useMemo(
    () => enabled.filter(({ corpus }) => corpus !== undefined).slice(0, 5),
    [enabled],
  )
  return {
    attempt,
    cancel,
    closeTask,
    enabled,
    /** The cards of the first screen. */
    featured,
    open,
    /** The number of cards that only the library has, with the one for the linked EDS files. */
    others: enabled.length - featured.length + 1,
    recent,
    /** The words for the image area, only for the first five examples. */
    task: opened?.corpus === undefined ? undefined : opened.card,
  } as const
}

export type Examples = ReturnType<typeof useExamples>
