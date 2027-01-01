import type { RpcJsonObject } from '@pji-workbench/contracts'
import { appendDatasetAnalysisGraph, regionGraph } from '@pji-workbench/domain-science'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import type { WorkspaceSnapshot } from '@pji-workbench/workspace'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { View } from '../../app/useView.js'
import type { ViewportRoi } from '../../ScientificViewport.js'
import { regionBounds } from './region-shape.js'
import {
  LARGE_REGION_PIXELS,
  type RegionReading,
  type RegionValue,
  regionValue,
} from './region-values.js'

type Graph = WorkspaceSnapshot['analysis']['graph']

/** What is measured: the image of the file, or the result of an analysis that covers it. */
export interface MeasuredImage {
  readonly key: string
  readonly component: number
  readonly unit?: string
  readonly storedCounts?: Readonly<{ scale: number; offset: number }>
  /** Left out for the file itself. */
  readonly result?: Readonly<{ label: string; output: string; graph: Graph | undefined }>
}

/** The numbers belong to a shape on a plane. A name, a color or the contrast changes none of them. */
function readingKey(image: MeasuredImage, { axisIds, fixedIndices, geometry }: ViewportRoi) {
  return JSON.stringify([image.key, axisIds, fixedIndices, geometry])
}

/**
 * Reads the numbers of all regions on the plane, the selected one first and one at a time. A line has
 * no reading, because its length needs no sample.
 */
export function useRegionValues({
  client,
  graphOf,
  regions,
  selected,
  view,
}: {
  readonly client: ImagingWorkerClient
  /** The graph that made a result on the screen. */
  readonly graphOf: (resultHandleId: string) => Graph | undefined
  readonly regions: readonly ViewportRoi[]
  readonly selected: ViewportRoi | undefined
  readonly view: View
}) {
  const { analysisDataset, component, opened, selection } = view
  const [readings, setReadings] = useState<ReadonlyMap<string, RegionReading>>(new Map())
  // A reading can end between two renders. Only this map knows it then.
  const latest = useRef(readings)
  const change = useCallback((key: string, next: RegionReading | undefined): void => {
    const changed = new Map(latest.current)
    if (next === undefined) changed.delete(key)
    else changed.set(key, next)
    latest.current = changed
    setReadings(changed)
  }, [])
  const [confirmed, setConfirmed] = useState<ReadonlySet<string>>(new Set())
  const running = useRef<Readonly<{ key: string; controller: AbortController }> | undefined>(
    undefined,
  )

  const image = useMemo((): MeasuredImage | undefined => {
    if (opened === undefined) return undefined
    const { components } = analysisDataset?.descriptor ?? opened.dataset
    // A result can have fewer components than the file.
    const index = Math.min(component, components.length - 1)
    const { storedCounts, unit } = components[index] ?? {}
    return {
      key: JSON.stringify([
        opened.handleId,
        index,
        analysisDataset?.resultHandleId,
        analysisDataset?.output,
      ]),
      component: index,
      ...(unit === undefined ? {} : { unit }),
      ...(analysisDataset !== undefined
        ? {
            result: {
              label: analysisDataset.label,
              output: analysisDataset.output,
              graph: graphOf(analysisDataset.resultHandleId),
            },
          }
        : storedCounts === undefined
          ? {}
          : { storedCounts }),
    }
  }, [analysisDataset, component, graphOf, opened])

  const read = useCallback(
    async (roi: ViewportRoi, signal: AbortSignal): Promise<RegionValue> => {
      if (image === undefined || opened === undefined || selection === undefined)
        throw new Error('No image is open.')
      const place = { datasetHandleId: opened.handleId, generation: opened.generation }
      const { result } = image
      if (roi.geometry.kind === 'point' && result === undefined) {
        const pixel = regionBounds(roi.geometry)
        if (pixel === undefined) throw new Error('A point needs a pixel.')
        const tile = await client.requestTile(
          {
            ...place,
            tileId: `point:${roi.id}`,
            displayAxes: selection.displayAxes,
            fixedIndices: selection.fixedIndices,
            resolutionLevel: 0,
            component: image.component,
            mapping: { mode: 'linear', range: 'auto' },
            region: pixel,
            priority: 'visible',
          },
          signal,
        )
        const value = tile.values[0] ?? Number.NaN
        return Number.isFinite(value)
          ? { samples: 1, missing: 0, value }
          : { samples: 0, missing: 1 }
      }
      const measured = regionGraph(selection, image.component)
      if (
        result !== undefined &&
        (result.graph === undefined || result.graph.inputs.some(({ name }) => name === 'selection'))
      )
        throw new Error('This result cannot be measured. Measure the image of the file.')
      const graph =
        result?.graph === undefined
          ? measured
          : appendDatasetAnalysisGraph(result.graph, measured, result.output)
      const region: ViewportRoi =
        roi.geometry.kind === 'point'
          ? {
              ...roi,
              geometry: {
                kind: 'rectangle',
                x: Math.floor(roi.geometry.point.x),
                y: Math.floor(roi.geometry.point.y),
                width: 1,
                height: 1,
              },
            }
          : roi
      const execution = await client.executeAnalysis(
        {
          ...place,
          graph: graph as unknown as RpcJsonObject,
          roi: region as unknown as RpcJsonObject,
        },
        signal,
      )
      try {
        return regionValue(execution)
      } finally {
        // The numbers are copied. A Worker that is gone has nothing to release.
        void client
          .releaseAnalysis({ ...place, resultHandleId: execution.resultHandleId })
          .catch(() => undefined)
      }
    },
    [client, image, opened, selection],
  )

  const keyOf = useCallback(
    (roi: ViewportRoi) => (image === undefined ? undefined : readingKey(image, roi)),
    [image],
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: the next region starts when a reading ends.
  useEffect(() => {
    const wanted = (selected === undefined ? [] : [selected]).concat(
      regions.filter((roi) => roi !== selected),
    )
    const keys = new Map(
      wanted.flatMap((roi) => {
        const key = keyOf(roi)
        return key === undefined || regionBounds(roi.geometry) === undefined ? [] : [[key, roi]]
      }),
    )
    const active = running.current
    if (active !== undefined) {
      // The selected region does not wait for the others.
      const [first] = keys.keys()
      if (keys.has(active.key) && (active.key === first || latest.current.has(first ?? ''))) return
      active.controller.abort()
      running.current = undefined
    }
    for (const [key, roi] of keys) {
      const reading = latest.current.get(key)
      if (reading !== undefined && reading.state !== 'reading' && reading.state !== 'large')
        continue
      const { width = 0, height = 0 } = regionBounds(roi.geometry) ?? {}
      const pixels = Math.round(width * height)
      if (pixels > LARGE_REGION_PIXELS && !confirmed.has(key)) {
        if (reading?.state !== 'large') change(key, { state: 'large', pixels })
        continue
      }
      const controller = new AbortController()
      running.current = { key, controller }
      change(key, { state: 'reading' })
      const finish = (next: RegionReading): void => {
        if (running.current?.controller !== controller) return
        running.current = undefined
        change(key, next)
      }
      void read(roi, controller.signal).then(
        (value) => finish({ state: 'ready', value }),
        (error: unknown) =>
          finish(
            controller.signal.aborted
              ? { state: 'cancelled' }
              : {
                  state: 'failed',
                  message:
                    error instanceof Error ? error.message : 'This region could not be measured.',
                },
          ),
      )
      return
    }
  }, [change, confirmed, keyOf, read, readings, regions, selected])

  useEffect(() => () => running.current?.controller.abort(), [])

  const handleId = opened?.handleId
  // biome-ignore lint/correctness/useExhaustiveDependencies: numbers of a closed image are of no use.
  useEffect(() => {
    latest.current = new Map()
    setReadings(latest.current)
    setConfirmed(new Set())
  }, [handleId])

  const readingOf = useCallback(
    (roi: ViewportRoi): RegionReading | undefined => {
      const key = keyOf(roi)
      return key === undefined ? undefined : readings.get(key)
    },
    [keyOf, readings],
  )

  /** Measures a large region, or one that was cancelled or failed. */
  const measure = useCallback(
    (roi: ViewportRoi): void => {
      const key = keyOf(roi)
      if (key === undefined) return
      setConfirmed((current) => new Set(current).add(key))
      change(key, undefined)
    },
    [change, keyOf],
  )

  const cancel = useCallback(
    (roi: ViewportRoi): void => {
      const key = keyOf(roi)
      if (key === undefined) return
      if (running.current?.key === key) running.current.controller.abort()
      else change(key, { state: 'cancelled' })
    },
    [change, keyOf],
  )

  return { cancel, image, keyOf, measure, readingOf } as const
}

export type RegionValues = ReturnType<typeof useRegionValues>
