import {
  type CitationJson,
  type CiteAnswer,
  type DataPlace,
  EvidenceError,
  formatValue,
} from '@pji-workbench/contracts'
import type { ImagingWorkerClient } from '@pji-workbench/imaging'
import type { EvidenceWorkerClient } from '@pji-workbench/imaging/evidence'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { View } from '../../app/useView.js'
import type { ViewportRoi } from '../../ScientificViewport.js'
import { regionBounds } from '../measure/region-shape.js'
import type { RegionValues } from '../measure/useRegionValues.js'

export interface CheckedCitation {
  readonly citation: CitationJson
  readonly file: Readonly<{ name: string; bytes: number; sha256: string }>
  /** The number of the library, with all digits. */
  readonly value: number | string
  readonly unit?: string
  /** The citation holds the count of the file, because the Lab shows that one. */
  readonly stored: boolean
  readonly notes: readonly string[]
}

export type RegionCitation =
  | Readonly<{ state: 'checking' }>
  | Readonly<{ state: 'checked'; checked: CheckedCitation }>
  | Readonly<{ state: 'refused'; message: string }>

export const ONE_FILE_TEXT = 'Only a single file can be cited.'
export const SHAPE_TEXT =
  'Only points and rectangles can be cited. Copy as text keeps this number with its file and place.'

/** Both numbers so that a person sees the difference, with all digits when four are not enough. */
function refusal(read: number | string | undefined, shown: number, unit?: string): string {
  if (typeof read !== 'number')
    return read === undefined
      ? 'No citation was made. The second reading gave no number here.'
      : `No citation was made. The second reading gave ${read}, the Lab shows ${shown}.`
  const pair = (text: (value: number) => string): string =>
    `No citation was made. The second reading gave ${text(read)}, the Lab shows ${text(shown)}.`
  const short = (value: number) => formatValue(value, unit)
  return pair(
    short(read) === short(shown)
      ? (value) => (unit === undefined ? String(value) : `${value} ${unit}`)
      : short,
  )
}

/** What a person sees of an answer. Only "yes" gives a citation. */
export function answerOf(
  { citation, check }: CiteAnswer,
  shown: number,
  unit: string | undefined,
): RegionCitation {
  if (citation === undefined || check.verdict !== 'yes') {
    const { cited, present, verdict } = check
    return {
      state: 'refused',
      message:
        verdict !== 'no' || present === undefined || cited === undefined
          ? `No citation was made. ${check.reason}`
          : refusal(present.value, shown, unit),
    }
  }
  const { content } = check
  const number = content.value
  if (number === undefined)
    return { state: 'refused', message: 'No citation was made. The citation has no number.' }
  const { name = '', bytes, sha256 } = content.file
  return {
    state: 'checked',
    checked: {
      citation,
      file: { name, bytes, sha256 },
      value: number.value,
      ...(number.unit === undefined ? {} : { unit: number.unit }),
      stored: content.stored === true,
      notes: content.notes,
    },
  }
}

/**
 * Citations of the regions on the plane. A citation appears only after the library has read the file
 * again and found the number that the Lab shows.
 */
export function useRegionCitations({
  client,
  evidence,
  values,
  view,
}: {
  readonly client: ImagingWorkerClient
  readonly evidence: EvidenceWorkerClient
  readonly values: RegionValues
  readonly view: View
}) {
  const { opened, selection, source } = view
  const { image, keyOf, readingOf } = values
  const [citations, setCitations] = useState<ReadonlyMap<string, RegionCitation>>(new Map())
  const running = useRef(new Map<string, AbortController>())

  const handleId = opened?.handleId
  // biome-ignore lint/correctness/useExhaustiveDependencies: another image, and its citations go.
  useEffect(() => {
    const controllers = running.current
    setCitations(new Map())
    return () => {
      for (const controller of controllers.values()) controller.abort()
      controllers.clear()
    }
  }, [handleId])

  /** Why this region has no citation, or nothing when it can have one. */
  const obstacle = useCallback(
    (roi: ViewportRoi): string | undefined => {
      if (source === undefined || !client.isOneFile(source) || image?.result !== undefined)
        return ONE_FILE_TEXT
      return roi.geometry.kind === 'point' || roi.geometry.kind === 'rectangle'
        ? undefined
        : SHAPE_TEXT
    },
    [client, image, source],
  )

  const cite = useCallback(
    async (roi: ViewportRoi): Promise<void> => {
      const key = keyOf(roi)
      const reading = readingOf(roi)
      const region = regionBounds(roi.geometry)
      if (
        key === undefined ||
        image === undefined ||
        opened === undefined ||
        region === undefined ||
        selection === undefined ||
        source === undefined ||
        reading?.state !== 'ready' ||
        reading.value.value === undefined ||
        obstacle(roi) !== undefined
      )
        return
      const shown = reading.value.value
      running.current.get(key)?.abort()
      const controller = new AbortController()
      const { signal } = controller
      running.current.set(key, controller)
      const show = (next: RegionCitation | undefined): void => {
        if (running.current.get(key) !== controller) return
        setCitations((current) => {
          const changed = new Map(current)
          if (next === undefined) changed.delete(key)
          else changed.set(key, next)
          return changed
        })
      }
      show({ state: 'checking' })
      try {
        const file = await client.fileOf(source)
        if (file === undefined) throw new EvidenceError('CANNOT_CITE', ONE_FILE_TEXT)
        const { axes, components, id } = opened.dataset
        const place: DataPlace = {
          dataset: source.datasets.findIndex((dataset) => dataset.id === id),
          axes: axes.map((axis) => ({ id: axis.id, length: axis.length })),
          components: components.length,
          displayAxes: selection.displayAxes,
          fixedIndices: selection.fixedIndices,
          component: image.component,
          region,
          measure: roi.geometry.kind === 'point' ? 'sample' : 'mean',
          shown,
        }
        const answer = await evidence.cite(
          { kind: 'data', file: { name: file.name, blob: file }, place },
          { signal },
        )
        show(answerOf(answer, shown, image.unit))
      } catch (error) {
        show(
          signal.aborted
            ? undefined
            : {
                state: 'refused',
                message: `No citation was made. ${error instanceof Error ? error.message : 'The file could not be read.'}`,
              },
        )
      } finally {
        if (running.current.get(key) === controller) running.current.delete(key)
      }
    },
    [client, evidence, image, keyOf, obstacle, opened, readingOf, selection, source],
  )

  const cancel = useCallback(
    (roi: ViewportRoi): void => {
      const key = keyOf(roi)
      if (key !== undefined) running.current.get(key)?.abort()
    },
    [keyOf],
  )

  const citationOf = useCallback(
    (roi: ViewportRoi): RegionCitation | undefined => {
      const key = keyOf(roi)
      return key === undefined ? undefined : citations.get(key)
    },
    [citations, keyOf],
  )

  /** The whole file of the open image, when it is exactly one file. */
  const openFile = useCallback(
    async (): Promise<File | undefined> => source && client.fileOf(source),
    [client, source],
  )

  return { cancel, citationOf, cite, obstacle, openFile } as const
}

export type RegionCitations = ReturnType<typeof useRegionCitations>
