import {
  type CitationCheck,
  type CitationContent,
  EvidenceError,
  type OpenedSourceDescriptor,
} from '@pji-workbench/contracts'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import type { EvidenceWorkerClient } from '@pji-workbench/imaging/evidence'
import { type ExampleScenarioV1, enabledExampleScenarios } from '@pji-workbench/test-corpus'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { View } from '../../app/useView.js'
import { exampleOfFile } from '../examples/example-model.js'
import { placeAtLevel } from '../measure/image-level.js'
import { paperOf } from '../paper/example-paper.js'
import { isPaper } from '../paper/usePaper.js'
import { presentText } from './citation-words.js'
import { isPlaneShown, planeTarget } from './cited-plane.js'
import { sha256Of } from './file-hash.js'
import { showCitation } from './useCitation.js'

/** How the page opens a file. The citation itself opens nothing. */
export interface FileOpener {
  readonly openImages: (files: readonly File[]) => void
  /** A paper shows its own citation. False when it did not open. */
  readonly openPaper: (file: File, citation: File) => Promise<boolean>
  readonly openExample: (scenario: ExampleScenarioV1, citation: File) => Promise<unknown>
}

interface CheckedFile {
  readonly file: File
  readonly sha256: string | undefined
  /** The open image that is made from this file. */
  readonly image?: OpenedSourceDescriptor | undefined
}

/** The seven answers of DESIGN.md, and the time while one is made. */
type OpenedCitationState =
  | Readonly<{ state: 'reading' }>
  | Readonly<{ state: 'not-a-citation'; reason?: string }>
  | Readonly<{ state: 'newer-format' }>
  | Readonly<{ state: 'file-needed'; content: CitationContent; example?: ExampleScenarioV1 }>
  | Readonly<{ state: 'checking'; content: CitationContent }>
  | Readonly<{ state: 'unreadable'; content: CitationContent; reason: string }>
  | Readonly<{
      state: 'yes' | 'unclear' | 'no'
      content: CitationContent
      check: CitationCheck
      checked: CheckedFile
    }>

export type OpenedCitation = OpenedCitationState & Readonly<{ savedAs: string; json: string }>

function exampleOf({ file }: CitationContent): ExampleScenarioV1 | undefined {
  return exampleOfFile(enabledExampleScenarios(), ({ sha256 }) => sha256 === file.sha256)
}

/**
 * One citation from a file. It never changes the project: its place is no region, and closing it
 * leaves nothing behind. The open image is looked at first.
 */
export function useOpenedCitation({
  client,
  evidence,
  view,
}: {
  readonly client: ImagingWorkerClient
  readonly evidence: EvidenceWorkerClient
  readonly view: View
}) {
  const { source } = view
  const [citation, setCitation] = useState<OpenedCitation>()
  const [canOpen, setCanOpen] = useState(false)
  const opener = useRef<FileOpener | undefined>(undefined)
  const running = useRef<AbortController | undefined>(undefined)
  const shownSource = useRef(source)
  shownSource.current = source
  const present = useRef(citation)
  present.current = citation
  /** The file that came with the citation or was chosen for it. */
  const own = useRef<File | undefined>(undefined)

  const start = useCallback((): AbortSignal => {
    running.current?.abort()
    running.current = new AbortController()
    return running.current.signal
  }, [])
  useEffect(() => () => running.current?.abort(), [])

  /** Compares the citation with a file and tells if the file can be opened as an image. */
  const compare = useCallback(
    async (
      base: Readonly<{ savedAs: string; json: string }>,
      content: CitationContent,
      file: File,
      signal: AbortSignal,
      image?: OpenedSourceDescriptor,
    ): Promise<boolean> => {
      setCitation({ ...base, state: 'checking', content })
      try {
        const [check, sha256] = await Promise.all([
          evidence.check(
            {
              citation: base.json,
              source: { kind: 'file', file: { name: file.name, blob: file } },
            },
            { signal },
          ),
          sha256Of(file),
        ])
        if (signal.aborted) return false
        if (check.problem !== undefined) {
          setCitation({ ...base, state: 'unreadable', content, reason: check.problem })
          return false
        }
        setCitation({
          ...base,
          state: check.verdict,
          content: check.content,
          check,
          checked: { file, sha256, image },
        })
        return true
      } catch (error) {
        if (!signal.aborted)
          setCitation({
            ...base,
            state: 'unreadable',
            content,
            reason: error instanceof Error ? error.message : '',
          })
        return false
      }
    },
    [evidence],
  )

  /**
   * The open image is checked when it has the hash or the name of the cited file. A citation that
   * had its file before goes with it. Any other one still asks for its file.
   */
  const look = useCallback(
    async (
      base: Readonly<{ savedAs: string; json: string }>,
      content: CitationContent,
      image: OpenedSourceDescriptor | undefined,
      signal: AbortSignal,
      hadItsFile = false,
    ): Promise<void> => {
      const { bytes, name, sha256 } = content.file
      try {
        if (
          image !== undefined &&
          client.isOneFile(image) &&
          (image.source.name === name || image.source.size === bytes)
        ) {
          const file = await client.fileOf(image)
          if (signal.aborted) return
          if (file !== undefined && (file.name === name || (await sha256Of(file)) === sha256)) {
            if (!signal.aborted) await compare(base, content, file, signal, image)
            return
          }
        }
      } catch {
        // The file of the image cannot be read again. Another one can be chosen.
      }
      if (signal.aborted) return
      if (hadItsFile) {
        setCitation(undefined)
        return
      }
      const example = exampleOf(content)
      setCitation({
        ...base,
        state: 'file-needed',
        content,
        ...(example === undefined ? {} : { example }),
      })
    },
    [client, compare],
  )

  /** With the cited file when it was chosen together with its citation. */
  const open = useCallback(
    async (file: File, cited?: File): Promise<void> => {
      const signal = start()
      own.current = cited
      const base = { savedAs: file.name, json: '' }
      setCitation({ ...base, state: 'reading' })
      try {
        const json = await file.text()
        const content = await evidence.readCitation(json, { signal })
        if (signal.aborted) return
        if (cited === undefined) await look({ ...base, json }, content, shownSource.current, signal)
        else await compare({ ...base, json }, content, cited, signal)
      } catch (error) {
        if (signal.aborted) return
        const code = error instanceof EvidenceError ? error.code : undefined
        setCitation(
          code === 'CITATION_TOO_NEW'
            ? { ...base, state: 'newer-format' }
            : {
                ...base,
                state: 'not-a-citation',
                ...(code === 'CITATION_DAMAGED' && error instanceof Error
                  ? { reason: error.message }
                  : {}),
              },
        )
      }
    },
    [compare, evidence, look, start],
  )

  const close = useCallback((): void => {
    running.current?.abort()
    own.current = undefined
    setCitation(undefined)
  }, [])

  /** Other files start to open. A citation whose own file is not on the screen yet goes away. */
  const leave = useCallback(
    (files: readonly File[]): void => {
      const current = present.current
      const isThere =
        current !== undefined && 'checked' in current && current.checked.image !== undefined
      if (own.current !== undefined && !files.includes(own.current) && !isThere) close()
    },
    [close],
  )

  const chooseFile = useCallback(
    async (file: File): Promise<void> => {
      const current = present.current
      if (current === undefined || !('content' in current)) return
      const { content, json, savedAs } = current
      if (await isPaper(file)) {
        const isOpen = await opener.current?.openPaper(file, new File([json], savedAs))
        if (isOpen === true && present.current === current) close()
        return
      }
      own.current = file
      // A file that cannot be read changes nothing: the image before stays.
      if (await compare({ json, savedAs }, content, file, start()))
        opener.current?.openImages([file])
    },
    [close, compare, start],
  )

  const openExample = useCallback((): void => {
    const current = present.current
    if (current?.state !== 'file-needed' || current.example === undefined) return
    const { example, json, savedAs } = current
    // The check starts when the image of the example is there. The page says why one did not open.
    opener.current
      ?.openExample(example, new File([json], savedAs))
      .then(() => {
        if (paperOf(example) !== undefined && present.current === current) close()
      })
      .catch(() => undefined)
  }, [close])

  // Another image is another question, unless it is the file that was just checked.
  useEffect(() => {
    const current = present.current
    if (current === undefined || !('content' in current)) return
    const checked = 'checked' in current ? current.checked : undefined
    if (checked?.image === source) return
    const signal = start()
    const answer = async (): Promise<void> => {
      // Two files can have one name and one size, so only the file itself counts.
      if (
        source !== undefined &&
        checked !== undefined &&
        checked.file.name === source.source.name &&
        checked.file.size === source.source.size &&
        (await client.fileOf(source).catch(() => undefined)) === checked.file
      ) {
        if (!signal.aborted)
          setCitation((before) =>
            before !== undefined && 'checked' in before
              ? { ...before, checked: { ...before.checked, image: source } }
              : before,
          )
        return
      }
      const { content, json, savedAs, state } = current
      const hadItsFile = state === 'checking' || state === 'yes'
      if (!signal.aborted) await look({ json, savedAs }, content, source, signal, hadItsFile)
    }
    void answer()
  }, [client, look, source, start])

  const connect = useCallback((next: FileOpener): void => {
    opener.current = next
    setCanOpen(true)
  }, [])

  const { component, opened, selection, shownLevel } = view
  const check = citation !== undefined && 'check' in citation ? citation.check : undefined
  /** The checked file is the one on the screen. Only then can its place be drawn. */
  const onScreen =
    citation !== undefined &&
    'checked' in citation &&
    source !== undefined &&
    citation.checked.image === source
  const isDrawable = check?.placeFound === true && onScreen && check.content.page === undefined
  const wanted = useMemo(
    () =>
      isDrawable && check?.plane !== undefined && source !== undefined && opened !== undefined
        ? planeTarget(check.plane, source, opened)
        : undefined,
    [check, isDrawable, opened, source],
  )
  // A picture has no plane to choose. It is the only image of its file.
  const isShown =
    isDrawable &&
    (wanted === undefined
      ? check.plane === undefined && source?.datasets.length === 1
      : selection !== undefined && isPlaneShown(wanted, selection, component))
  /** The cited plane, when it is in the open file and not on the screen. */
  const target = isShown ? undefined : wanted

  useEffect(() => {
    if (citation === undefined || citation.state === 'reading') showCitation(undefined)
    else if (!('check' in citation)) showCitation({ state: citation.state })
    else
      showCitation(
        isShown
          ? {
              state: citation.state,
              place: {
                bounds: placeAtLevel(citation.content.place, shownLevel),
                note: presentText(citation.check),
              },
            }
          : undefined,
      )
  }, [citation, isShown, shownLevel])

  return useMemo(
    () =>
      ({
        canOpen,
        chooseFile,
        citation,
        close,
        connect,
        leave,
        onScreen,
        open,
        openExample,
        target,
      }) as const,
    [canOpen, chooseFile, citation, close, connect, leave, onScreen, open, openExample, target],
  )
}

export type CitationControls = ReturnType<typeof useOpenedCitation>
