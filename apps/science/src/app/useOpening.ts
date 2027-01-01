import type { OpenedDatasetDescriptor, OpenedSourceDescriptor } from '@pji-workbench/contracts'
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
import { sortChosenFiles } from './chosen-files.js'
import { openName, openProblem } from './open-problem.js'
import { wholePlaneRoi } from './plane-regions.js'
import type { AdvancedAnalysis } from './useAdvancedAnalysis.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { AnalysisGraphOutcome, Measurements } from './useMeasurements.js'
import type { Messages } from './useMessages.js'
import type { Panels } from './usePanels.js'
import type { Papers } from './usePapers.js'
import type { ParticleAnalysis } from './useParticleAnalysis.js'
import type { SpectrumFiles } from './useSpectrumFile.js'
import type { View } from './useView.js'
import type { WorkbenchServices } from './WorkbenchProviders.js'

export type OpenStatus = 'ready' | 'opening' | 'crashed'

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
  spectrumFile,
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
  readonly spectrumFile: SpectrumFiles
  readonly view: View
}) {
  const { setBatchRows } = advanced
  const { applyProjectMutation, currentSnapshot } = history
  const { executeAnalysisGraph, openedCitation } = measurements
  const { connect: connectCitation, leave: leaveCitation, open: readCitation } = openedCitation
  const { appendLog, setError, setProblem, setReaderNotice } = messages
  const { setInspectorTab, setShowInspector, showSeveralFiles } = panels
  const {
    cancel: cancelPaper,
    checkCitation: checkPaperCitation,
    close: closePaper,
    openExample: openPaperExample,
    openPaper,
  } = papers
  const { close: closeSpectrum, show: showSpectrum } = spectrumFile
  const { setParticleSettings } = particles
  const { setScriptArtifactId, setScriptRecipe, setScriptStudioOpen } = scripts
  const {
    activity,
    discardPlaneResults,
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
  /** Counts what a person asked to open. Files that were chosen before the last one do not open. */
  const asked = useRef(0)

  useEffect(() => {
    void client
      .initialize()
      .then(() => setWorkerReady(true))
      .catch((initializationError: unknown) => {
        setWorkerReady(false)
        appendLog(
          initializationError instanceof Error
            ? initializationError.message
            : 'The part that reads files did not start.',
        )
        setStatus('crashed')
      })
    return client.onCrash((crash) => {
      setWorkerReady(false)
      setStatus('crashed')
      // Nothing of the image on the screen is in the next Worker.
      runtime.clearRuntime()
      appendLog(crash.message)
    })
  }, [appendLog, client, runtime])

  /**
   * Ends the opening with this number, unless a newer one runs. `isLost`: the image on the screen
   * belongs to a Worker that is gone, so it has to be read again. An empty Lab has no such image,
   * and its next file starts the Worker.
   */
  const endOpening = useCallback(
    (
      turn: number,
      isLost = openedRef.current !== undefined && runtime.current === undefined,
    ): void => {
      setWorkerReady(!client.hasStopped)
      if (turn === lastOpen.current) setStatus(isLost ? 'crashed' : 'ready')
    },
    [client, openedRef, runtime],
  )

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
      closeSpectrum()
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
      appendLog(`Opened ${nextSource.source.name}`)
      return nextDataset
    },
    [
      appendLog,
      applyProjectMutation,
      closePaper,
      closeSpectrum,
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
      asked.current += 1
      const { generation: nextGeneration, signal: activitySignal } = activity.current.startOpen()
      const signal = reviewSignal ? AbortSignal.any([activitySignal, reviewSignal]) : activitySignal
      const name = openName(files, locator)
      const turn = ++lastOpen.current
      cancelPaper()
      leaveCitation(files ?? [])
      setStatus('opening')
      setOpeningName(name)
      setError(undefined)
      try {
        const openedResult = await opener(nextGeneration, signal)
        const nextSource = 'dataset' in openedResult ? openedResult.source : openedResult
        if (nextSource.seriesPreview) {
          if (signal.aborted) {
            await workerClient.closeSource(nextSource.sourceId, nextSource.generation)
            signal.throwIfAborted()
          }
          closePaper()
          showSpectrum({
            source: nextSource,
            locator: typeof locator === 'function' ? locator(nextSource) : locator,
            preview: nextSource.seriesPreview,
            isOpen: true,
          })
          setReaderNotice(undefined)
          appendLog(`Opened ${nextSource.source.name}`)
          endOpening(turn)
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
        endOpening(turn)
        return nextDataset
      } catch (openError) {
        if (signal.aborted) {
          appendLog('Opening was cancelled. Nothing was changed.')
        } else if (openError instanceof NoImagePlaneError && !throwOnError) {
          const { preview, source: closed } = openError
          closePaper()
          showSpectrum({ source: closed, preview, isOpen: false })
        } else if (!reviewSignal) {
          setProblem(
            openProblem(openError, {
              files,
              hasImage: openedRef.current !== undefined,
              name,
            }),
          )
        }
        endOpening(turn)
        if (throwOnError) throw openError
        return undefined
      } finally {
        if (turn === lastOpen.current) setOpeningName(undefined)
        finishUxTask()
      }
    },
    [
      activity,
      appendLog,
      cancelPaper,
      client,
      closePaper,
      endOpening,
      finishOpen,
      leaveCitation,
      openedRef,
      runtime,
      setError,
      setProblem,
      setReaderNotice,
      showSpectrum,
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
    async (scenario: ExampleScenarioV1, signal: AbortSignal, citation?: File): Promise<void> => {
      asked.current += 1
      if (citation === undefined) leaveCitation([])
      if (await openPaperExample(scenario, signal, citation)) return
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
        // A prepared analysis would hide the cited place.
        const preset = citation === undefined ? scenario.initialAnalysis : undefined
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
          appendLog(`Ran the analysis of this example: ${preset.title}`)
        }
      } finally {
        signal.removeEventListener('abort', cancel)
      }
    },
    [
      appendLog,
      client,
      executeAnalysisGraph,
      leaveCitation,
      openPaperExample,
      openSample,
      runOpen,
      runtime,
      waitForOpenedDatasetEffects,
      activity,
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
      appendLog(`Opened the script of this example: ${workflow.title}`)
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

  const openImages = useCallback(
    (input: readonly File[], selection?: LocalReaderSelection): void => {
      let files: readonly File[]
      try {
        files = prepareLocalFiles(input, selection?.readerId)
      } catch (error) {
        setError(error instanceof Error ? error.message : 'Invalid local file selection.')
        return
      }
      const primary = files[0]
      if (primary === undefined) return
      void runOpen(
        (nextGeneration, signal) =>
          client.openLocal(files, primary, nextGeneration, signal, selection, 'paged'),
        localSourceLocator(files),
        false,
        client,
        files,
      )
    },
    [client, runOpen, setError],
  )

  /** Another project comes. It takes no file that was chosen before and is still being checked. */
  const forgetChosen = useCallback((): void => {
    asked.current += 1
    leaveCitation([])
  }, [leaveCitation])

  /** The open paper checks a citation about a paper. All others need the image area. */
  const openCitation = useCallback(
    async (citation: File, cited?: File): Promise<void> => {
      if (cited === undefined && (await checkPaperCitation(citation))) return
      cancelPaper()
      closePaper()
      closeSpectrum()
      await readCitation(citation, cited)
    },
    [cancelPaper, checkPaperCitation, closePaper, closeSpectrum, readCitation],
  )

  /** Every file that a person chooses or drops comes here. Its content decides, not its name. */
  const openFiles = useCallback(
    (input: readonly File[], selection?: LocalReaderSelection): void => {
      // Files for a chosen reader are what the person says they are.
      if (selection !== undefined) {
        openImages(input, selection)
        return
      }
      asked.current += 1
      const turn = asked.current
      const open = async (): Promise<void> => {
        const chosen = await sortChosenFiles(input)
        if (turn !== asked.current) return
        if (chosen.kind === 'inventory') setInventoryFile(chosen.file)
        else if (chosen.kind === 'citation') await openCitation(chosen.citation)
        else if (chosen.kind === 'paper') {
          leaveCitation([])
          await openPaper(chosen.paper, chosen.citation)
        } else if (chosen.citation === undefined) openImages(chosen.files)
        else {
          // An image that is still opening would come in the meantime and take the citation away.
          activity.current.cancelOpen()
          // Only one file can be cited. It is checked first, and then it opens as the checked one.
          await openCitation(
            chosen.citation,
            chosen.files.length === 1 ? chosen.files[0] : undefined,
          )
          if (turn === asked.current) openImages(chosen.files)
        }
      }
      void open()
    },
    [activity, leaveCitation, openCitation, openImages, openPaper],
  )
  useEffect(
    () =>
      connectCitation({
        openImages,
        openPaper,
        openExample: (scenario, citation) =>
          openExample(scenario, new AbortController().signal, citation),
      }),
    [connectCitation, openExample, openImages, openPaper],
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
    endOpening,
    forgetChosen,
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
    status,
    workerReady,
  } as const
}

export type Opening = ReturnType<typeof useOpening>
