import type { OpenedDatasetDescriptor, OpenedSourceDescriptor } from '@pji-workbench/contracts'
import {
  authoredOmeZarrDisplayMapping,
  type ImagingWorkerClient,
  prepareLocalFiles,
  requiresLocalFolder,
  savedReaderSelection,
  selectOmeZarrDirectoryRoot,
} from '@pji-workbench/imaging'
import { localSourceLocator, sourceRebindMutation } from '@pji-workbench/workbench-core'
import {
  type SemanticSourceId,
  type SourceIdentityDecision,
  sourceIdentityDecision,
  validateSemanticIdentity,
  type WorkspaceSourceReference,
} from '@pji-workbench/workspace'
import { useCallback, useRef, useState } from 'react'
import type { WorkspaceHistoryControls } from '../features/project/useWorkspaceHistory.js'
import {
  directoryFingerprintForFiles,
  locatorForOpenedOmeZarr,
  omeZarrOpenErrorCopy,
  pickOmeZarrDirectoryFiles,
  withOmeZarrOpenError,
} from '../features/source/ome-zarr-open.js'
import { hasOtherSize, wrongFile } from './missing-file.js'
import { openProblem } from './open-problem.js'
import { projectReadNow } from './saved-counts.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import type { Messages } from './useMessages.js'
import type { Opening } from './useOpening.js'
import type { Panels } from './usePanels.js'
import type { Project } from './useProject.js'
import type { View } from './useView.js'
import type { WorkbenchServices } from './WorkbenchProviders.js'

/** Giving a project its local files again. Another file needs the consent of the person. */
export function useRebind({
  client,
  history,
  messages,
  opening,
  panels,
  project,
  runtime,
  session,
  uncover,
  view,
}: {
  readonly client: ImagingWorkerClient
  readonly history: WorkspaceHistoryControls
  readonly messages: Messages
  readonly opening: Opening
  readonly panels: Panels
  readonly project: Project
  readonly runtime: WorkbenchServices['runtime']
  readonly session: AnalysisSession
  readonly uncover: () => void
  readonly view: View
}) {
  const { applyProjectMutation, currentSnapshot, historyState, replaceWorkspace } = history
  const workspace = historyState.snapshot
  const { appendLog, setError, setProblem } = messages
  const { endOpening, lastOpen, omeZarrDirectoryInput, omeZarrZipInput, setStatus } = opening
  const { setShowInspector } = panels
  const { openAgain, rebindSourceId, setRebindSourceId } = project
  const { activity } = session
  const { setComponent, setMapping, setOpened, setSelection, setSource, viewNumber } = view
  const [identityMismatch, setIdentityMismatch] = useState<{
    readonly sourceId: SemanticSourceId
    readonly expected: WorkspaceSourceReference['identity']
    readonly actual: WorkspaceSourceReference['identity']
    readonly files: readonly File[]
    readonly openedSource: OpenedSourceDescriptor
    readonly openedDataset: OpenedDatasetDescriptor
  }>()
  const rebindInput = useRef<HTMLInputElement>(null)
  const rebindFolderInput = useRef<HTMLInputElement>(null)

  const applyRebind = useCallback(
    (
      sourceId: SemanticSourceId,
      files: readonly File[],
      nextSource: OpenedSourceDescriptor,
      nextDataset: OpenedDatasetDescriptor,
      identity?: SourceIdentityDecision,
    ): void => {
      const primary = files[0]
      if (primary === undefined) return
      const reboundLocator = nextSource.source.kind.startsWith('ome-zarr')
        ? locatorForOpenedOmeZarr(nextSource, files)
        : localSourceLocator(files)
      // The next change replaces the saved description of the file, which shows what has to change.
      const project = currentSnapshot()
      const read = projectReadNow(project, nextDataset.dataset, identity)
      if (read.snapshot !== project) replaceWorkspace(read.snapshot)
      applyProjectMutation(sourceRebindMutation(sourceId, files, nextSource, reboundLocator))
      runtime.bindLocalFiles(sourceId, files)
      runtime.adopt(sourceId, nextSource, nextDataset)
      viewNumber.raise()
      uncover()
      const snapshot = currentSnapshot()
      const saved = snapshot.active
      setComponent(saved?.component ?? 0)
      const layer = snapshot.layers.find(
        (item) => item.datasetReferenceId === saved?.datasetReferenceId,
      )
      setShowInspector(false)
      setSource(nextSource)
      setOpened(nextDataset)
      setSelection(nextDataset.selection)
      setMapping(
        layer?.mapping ??
          authoredOmeZarrDisplayMapping(nextDataset.dataset.metadata) ?? {
            mode: 'linear',
            range: 'auto',
          },
      )
      setRebindSourceId(undefined)
      setIdentityMismatch(undefined)
      setError(undefined)
      endOpening(lastOpen.current)
      appendLog(`Opened ${primary.name} again for this project`)
      void openAgain(snapshot, nextDataset, read.changes)
    },
    [
      appendLog,
      applyProjectMutation,
      currentSnapshot,
      endOpening,
      lastOpen,
      openAgain,
      replaceWorkspace,
      runtime,
      setComponent,
      setError,
      setMapping,
      setOpened,
      setRebindSourceId,
      setSelection,
      setShowInspector,
      setSource,
      uncover,
      viewNumber,
    ],
  )

  const rebindFiles = useCallback(
    async (input: readonly File[], sourceId = rebindSourceId): Promise<void> => {
      const sourceReference = workspace.sources.find(({ id }) => id === sourceId)
      let files: readonly File[]
      try {
        files =
          sourceReference?.locator.kind === 'local'
            ? prepareLocalFiles(input, sourceReference.reader.id, sourceReference.locator.name)
            : input
      } catch (error) {
        setError(error instanceof Error ? error.message : 'Invalid local file selection.')
        return
      }
      const primary = files[0]
      const activeDataset = workspace.datasets.find(
        ({ id }) => id === workspace.active?.datasetReferenceId,
      )
      if (sourceReference === undefined || primary === undefined || activeDataset === undefined)
        return
      // Opening another file, Esc and a new project cancel this.
      const turn = ++lastOpen.current
      const { generation: nextGeneration, signal } = activity.current.startOpen()
      setStatus('opening')
      setError(undefined)
      try {
        const locator = sourceReference.locator
        const open = async () => {
          if (locator.kind === 'ome-zarr-directory') {
            const selected = selectOmeZarrDirectoryRoot(files)
            const fingerprint = await directoryFingerprintForFiles(files)
            if (fingerprint !== locator.directoryFingerprint) {
              const opened = await client.openOmeZarrDirectory(
                files,
                selected.root,
                nextGeneration,
                signal,
              )
              const descriptor = opened.datasets.find(({ id }) => id === activeDataset.datasetId)
              if (descriptor === undefined) {
                throw new Error('The selected directory does not contain the saved dataset.')
              }
              const nextDataset = await client.openDataset(
                opened.documentId,
                descriptor.id,
                nextGeneration,
                signal,
              )
              setIdentityMismatch({
                sourceId: sourceReference.id,
                expected: sourceReference.identity,
                actual: validateSemanticIdentity(opened.identity),
                files,
                openedSource: opened,
                openedDataset: nextDataset,
              })
              setProblem(wrongFile(files, sourceReference))
              endOpening(turn)
              return undefined
            }
            return client.openOmeZarrDirectory(files, selected.root, nextGeneration, signal)
          }
          if (locator.kind === 'ome-zarr-zip') {
            return client.openOmeZarrZip(primary, nextGeneration, signal)
          }
          return client.openLocal(
            files,
            primary,
            nextGeneration,
            signal,
            savedReaderSelection(sourceReference.reader.id, activeDataset.datasetId),
          )
        }
        const nextSource = await (locator.kind === 'local' ? open() : withOmeZarrOpenError(open))
        if (nextSource === undefined) return
        const descriptor = nextSource.datasets.find(({ id }) => id === activeDataset.datasetId)
        if (descriptor === undefined) {
          throw new Error('The selected files do not contain the saved dataset.')
        }
        const nextDataset = await client.openDataset(
          nextSource.documentId,
          descriptor.id,
          nextGeneration,
          signal,
        )
        const actual = validateSemanticIdentity(nextSource.identity)
        const identity = sourceIdentityDecision(sourceReference.identity, actual)
        if (identity.kind === 'mismatch') {
          setIdentityMismatch({
            sourceId: sourceReference.id,
            expected: sourceReference.identity,
            actual,
            files,
            openedSource: nextSource,
            openedDataset: nextDataset,
          })
          setProblem(wrongFile(files, sourceReference))
          endOpening(turn)
          return
        }
        const saved = workspace.active
        if (
          !saved ||
          saved.datasetReferenceId !== activeDataset.id ||
          saved.component >= descriptor.components.length
        )
          throw new Error('The saved dataset selection is unavailable.')
        await client.setPlane(nextDataset.handleId, nextGeneration, saved.plane)
        signal.throwIfAborted()
        activity.current.completeOpen(nextGeneration)
        applyRebind(
          sourceReference.id,
          files,
          nextSource,
          { ...nextDataset, selection: saved.plane },
          identity,
        )
      } catch (rebindError) {
        endOpening(turn)
        if (signal.aborted) return
        // A file of another size is another file, whatever the reader says about it.
        setProblem(
          hasOtherSize(files, sourceReference)
            ? wrongFile(files, sourceReference)
            : openProblem(
                sourceReference.locator.kind === 'local'
                  ? rebindError
                  : new Error(omeZarrOpenErrorCopy(rebindError)),
                { files, hasImage: false, name: sourceReference.label },
              ),
        )
      }
    },
    [
      applyRebind,
      client,
      endOpening,
      rebindSourceId,
      workspace.active,
      workspace.datasets,
      workspace.sources,
      activity,
      setError,
      setProblem,
      lastOpen,
      setStatus,
    ],
  )

  const beginRebind = useCallback(
    (sourceId: SemanticSourceId): void => {
      setRebindSourceId(sourceId)
      const reference = workspace.sources.find(({ id }) => id === sourceId)
      const locator = reference?.locator
      if (
        reference &&
        locator?.kind === 'local' &&
        (requiresLocalFolder(reference.reader.id) ||
          locator.name === '.zgroup' ||
          locator.companionNames.some((name) => name.includes('/')))
      ) {
        rebindFolderInput.current?.click()
        return
      }
      if (locator?.kind === 'ome-zarr-directory') {
        void pickOmeZarrDirectoryFiles()
          .then((files) => {
            if (files === undefined) omeZarrDirectoryInput.current?.click()
            else void rebindFiles(files, sourceId)
          })
          .catch((error: unknown) => setError(omeZarrOpenErrorCopy(error)))
        return
      }
      if (locator?.kind === 'ome-zarr-zip') {
        omeZarrZipInput.current?.click()
        return
      }
      rebindInput.current?.click()
    },
    [
      rebindFiles,
      workspace.sources,
      omeZarrDirectoryInput,
      omeZarrZipInput,
      setError,
      setRebindSourceId,
    ],
  )

  return {
    applyRebind,
    beginRebind,
    identityMismatch,
    rebindFiles,
    rebindFolderInput,
    rebindInput,
    setIdentityMismatch,
  } as const
}

export type Rebind = ReturnType<typeof useRebind>
