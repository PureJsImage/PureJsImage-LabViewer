import type { ExampleScenarioV1 } from '@pji-workbench/test-corpus'
import { type RefObject, useCallback, useEffect, useRef } from 'react'

import { creditOf, loadExample, paperOf } from '../features/paper/example-paper.js'
import { usePaper } from '../features/paper/usePaper.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import { useEvidence } from './useEvidence.js'
import type { Messages } from './useMessages.js'
import type { Panels } from './usePanels.js'
import type { SpectrumFiles } from './useSpectrumFile.js'

/** A citation is a small text. A larger JSON file is something else. */
const LARGEST_CITATION = 1_000_000
const RAIL = 44
const PAGES = 160
const TOOLS = 36

const isPdf = ({ name, type }: File): boolean => type === 'application/pdf' || /\.pdf$/iu.test(name)
const isJson = ({ name, size }: File): boolean => /\.json$/iu.test(name) && size <= LARGEST_CITATION

/** Papers in the workbench. A paper lies over the image, and closing it shows the image again. */
export function usePapers({
  messages,
  onChooseFile,
  panels,
  panelWidth,
  projectId,
  session,
  spectrumFile,
  workbenchRoot,
}: {
  readonly messages: Messages
  readonly onChooseFile: () => void
  readonly panels: Panels
  readonly panelWidth: number
  readonly projectId: string
  readonly session: AnalysisSession
  readonly spectrumFile: SpectrumFiles
  readonly workbenchRoot: RefObject<HTMLDivElement | null>
}) {
  const { appendLog, setError, setReaderNotice } = messages
  const { openInspector, setFilesOpen, setInspectorTab, setShowInspector } = panels
  const { activity } = session
  const { close: closeSpectrum } = spectrumFile
  const evidence = useEvidence()
  const { cancel, check, close, open, opening, view } = usePaper({
    evidence,
    onChooseFile,
    onShowPanel: () => openInspector('info'),
    room: () => {
      const frame = workbenchRoot.current?.querySelector('.workbench-primary')
      const { width, height } = frame?.getBoundingClientRect() ?? { width: 1_024, height: 768 }
      return { width: width - RAIL - PAGES - panelWidth, height: height - TOOLS }
    },
  })

  const show = useCallback(
    async (...[file, options]: Parameters<typeof open>): Promise<boolean> => {
      // The image that was still opening would come after the paper and take its place.
      activity.current.cancelOpen()
      setError(undefined)
      if (!(await open(file, options))) return false
      closeSpectrum()
      setReaderNotice(undefined)
      setInspectorTab('info')
      setShowInspector(false)
      setFilesOpen(false)
      appendLog(`Opened ${file.name}`)
      return true
    },
    [
      activity,
      appendLog,
      closeSpectrum,
      open,
      setError,
      setFilesOpen,
      setInspectorTab,
      setReaderNotice,
      setShowInspector,
    ],
  )

  /** Opens a PDF, with the citation that was chosen together with it. */
  const openPaper = useCallback(
    async (file: File, saved?: File): Promise<void> => {
      try {
        const text = await saved?.text()
        const citation =
          saved && text !== undefined
            ? { name: saved.name, text, content: await evidence.readCitation(text) }
            : undefined
        await show({ name: file.name, blob: file }, citation ? { citation } : {})
      } catch (error) {
        setError(error instanceof Error ? error.message : 'The paper could not be opened.')
      }
    },
    [evidence, setError, show],
  )

  /** For the open paper. */
  const checkCitation = useCallback(
    async (file: File): Promise<void> => {
      try {
        setError(undefined)
        const text = await file.text()
        check({ name: file.name, text, content: await evidence.readCitation(text) })
      } catch (error) {
        setError(error instanceof Error ? error.message : 'The citation could not be read.')
      }
    },
    [check, evidence, setError],
  )

  /** True when the files were for a paper. All others are for the readers of images. */
  const openFiles = useCallback(
    (files: readonly File[]): boolean => {
      const paper = files.find(isPdf)
      const citation = files.find(isJson)
      if (paper) void openPaper(paper, citation)
      else if (view && citation && files.length === 1) void checkCitation(citation)
      else return false
      return true
    },
    [checkCitation, openPaper, view],
  )

  /** False when the example is not a paper. */
  const openExample = useCallback(
    async (scenario: ExampleScenarioV1, signal: AbortSignal): Promise<boolean> => {
      const example = paperOf(scenario)
      if (!example) return false
      const file = await loadExample(example, signal)
      const shown = await show(file, { credit: creditOf(scenario), signal })
      signal.throwIfAborted()
      if (!shown) throw new DOMException('Another file was opened.', 'AbortError')
      return true
    },
    [show],
  )

  // A paper is a view and no part of a project. Another project starts without it.
  const project = useRef(projectId)
  useEffect(() => {
    if (project.current === projectId) return
    project.current = projectId
    cancel()
    close()
  }, [cancel, close, projectId])

  return { cancel, close, openExample, openFiles, opening, openPaper, view } as const
}

export type Papers = ReturnType<typeof usePapers>
