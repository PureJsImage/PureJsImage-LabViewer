import type {
  DisplayMapping,
  PlaneSelection,
  SourceRangeDiagnostics,
} from '@pji-workbench/contracts'
import { authoredOmeZarrDisplayMapping, type ImagingWorkerClient } from '@pji-workbench/imaging'
import { datasetSelectMutation } from '@pji-workbench/workbench-core'
import type { SpectrumSelection } from '@pji-workbench/workspace'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import {
  atPlane,
  isCompanion,
  planeCount,
  seriesRequest,
  spectralAxes,
  steppedAxis,
} from '../features/source/spectrum.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { Messages } from './useMessages.js'
import type { View } from './useView.js'
import type { WorkbenchServices } from './WorkbenchProviders.js'

/** Another dataset, plane, component, contrast or spectrum for the open file. */
export function useViewChanges({
  client,
  history,
  messages,
  runtime,
  session,
  setRenderSettled,
  view,
}: {
  readonly client: ImagingWorkerClient
  readonly history: WorkspaceHistoryControls
  readonly messages: Messages
  readonly runtime: WorkbenchServices['runtime']
  readonly session: AnalysisSession
  readonly setRenderSettled: (settled: boolean) => void
  readonly view: View
}) {
  const { applyProjectMutation, currentSnapshot, historyState } = history
  const workspace = historyState.snapshot
  const { setError } = messages
  const { discardPlaneResults } = session
  const {
    analysisDataset,
    component,
    opened,
    openedAt,
    openedRef,
    selection,
    setComponent,
    setMapping,
    setOpened,
    setSelection,
    source,
    viewNumber,
  } = view
  const [sourceDiagnostics, setSourceDiagnostics] = useState<SourceRangeDiagnostics>()

  const spectrum = workspace.active?.spectrum
  const pageRequest =
    spectrum && opened && selection && source
      ? seriesRequest(source, opened.dataset, selection, component, spectrum)
      : undefined
  const pinnedRequest =
    spectrum?.kind === 'pixel' && spectrum.pinned && opened && selection && source
      ? seriesRequest(source, opened.dataset, selection, component, {
          ...spectrum,
          ...spectrum.pinned,
        })
      : undefined
  const probeAxes =
    opened && selection && !analysisDataset ? spectralAxes(opened.dataset, selection) : []
  const probeAxis =
    probeAxes.find((a) => spectrum?.kind === 'pixel' && a.id === spectrum.axisId) ?? probeAxes[0]

  const changeSpectrum = useCallback(
    (next?: SpectrumSelection, gesture?: symbol) => {
      const active = currentSnapshot().active
      if (!active) return
      const { spectrum: _old, ...base } = active
      // In a wavelength-by-position image the sample cursor is also one
      // coordinate of the marker on the image.
      if (next?.kind === 'pixel') {
        const coordinate =
          next.axisId === active.plane.displayAxes[0]
            ? 'x'
            : next.axisId === active.plane.displayAxes[1]
              ? 'y'
              : undefined
        if (coordinate)
          next = {
            ...next,
            [coordinate]: next.sample,
            ...(next.pinned ? { pinned: { ...next.pinned, [coordinate]: next.sample } } : {}),
          }
      }
      applyProjectMutation(
        { kind: 'dataset.select', selection: next ? { ...base, spectrum: next } : base },
        gesture,
      )
    },
    [currentSnapshot, applyProjectMutation],
  )

  const datasetSequence = useRef(0)
  const selectDataset = useCallback(
    async (datasetId: string): Promise<void> => {
      const sequence = ++datasetSequence.current
      if (source === undefined || opened?.dataset.id === datasetId) return
      try {
        const descriptor = source.datasets.find((d) => d.id === datasetId)
        if (descriptor && isCompanion(descriptor)) {
          changeSpectrum({ kind: 'series', datasetId, sample: 0 })
          return
        }
        const sourceReference = workspace.sources.find(
          ({ id }) => id === runtime.current?.semanticSourceId,
        )
        const datasetReference = workspace.datasets.find(
          (candidate) =>
            candidate.sourceId === sourceReference?.id && candidate.datasetId === datasetId,
        )
        if (sourceReference === undefined || datasetReference === undefined) {
          throw new Error('The selected dataset is not present in the semantic project.')
        }
        const next = await client.openDataset(source.documentId, datasetId, source.generation)
        if (
          sequence !== datasetSequence.current ||
          openedRef.current?.handleId !== opened?.handleId ||
          runtime.current?.source.sourceId !== source.sourceId
        ) {
          await client.closeDataset(next.handleId, next.generation)
          return
        }
        runtime.adopt(sourceReference.id, source, next)
        viewNumber.raise()
        discardPlaneResults()
        setError(undefined)
        openedAt.current = performance.now()
        window.__PJI_WORKBENCH_METRICS__.firstTileMilliseconds = null
        applyProjectMutation(
          datasetSelectMutation(sourceReference.id, datasetReference.id, next.selection),
        )
        const previous = opened
        setOpened(next)
        setSelection(next.selection)
        setComponent(0)
        setMapping(
          authoredOmeZarrDisplayMapping(next.dataset.metadata) ?? {
            mode: 'linear',
            range: 'auto',
          },
        )
        if (previous !== undefined) await client.closeDataset(previous.handleId, source.generation)
      } catch (datasetError) {
        // A person who went on to another image or project does not wait for this one.
        if (
          sequence !== datasetSequence.current ||
          openedRef.current?.handleId !== opened?.handleId
        )
          return
        setError(datasetError instanceof Error ? datasetError.message : 'Unable to open dataset')
      }
    },
    [
      applyProjectMutation,
      changeSpectrum,
      client,
      opened,
      runtime,
      source,
      workspace.datasets,
      workspace.sources,
      openedAt,
      openedRef,
      setComponent,
      setError,
      setMapping,
      setOpened,
      setSelection,
      viewNumber,
      discardPlaneResults,
    ],
  )

  // The axes of all steps since the plane that the Worker accepted last. A quick step replaces the
  // one before it, and the two together can lead back to the same plane.
  const steps = useRef<{ readonly from?: PlaneSelection; readonly axisIds: Set<string> }>(undefined)
  const changeSelection = useCallback(
    (next: PlaneSelection, gesture?: symbol, fromSlider = false): void => {
      if (!opened) return
      const from = currentSnapshot().active?.plane
      if (from !== steps.current?.from || steps.current === undefined)
        steps.current = { ...(from && { from }), axisIds: new Set() }
      const { axisIds } = steps.current
      for (const { axisId, index } of next.fixedIndices)
        if (selection?.fixedIndices.find((item) => item.axisId === axisId)?.index !== index)
          axisIds.add(axisId)
      viewNumber.raise()
      discardPlaneResults()
      setRenderSettled(false)
      // Keep keyboard repeats and fast pointer moves in sync while the Worker
      // acknowledges the latest plane. Only accepted planes enter history.
      if (fromSlider) setSelection(next)
      void client
        .setPlane(opened.handleId, opened.generation, next)
        .then(
          viewNumber.only(() => {
            const active = currentSnapshot().active
            const materialized = runtime.current
            if (!active || materialized?.dataset.handleId !== opened.handleId) return
            const { spectrum, ...base } = active
            const keep =
              spectrum?.kind === 'series' ||
              (spectrum?.kind === 'pixel' &&
                next.resolutionLevel === 0 &&
                next.displayAxes.every((id, i) => id === active.plane.displayAxes[i]))
            const before = {
              ...active.plane,
              fixedIndices: active.plane.fixedIndices.filter(({ axisId }) => !axisIds.has(axisId)),
            }
            applyProjectMutation(
              {
                kind: 'dataset.select',
                selection: {
                  ...base,
                  plane: next,
                  ...(keep ? { spectrum: atPlane(spectrum, before, next) } : {}),
                },
              },
              gesture,
            )
            runtime.adopt(active.sourceId, materialized.source, { ...opened, selection: next })
            if (!fromSlider) setSelection(next)
          }),
        )
        .catch(
          viewNumber.only((error: unknown) => {
            if (openedRef.current?.handleId !== opened.handleId) return
            steps.current = undefined
            setSelection(currentSnapshot().active?.plane)
            setError(error instanceof Error ? error.message : 'Plane selection failed')
          }),
        )
    },
    [
      applyProjectMutation,
      client,
      currentSnapshot,
      discardPlaneResults,
      opened,
      runtime,
      selection,
      setRenderSettled,
      openedRef,
      setError,
      setSelection,
      viewNumber,
    ],
  )

  const changeIndex = useCallback(
    (axisId: string, index: number, gesture?: symbol) => {
      if (!selection) return
      changeSelection(
        {
          ...selection,
          fixedIndices: selection.fixedIndices.map((item) =>
            item.axisId === axisId ? { axisId, index } : item,
          ),
        },
        gesture,
        true,
      )
    },
    [changeSelection, selection],
  )

  /** The plane before or after this one, along the axis of the open spectrum or the first one. */
  const stepPlane = useCallback(
    (step: -1 | 1, gesture?: symbol): void => {
      if (opened === undefined || selection === undefined) return
      const axis = steppedAxis(opened.dataset, selection, spectrum)
      const index = selection.fixedIndices.find(({ axisId }) => axisId === axis?.id)?.index
      if (axis === undefined || index === undefined) return
      const next = index + step
      if (next >= 0 && next < planeCount(opened.dataset, selection, axis))
        changeIndex(axis.id, next, gesture)
    },
    [changeIndex, opened, selection, spectrum],
  )

  const changeComponent = useCallback(
    (next: number): void => {
      discardPlaneResults()
      if (workspace.active !== undefined) {
        applyProjectMutation({
          kind: 'dataset.select',
          selection: { ...workspace.active, component: next },
        })
      }
      setComponent(next)
    },
    [applyProjectMutation, workspace.active, discardPlaneResults, setComponent],
  )

  const changeMapping = useCallback(
    (input: DisplayMapping): void => {
      // The project keeps "automatic", not the numbers that it gives for one plane.
      const { minimum: _minimum, maximum: _maximum, ...automatic } = input
      const next = input.range === 'auto' && input.omeZarrChannels === undefined ? automatic : input
      const layer = workspace.layers.find(
        ({ datasetReferenceId }) => datasetReferenceId === workspace.active?.datasetReferenceId,
      )
      if (layer !== undefined) {
        applyProjectMutation({ kind: 'display.set-layer', layer: { ...layer, mapping: next } })
      }
      setMapping(next)
    },
    [applyProjectMutation, workspace.active?.datasetReferenceId, workspace.layers, setMapping],
  )

  useEffect(() => {
    if (
      source === undefined ||
      (source.source.kind !== 'ome-zarr-remote' &&
        source.source.kind !== 'ome-zarr-directory' &&
        source.source.kind !== 'ome-zarr-zip')
    ) {
      setSourceDiagnostics(undefined)
      return
    }
    let cancelled = false
    const tick = async (): Promise<void> => {
      // A Worker that stopped has a card of its own.
      const report = await client.diagnostics(source.sourceId).catch(() => undefined)
      if (!cancelled && report !== undefined) setSourceDiagnostics(report.sources[0])
    }
    void tick()
    const interval = window.setInterval(() => void tick(), 2_000)
    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [client, source])

  return {
    changeComponent,
    changeIndex,
    changeMapping,
    changeSelection,
    changeSpectrum,
    pageRequest,
    pinnedRequest,
    probeAxis,
    selectDataset,
    sourceDiagnostics,
    spectrum,
    stepPlane,
  } as const
}

export type ViewChanges = ReturnType<typeof useViewChanges>
