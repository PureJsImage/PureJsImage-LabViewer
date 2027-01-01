import type {
  OpenedDatasetDescriptor,
  OpenedSourceDescriptor,
  SeriesPreview,
  SeriesReadRequest,
} from '@pji-workbench/contracts'
import {
  connectedComponentsGraph,
  DEFAULT_PARTICLE_WORKFLOW,
  histogramGraph,
} from '@pji-workbench/domain-science'
import {
  authoredOmeZarrDisplayMapping,
  type ImagingWorkerClient,
  isStaleIdError,
  type LocalReaderSelection,
  NoImagePlaneError,
  prepareLocalFiles,
  selectOmeZarrDirectoryRoot,
} from '@pji-workbench/imaging'
import {
  type ExampleScenarioV1,
  type ExampleWorkflowV1,
  resolveExampleFixture,
} from '@pji-workbench/test-corpus'
import {
  commitOpenedSource,
  localSourceLocator,
  sampleSourceLocator,
} from '@pji-workbench/workbench-core'
import type { WorkspaceSourceReference } from '@pji-workbench/workspace'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { PublicEnvironment } from '../environment.js'
import { atPlane } from '../features/examples/example-view.js'
import { isPaper } from '../features/paper/usePaper.js'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import type { ScriptStudioState } from '../features/scripts/useScriptStudio.js'
import {
  locatorForOpenedOmeZarr,
  omeZarrOpenErrorCopy,
  pickOmeZarrDirectoryFiles,
  withOmeZarrOpenError,
} from '../features/source/ome-zarr-open.js'
import { RECENT_SOURCE_KEY, readRecentSources } from '../features/source/source-model.js'
import { isCompanion } from '../features/source/spectrum.js'
import { beginUxTask } from '../ux-instrumentation.js'
import { openName, openProblem } from './open-problem.js'
import { wholePlaneRoi } from './plane-regions.js'
import type { AdvancedAnalysis } from './useAdvancedAnalysis.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { AnalysisGraphOutcome, Measurements } from './useMeasurements.js'
import type { Messages } from './useMessages.js'
import type { Panels } from './usePanels.js'
import type { Papers } from './usePapers.js'
import type { ParticleAnalysis } from './useParticleAnalysis.js'
import type { View } from './useView.js'
import type { WorkbenchServices } from './WorkbenchProviders.js'

export type OpenStatus = 'ready' | 'opening' | 'crashed'

/** A file with only spectra. Its source stays open until the dialog closes. */
export function useSeriesPreview(client: ImagingWorkerClient) {
  const [seriesPreview, setSeriesPreview] = useState<{
    preview: SeriesPreview
    request?: SeriesReadRequest
  }>()
  useEffect(() => {
    const request = seriesPreview?.request
    return () => {
      if (request)
        void client.closeSource(request.sourceId, request.generation).catch(() => undefined)
    }
  }, [client, seriesPreview])

  return [seriesPreview, setSeriesPreview] as const
}

/** Opening files, folders, web addresses and examples. A failed open keeps the image before. */
export function useOpening({
  advanced,
  client,
  environment,
  history,
  measurements,
  messages,
  panels,
  papers,
  particles,
  runtime,
  scripts,
  session,
  setSeriesPreview,
  view,
}: {
  readonly advanced: AdvancedAnalysis
  readonly client: ImagingWorkerClient
  readonly environment: PublicEnvironment
  readonly history: WorkspaceHistoryControls
  readonly measurements: Measurements
  readonly messages: Messages
  readonly panels: Panels
  readonly papers: Papers
  readonly particles: ParticleAnalysis
  readonly runtime: WorkbenchServices['runtime']
  readonly scripts: ScriptStudioState
  readonly session: AnalysisSession
  readonly setSeriesPreview: ReturnType<typeof useSeriesPreview>[1]
  readonly view: View
}) {
  const { setBatchRows } = advanced
  const { applyProjectMutation, currentSnapshot } = history
  const { executeAnalysisGraph } = measurements
  const { appendLog, setError, setProblem, setReaderNotice } = messages
  const { setInspectorTab, setShowInspector, showSeveralFiles } = panels
  const {
    cancel: cancelPaper,
    close: closePaper,
    openExample: openPaperExample,
    openFiles: openPaperFiles,
    openPaper,
  } = papers
  const { setParticleSettings } = particles
  const { setScriptArtifactId, setScriptRecipe, setScriptStudioOpen } = scripts
  const {
    activity,
    discardPlaneResults,
    setConnectedPlanReady,
    setConnectivity,
    setThreshold,
    setThresholdControlsOpen,
    setThresholdMode,
  } = session
  const {
    openedAt,
    openedRef,
    setComponent,
    setMapping,
    setOpened,
    setSelection,
    setSource,
    viewNumber,
  } = view
  const [status, setStatus] = useState<OpenStatus>('ready')
  // The name of the file that opens now. The image before stays on the screen until it is there.
  const [openingName, setOpeningName] = useState<string>()
  const lastOpen = useRef(0)
  const [workerReady, setWorkerReady] = useState(false)
  const [inventoryFile, setInventoryFile] = useState<File>()
  const [recentSources, setRecentSources] = useState(() => readRecentSources(window.localStorage))
  const fileInput = useRef<HTMLInputElement>(null)
  const omeZarrZipInput = useRef<HTMLInputElement>(null)
  const omeZarrDirectoryInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void client
      .initialize()
      .then(() => setWorkerReady(true))
      .catch((initializationError: unknown) => {
        setWorkerReady(false)
        appendLog(
          initializationError instanceof Error
            ? initializationError.message
            : 'Worker failed to start',
        )
        setStatus('crashed')
      })
    return client.onCrash((crash) => {
      setWorkerReady(false)
      setStatus('crashed')
      appendLog(crash.message)
    })
  }, [appendLog, client])

  useEffect(() => {
    if (environment.appEnvironment !== 'test') return
    window.__PJI_TEST_CRASH_WORKER__ = () => client.crashForTest()
    return () => {
      delete window.__PJI_TEST_CRASH_WORKER__
    }
  }, [client, environment.appEnvironment])

  const rememberSource = useCallback((name: string): void => {
    setRecentSources((current) => {
      const next = [name, ...current.filter((candidate) => candidate !== name)].slice(0, 6)
      window.localStorage.setItem(RECENT_SOURCE_KEY, JSON.stringify(next))
      return next
    })
  }, [])

  const finishOpen = useCallback(
    async (
      nextSource: OpenedSourceDescriptor,
      locator: WorkspaceSourceReference['locator'],
      signal: AbortSignal,
      workerClient: ImagingWorkerClient,
      preparedDataset?: OpenedDatasetDescriptor,
    ): Promise<OpenedDatasetDescriptor> => {
      const summary = nextSource.datasets.find(
        ({ capabilities }) => capabilities.planeReads.kind !== 'none',
      )
      if (summary === undefined) throw new Error('The document contains no scientific datasets.')
      const nextDataset =
        preparedDataset ??
        (await workerClient.openDataset(
          nextSource.documentId,
          summary.id,
          nextSource.generation,
          signal,
        ))
      const sourceMutation = commitOpenedSource(
        { currentSnapshot, applyMutation: applyProjectMutation },
        nextSource,
        locator,
        nextDataset,
      )
      setParticleSettings(DEFAULT_PARTICLE_WORKFLOW)
      discardPlaneResults()
      setBatchRows([])
      // The science client's replace-one policy has already released the prior handle.
      runtime.adopt(sourceMutation.source.id, nextSource, nextDataset)
      viewNumber.raise()
      closePaper()
      setReaderNotice(undefined)
      setShowInspector(false)
      setSource(nextSource)
      setOpened(nextDataset)
      setSelection(nextDataset.selection)
      setComponent(0)
      setMapping(
        authoredOmeZarrDisplayMapping(nextDataset.dataset.metadata) ?? {
          mode: 'linear',
          range: 'auto',
        },
      )
      setInspectorTab('info')
      if (nextSource.datasets.filter((dataset) => !isCompanion(dataset)).length > 1)
        showSeveralFiles()
      window.__PJI_WORKBENCH_METRICS__.sourceBytes = nextSource.source.size
      const horizontal = nextDataset.dataset.axes.find(
        ({ id }) => id === nextDataset.selection.displayAxes[0],
      )
      const vertical = nextDataset.dataset.axes.find(
        ({ id }) => id === nextDataset.selection.displayAxes[1],
      )
      window.__PJI_WORKBENCH_METRICS__.datasetPixels =
        (horizontal?.length ?? 0) * (vertical?.length ?? 0)
      openedAt.current = performance.now()
      window.__PJI_WORKBENCH_METRICS__.firstTileMilliseconds = null
      rememberSource(nextSource.source.name)
      appendLog(`Opened ${nextSource.source.name} with ${nextSource.reader.id}`)
      return nextDataset
    },
    [
      appendLog,
      applyProjectMutation,
      closePaper,
      currentSnapshot,
      rememberSource,
      runtime,
      openedAt,
      setBatchRows,
      setComponent,
      setInspectorTab,
      setMapping,
      setOpened,
      setParticleSettings,
      setSelection,
      setShowInspector,
      showSeveralFiles,
      setSource,
      viewNumber,
      setReaderNotice,
      discardPlaneResults,
    ],
  )

  const runOpen = useCallback(
    async (
      opener: (
        nextGeneration: number,
        signal: AbortSignal,
      ) => Promise<
        | OpenedSourceDescriptor
        | Readonly<{ source: OpenedSourceDescriptor; dataset: OpenedDatasetDescriptor }>
      >,
      locator:
        | WorkspaceSourceReference['locator']
        | ((source: OpenedSourceDescriptor) => WorkspaceSourceReference['locator']),
      throwOnError = false,
      workerClient = client,
      files?: readonly File[],
      reviewSignal?: AbortSignal,
    ): Promise<OpenedDatasetDescriptor | undefined> => {
      const finishUxTask = beginUxTask('source.open')
      const { generation: nextGeneration, signal: activitySignal } = activity.current.startOpen()
      const signal = reviewSignal ? AbortSignal.any([activitySignal, reviewSignal]) : activitySignal
      const name = openName(files, locator)
      const turn = ++lastOpen.current
      cancelPaper()
      setStatus('opening')
      setOpeningName(name)
      setError(undefined)
      try {
        const openedResult = await opener(nextGeneration, signal)
        const nextSource = 'dataset' in openedResult ? openedResult.source : openedResult
        if (nextSource.seriesPreview) {
          const { sourceId, documentId, generation, seriesPreview: preview } = nextSource
          const series = nextSource.datasets.find(isCompanion)
          const axis = series?.axes[0]
          if (signal.aborted || !series || !axis || preview.x.length === preview.length) {
            await workerClient.closeSource(sourceId, generation)
            signal.throwIfAborted()
            setSeriesPreview({ preview })
          } else {
            setSeriesPreview({
              preview,
              request: {
                sourceId,
                documentId,
                generation,
                datasetId: series.id,
                axisId: axis.id,
                component: 0,
                fixedIndices: [],
                start: 0,
              },
            })
          }
          setStatus('ready')
          return undefined
        }
        const preparedDataset = 'dataset' in openedResult ? openedResult.dataset : undefined
        const resolvedLocator = typeof locator === 'function' ? locator(nextSource) : locator
        const nextDataset = await finishOpen(
          nextSource,
          resolvedLocator,
          signal,
          workerClient,
          preparedDataset,
        )
        if (files !== undefined) {
          const semanticId = runtime.current?.semanticSourceId
          if (semanticId !== undefined) runtime.bindLocalFiles(semanticId, files)
        }
        activity.current.completeOpen(nextGeneration)
        setStatus('ready')
        return nextDataset
      } catch (openError) {
        if (signal.aborted) {
          appendLog('Source opening cancelled; the previous workspace was retained')
        } else if (openError instanceof NoImagePlaneError && !throwOnError) {
          setSeriesPreview({ preview: openError.preview })
        } else if (!reviewSignal) {
          setProblem(
            openProblem(openError, {
              files,
              hasImage: openedRef.current !== undefined,
              name,
            }),
          )
        }
        // Another file can open already. Then this one has nothing more to say.
        if (turn === lastOpen.current) setStatus('ready')
        if (throwOnError) throw openError
        return undefined
      } finally {
        if (turn === lastOpen.current) setOpeningName(undefined)
        finishUxTask()
      }
    },
    [
      appendLog,
      cancelPaper,
      client,
      finishOpen,
      openedRef,
      runtime,
      activity,
      setError,
      setProblem,
      setSeriesPreview,
    ],
  )

  const openSample = useCallback(
    (sampleId = 'generated.calibrated-particles', throwOnError = false) => {
      return runOpen(
        (nextGeneration, signal) => client.openSample(nextGeneration, signal, sampleId),
        sampleSourceLocator(sampleId),
        throwOnError,
      )
    },
    [client, runOpen],
  )

  const waitForOpenedDatasetEffects = useCallback((signal: AbortSignal): Promise<void> => {
    signal.throwIfAborted()
    return new Promise((resolve, reject) => {
      const onAbort = (): void => {
        signal.removeEventListener('abort', onAbort)
        reject(new DOMException('Example action cancelled', 'AbortError'))
      }
      signal.addEventListener('abort', onAbort, { once: true })
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          signal.removeEventListener('abort', onAbort)
          try {
            signal.throwIfAborted()
            resolve()
          } catch (error) {
            reject(error)
          }
        }),
      )
    })
  }, [])

  const openExample = useCallback(
    async (scenario: ExampleScenarioV1, signal: AbortSignal): Promise<void> => {
      if (await openPaperExample(scenario, signal)) return
      const fixture = resolveExampleFixture(scenario.id)
      const cancel = (): void => {
        activity.current.cancelOpen()
        activity.current.cancelAnalysis('Example action cancelled')
      }
      signal.addEventListener('abort', cancel, { once: true })
      try {
        const openFixture = async (): Promise<OpenedDatasetDescriptor> => {
          if (fixture.locator.kind === 'sample') {
            const opened = await openSample(fixture.locator.sampleId, true)
            if (opened === undefined) throw new Error(`Unable to open ${scenario.title}.`)
            return opened
          }
          const locator = fixture.locator
          const opened = await runOpen(
            async (nextGeneration, openSignal) =>
              atPlane(
                client,
                await client.openBundled(locator, nextGeneration, openSignal),
                scenario.view,
              ),
            locator,
            true,
            client,
            undefined,
            // The card of the example says what went wrong, not the whole window.
            signal,
          )
          if (opened === undefined) throw new Error(`Unable to open ${scenario.title}.`)
          return opened
        }
        let openedExample = await openFixture()
        signal.throwIfAborted()
        setParticleSettings(
          scenario.id === 'generated.touching-particles'
            ? { ...DEFAULT_PARTICLE_WORKFLOW, watershed: true }
            : DEFAULT_PARTICLE_WORKFLOW,
        )
        const preset = scenario.initialAnalysis
        if (preset !== undefined) {
          // Let React commit the opened dataset and run its lifecycle effects before tracking the
          // preset analysis. Otherwise cleanup for the previous dataset can cancel the new run.
          await waitForOpenedDatasetEffects(signal)
          signal.throwIfAborted()
          setInspectorTab('analysis')
          if (preset.kind === 'connected-components') {
            // The controls show what ran, so a person can change it and run it again.
            setThreshold(preset.threshold)
            setThresholdMode(preset.mode)
            setConnectivity(preset.connectivity)
            setConnectedPlanReady(false)
            setThresholdControlsOpen(true)
          }
          const runPreset = (
            dataset: OpenedDatasetDescriptor,
          ): Promise<AnalysisGraphOutcome | undefined> =>
            preset.kind === 'histogram'
              ? executeAnalysisGraph(histogramGraph(dataset.selection, preset.component), {
                  roi: wholePlaneRoi(dataset, dataset.selection),
                  commit: true,
                  throwOnError: true,
                  dataset,
                  workerClient: client,
                })
              : executeAnalysisGraph(
                  connectedComponentsGraph({
                    component: preset.component,
                    threshold: preset.threshold,
                    mode: preset.mode,
                    selection: dataset.selection,
                    connectivity: preset.connectivity,
                  }),
                  {
                    overlay: preset.overlay,
                    commit: true,
                    throwOnError: true,
                    dataset,
                    workerClient: client,
                    ...(preset.resultNote === undefined ? {} : { note: preset.resultNote }),
                  },
                )
          const liveDataset = (): OpenedDatasetDescriptor =>
            runtime.current?.dataset ?? openedExample
          const recoverLiveDataset = async (): Promise<OpenedDatasetDescriptor> => {
            openedExample = await openFixture()
            signal.throwIfAborted()
            await waitForOpenedDatasetEffects(signal)
            return liveDataset()
          }
          let succeeded = false
          try {
            succeeded = (await runPreset(liveDataset())) !== undefined
          } catch (presetError) {
            const aborted = presetError instanceof DOMException && presetError.name === 'AbortError'
            if (!aborted && !isStaleIdError(presetError)) throw presetError
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
            signal.throwIfAborted()
            const dataset = isStaleIdError(presetError) ? await recoverLiveDataset() : liveDataset()
            succeeded = (await runPreset(dataset)) !== undefined
          }
          if (!succeeded)
            throw new Error(`${preset.title} could not be applied to ${scenario.title}.`)
          appendLog(`Opened ${scenario.title} with ${preset.title} already applied`)
        }
      } finally {
        signal.removeEventListener('abort', cancel)
      }
    },
    [
      appendLog,
      client,
      executeAnalysisGraph,
      openPaperExample,
      openSample,
      runOpen,
      runtime,
      waitForOpenedDatasetEffects,
      activity,
      setConnectedPlanReady,
      setConnectivity,
      setInspectorTab,
      setParticleSettings,
      setThreshold,
      setThresholdControlsOpen,
      setThresholdMode,
    ],
  )

  const runExampleWorkflow = useCallback(
    async (
      scenario: ExampleScenarioV1,
      workflow: ExampleWorkflowV1,
      signal: AbortSignal,
    ): Promise<void> => {
      await openExample(scenario, signal)
      signal.throwIfAborted()
      setInspectorTab('analysis')
      setScriptRecipe(undefined)
      setScriptArtifactId(workflow.artifactId)
      setScriptStudioOpen(true)
      appendLog(`Prepared example workflow ${workflow.title} for review`)
    },
    [
      appendLog,
      openExample,
      setInspectorTab,
      setScriptArtifactId,
      setScriptRecipe,
      setScriptStudioOpen,
    ],
  )

  const openFiles = useCallback(
    (input: readonly File[], selection?: LocalReaderSelection): void => {
      if (!selection && input.length === 1 && input[0]?.name === 'inventory.json') {
        setInventoryFile(input[0])
        return
      }
      if (!selection && openPaperFiles(input)) return
      let files: readonly File[]
      try {
        files = prepareLocalFiles(input, selection?.readerId)
      } catch (error) {
        setError(error instanceof Error ? error.message : 'Invalid local file selection.')
        return
      }
      const primary = files[0]
      if (primary === undefined) return
      let paper = false
      void runOpen(
        async (nextGeneration, signal) => {
          // A PDF can have any name. Its first bytes tell.
          paper = !selection && (await isPaper(primary))
          if (paper) activity.current.cancelOpen()
          signal.throwIfAborted()
          return client.openLocal(files, primary, nextGeneration, signal, selection, 'paged')
        },
        localSourceLocator(files),
        false,
        client,
        files,
      ).then(() => {
        if (paper) void openPaper(primary)
      })
    },
    [activity, client, openPaper, openPaperFiles, runOpen, setError],
  )

  const openOmeZarrDirectoryFiles = useCallback(
    (files: readonly File[]): void => {
      if (files[0] === undefined) return
      void runOpen(
        (nextGeneration, signal) =>
          withOmeZarrOpenError(async () => {
            const selected = selectOmeZarrDirectoryRoot(files)
            return client.openOmeZarrDirectory(files, selected.root, nextGeneration, signal)
          }),
        (openedSource) => locatorForOpenedOmeZarr(openedSource, files),
        false,
        client,
        files,
      )
    },
    [client, runOpen],
  )

  const openOmeZarrZipFile = useCallback(
    (file: File | undefined): void => {
      if (file === undefined) return
      void runOpen(
        (nextGeneration, signal) =>
          withOmeZarrOpenError(() => client.openOmeZarrZip(file, nextGeneration, signal)),
        (openedSource) => locatorForOpenedOmeZarr(openedSource, [file]),
        false,
        client,
        [file],
      )
    },
    [client, runOpen],
  )

  const requestOmeZarrDirectory = useCallback((): void => {
    void pickOmeZarrDirectoryFiles()
      .then((files) => {
        if (files === undefined) {
          omeZarrDirectoryInput.current?.click()
          return
        }
        openOmeZarrDirectoryFiles(files)
      })
      .catch((error: unknown) => setError(omeZarrOpenErrorCopy(error)))
  }, [openOmeZarrDirectoryFiles, setError])

  const requestOmeZarrZip = useCallback((): void => {
    omeZarrZipInput.current?.click()
  }, [])

  return {
    fileInput,
    inventoryFile,
    omeZarrDirectoryInput,
    omeZarrZipInput,
    /** The number of the newest opening. An older one no longer changes the status. */
    lastOpen,
    openExample,
    openFiles,
    openOmeZarrDirectoryFiles,
    openOmeZarrZipFile,
    openSample,
    openingName,
    recentSources,
    requestOmeZarrDirectory,
    requestOmeZarrZip,
    runExampleWorkflow,
    runOpen,
    setInventoryFile,
    setStatus,
    setWorkerReady,
    status,
    workerReady,
  } as const
}

export type Opening = ReturnType<typeof useOpening>
