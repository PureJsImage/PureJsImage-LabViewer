import type {
  DisplayMapping,
  OpenedDatasetDescriptor,
  PlaneSelection,
} from '@pji-workbench/contracts'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import { useEffect, useMemo, useState } from 'react'
import { type DisplayRange, loadDisplayRange } from '../display-range.js'
import { type AnalysisDatasetSelection, canRetryTile, displayedPlane } from '../displayed-plane.js'

const RETRY_MILLISECONDS = 50
const MAX_RETRIES = 100
let tileSequence = 0

/**
 * Fill in the automatic contrast. It belongs to the plane on the screen, so a measurement, a new
 * region or another view cannot change it. The range is missing until the plane was sampled.
 */
export function useDisplayRange(
  client: ImagingWorkerClient,
  opened: OpenedDatasetDescriptor | undefined,
  selection: PlaneSelection | undefined,
  analysis: AnalysisDatasetSelection | undefined,
  component: number,
  mapping: DisplayMapping,
): DisplayMapping {
  const [found, setFound] = useState<{ readonly key: string; readonly range: DisplayRange }>()
  // OME-Zarr channels bring their own ranges.
  const automatic = mapping.range === 'auto' && mapping.omeZarrChannels === undefined
  const key = JSON.stringify([
    opened?.handleId,
    opened?.generation,
    selection,
    component,
    analysis?.resultHandleId,
    analysis?.output,
  ])
  const range = found?.key === key ? found.range : undefined
  const missing = automatic && range === undefined

  useEffect(() => {
    if (!missing || opened === undefined || selection === undefined) return
    const controller = new AbortController()
    const { signal } = controller
    const plane = displayedPlane(client, opened, selection, analysis)
    const { width, height } = plane.bounds
    void loadDisplayRange(width, height, async (region) => {
      for (let attempt = 0; ; attempt += 1) {
        try {
          const tile = await plane.requestTile(
            {
              tileId: `display-range:${++tileSequence}`,
              component,
              mapping: { mode: 'linear', range: 'auto' },
              region,
              priority: 'visible',
            },
            signal,
          )
          return tile.values
        } catch (error) {
          if (signal.aborted || attempt === MAX_RETRIES || !canRetryTile(error)) throw error
          await new Promise((resolve) => window.setTimeout(resolve, RETRY_MILLISECONDS))
          signal.throwIfAborted()
        }
      }
    })
      // The viewport asks for the same tiles next and shows why they cannot be read.
      .catch((): DisplayRange => ({ minimum: 0, maximum: 1 }))
      .then((next) => {
        if (!signal.aborted) setFound({ key, range: next })
      })
    return () => controller.abort()
  }, [analysis, client, component, key, missing, opened, selection])

  return useMemo(() => {
    if (!automatic) return mapping
    const { minimum: _minimum, maximum: _maximum, ...rest } = mapping
    return { ...rest, ...range }
  }, [automatic, mapping, range])
}
