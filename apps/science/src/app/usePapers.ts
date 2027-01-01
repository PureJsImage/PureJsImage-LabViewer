import type { CitationContent } from '@pji-workbench/contracts'
import type { ExampleScenarioV1 } from '@pji-workbench/test-corpus'
import { type RefObject, useCallback, useRef } from 'react'
import { readLabBlock } from '../features/citation/lab-block.js'
import { citationProblem } from '../features/evidence/citation-words.js'
import { creditOf, loadExample, paperOf } from '../features/paper/example-paper.js'
import type { PaperCitation } from '../features/paper/paper-view-types.js'
import { PaperNotOpened, usePaper } from '../features/paper/usePaper.js'
import { paperProblem } from './open-problem.js'
import type { AnalysisSession } from './useAnalysisSession.js'
import { useEvidence } from './useEvidence.js'
import type { Messages } from './useMessages.js'
import type { Panels } from './usePanels.js'
import type { SpectrumFiles } from './useSpectrumFile.js'

const RAIL = 44
const PAGES = 160
const TOOLS = 36

/** A page is only in a paper. A stored picture is told by the name of its file, or by the Lab. */
const isOfPaper = ({ file, lab, page }: CitationContent): boolean =>
  page !== undefined ||
  /\.pdf$/iu.test(file.name ?? '') ||
  readLabBlock(lab)?.kind === 'Stored picture'

/** Papers in the workbench. A paper lies over the image, and closing it shows the image again. */
export function usePapers({
  hasImage,
  messages,
  onChooseFile,
  panels,
  panelWidth,
  session,
  spectrumFile,
  workbenchRoot,
}: {
  /** An image is open, perhaps under the paper. */
  readonly hasImage: boolean
  readonly messages: Messages
  readonly onChooseFile: () => void
  readonly panels: Panels
  readonly panelWidth: number
  readonly session: AnalysisSession
  readonly spectrumFile: SpectrumFiles
  readonly workbenchRoot: RefObject<HTMLDivElement | null>
}) {
  const { appendLog, setError, setProblem, setReaderNotice } = messages
  const { openInspector, setFilesOpen, setInspectorTab, setShowInspector } = panels
  const { activity } = session
  const { close: closeSpectrum } = spectrumFile
  const evidence = useEvidence()
  const { check, close, open, opening, view } = usePaper({
    evidence,
    onChooseFile,
    onShowPanel: () => openInspector('info'),
    room: () => {
      const frame = workbenchRoot.current?.querySelector('.workbench-primary')
      const { width, height } = frame?.getBoundingClientRect() ?? { width: 1_024, height: 768 }
      return { width: width - RAIL - PAGES - panelWidth, height: height - TOOLS }
    },
  })

  /**
   * The paper that is on its way, from the click on. Its citation and the file of an example load
   * first, and in this time a person can open something else or start a new project.
   */
  const way = useRef<AbortController>(undefined)
  const cancel = useCallback((): void => way.current?.abort(), [])
  const start = useCallback(
    (outer?: AbortSignal): AbortSignal => {
      cancel()
      way.current = new AbortController()
      return outer ? AbortSignal.any([way.current.signal, outer]) : way.current.signal
    },
    [cancel],
  )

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

  /** Nothing when the file is no good citation. A message says why. */
  const read = useCallback(
    async (file: File, signal?: AbortSignal): Promise<PaperCitation | undefined> => {
      try {
        const text = await file.text()
        return { name: file.name, text, content: await evidence.readCitation(text) }
      } catch (error) {
        if (!signal?.aborted) setError(citationProblem(error))
        return undefined
      }
    },
    [evidence, setError],
  )

  const before = view !== undefined ? 'paper' : hasImage ? 'image' : undefined

  /** Opens a PDF with its citation. False when it did not open. */
  const openPaper = useCallback(
    async (file: File, saved?: File): Promise<boolean> => {
      const signal = start()
      try {
        const citation = saved && (await read(saved, signal))
        if ((saved && !citation) || signal.aborted) return false
        return await show(
          { name: file.name, blob: file },
          { signal, ...(citation ? { citation } : {}) },
        )
      } catch (error) {
        if (error instanceof PaperNotOpened)
          setProblem(paperProblem(error.file, error.reason, before))
        else setError(error instanceof Error ? error.message : 'The paper could not be opened.')
        return false
      }
    },
    [before, read, setError, setProblem, show, start],
  )

  /** For the open paper. False when no paper is open, or when the citation is about other data. */
  const checkCitation = useCallback(
    async (file: File): Promise<boolean> => {
      if (view === undefined) return false
      setError(undefined)
      const citation = await read(file)
      // A citation that cannot be read leaves the paper open.
      return citation === undefined || (isOfPaper(citation.content) && check(citation))
    },
    [check, read, setError, view],
  )

  /** False when the example is not a paper. */
  const openExample = useCallback(
    async (scenario: ExampleScenarioV1, outer: AbortSignal, saved?: File): Promise<boolean> => {
      const example = paperOf(scenario)
      if (!example) return false
      const signal = start(outer)
      const citation = saved && (await read(saved, signal))
      const file = await loadExample(example, signal)
      const shown = await show(file, {
        credit: creditOf(scenario),
        signal,
        ...(citation ? { citation } : {}),
      })
      signal.throwIfAborted()
      if (!shown) throw new DOMException('Another file was opened.', 'AbortError')
      return true
    },
    [read, show, start],
  )

  return { cancel, checkCitation, close, openExample, opening, openPaper, view } as const
}

export type Papers = ReturnType<typeof usePapers>
