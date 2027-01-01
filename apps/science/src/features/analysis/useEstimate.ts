import type { RpcJsonObject } from '@pji-workbench/contracts'
import { type Estimate, estimateOf } from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import type { WorkspaceSnapshot } from '@pji-workbench/workspace'
import { useEffect, useState } from 'react'
import type { View } from '../../app/useView.js'
import type { ViewportRoi } from '../../ScientificViewport.js'

const READING: Estimate = { kind: 'reading' }
const TYPING_MILLISECONDS = 250

/** True when a number field of a form is empty. */
export function hasEmptyNumber(settings: object): boolean {
  return Object.values(settings).some(
    (value) => typeof value === 'number' && !Number.isFinite(value),
  )
}

/**
 * Asks the Worker what an analysis needs, each time its settings change. The answer belongs to the
 * settings on the screen, so a person cannot start anything that was not checked.
 */
export function useEstimate({
  busy,
  client,
  graph,
  missing,
  roi,
  settings,
  view,
}: {
  /** The Worker does one thing at a time. */
  readonly busy: boolean
  readonly client: ImagingWorkerClient
  readonly graph: WorkspaceSnapshot['analysis']['graph'] | undefined
  /** Why there is no graph. */
  readonly missing?: string | undefined
  readonly roi?: ViewportRoi | undefined
  readonly settings: object
  readonly view: View
}): Estimate {
  const { analysisCalibration, opened } = view
  const empty = hasEmptyNumber(settings)
  const request =
    opened === undefined || graph === undefined || empty
      ? undefined
      : JSON.stringify({
          datasetHandleId: opened.handleId,
          generation: opened.generation,
          graph,
          ...(roi === undefined ? {} : { roi }),
          ...(analysisCalibration === undefined ? {} : { calibration: analysisCalibration }),
        })
  const [answer, setAnswer] = useState<Readonly<{ request: string; estimate: Estimate }>>()
  const isAnswered = answer !== undefined && answer.request === request
  useEffect(() => {
    if (request === undefined || busy || isAnswered) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      client
        .dryRunAnalysis(
          JSON.parse(request) as Parameters<ImagingWorkerClient['dryRunAnalysis']>[0] &
            RpcJsonObject,
          controller.signal,
        )
        .then(
          (dryRun) => setAnswer({ request, estimate: estimateOf(dryRun) }),
          (error: unknown) => {
            if (!controller.signal.aborted)
              setAnswer({
                request,
                estimate: {
                  kind: 'refused',
                  reasons: [
                    error instanceof Error ? error.message : 'These settings could not be checked.',
                  ],
                },
              })
          },
        )
    }, TYPING_MILLISECONDS)
    return () => {
      window.clearTimeout(timer)
      controller.abort(new DOMException('The settings changed.', 'AbortError'))
    }
  }, [busy, client, isAnswered, request])
  if (empty) return { kind: 'refused', reasons: ['A field has no number.'] }
  if (graph === undefined)
    return missing === undefined ? READING : { kind: 'refused', reasons: [missing] }
  return isAnswered ? answer.estimate : READING
}
