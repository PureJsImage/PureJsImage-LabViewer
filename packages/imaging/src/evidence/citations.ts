import {
  type CitationCheck,
  type CitationContent,
  type CitationJson,
  type CiteAnswer,
  type CitedPlane,
  type DataPlace,
  EvidenceError,
  type EvidenceNumber,
  type PageArea,
  type Region,
} from '@pji-workbench/contracts'
import type { Citation, CitedValue, CiteOptions } from 'purejsimage/cite'

import { during, load } from './errors.js'

const loadCite = () => import('purejsimage/cite')
const loadInspect = () => import('purejsimage/inspect')

/** A file as the library takes it: a Blob from the browser, or the bytes of an open paper. */
export interface CitedFile {
  readonly name: string
  readonly input: Blob | Uint8Array<ArrayBuffer>
}

function numberOf(value: CitedValue): EvidenceNumber {
  return {
    kind: value.kind,
    value: value.value,
    ...(value.unit === undefined ? {} : { unit: value.unit }),
    ...('samples' in value
      ? { samples: { valid: value.samples.valid, missing: value.samples.missing } }
      : {}),
  }
}

/** `checkCitation` leaves out what it does not know, so the block of the Lab is read beside it. */
function labOf(given: unknown): Readonly<{ lab?: unknown }> {
  const value: unknown = typeof given === 'string' ? JSON.parse(given) : given
  return typeof value === 'object' && value !== null && 'lab' in value ? { lab: value.lab } : {}
}

/** The library ends these messages with words for programs. */
const FOR_PROGRAMS = / Pass one of the "citations" that cite\(\) gave\.$/u

function citationError(error: unknown): EvidenceError {
  const message = error instanceof Error ? error.message.replace(FOR_PROGRAMS, '') : ''
  if (/newer version/u.test(message)) return new EvidenceError('CITATION_TOO_NEW', message)
  if (/^This is no citation/u.test(message)) return new EvidenceError('NOT_A_CITATION', message)
  return new EvidenceError('CITATION_DAMAGED', message || 'This citation is damaged.')
}

export async function readCitation(given: unknown, signal: AbortSignal): Promise<CitationContent> {
  const { checkCitation } = await load(loadCite, signal)
  let citation: Citation
  try {
    citation = checkCitation(given)
  } catch (error) {
    throw citationError(error)
  }
  const [place] = citation.regions
  if (!place) throw new EvidenceError('CITATION_DAMAGED', 'This citation has no place.')
  const { page, dataset, at, stored } = citation.picture
  const { x, y, width, height, text } = place
  return {
    file: citation.file,
    ...(page === undefined ? {} : { page }),
    ...(dataset === undefined ? {} : { dataset }),
    at: at ?? {},
    ...(stored ? { stored } : {}),
    size: citation.size,
    place: { x, y, width, height },
    ...(text === undefined ? {} : { text }),
    ...(citation.value ? { value: numberOf(citation.value) } : {}),
    notes: citation.notes,
    madeBy: citation.madeBy,
    ...labOf(given),
  }
}

/** Width of a page in points, for a page that the open paper has. */
export type PageWidth = (page: number) => number | undefined

export async function checkCitation(
  given: unknown,
  file: CitedFile,
  signal: AbortSignal,
  pageWidth?: PageWidth,
): Promise<CitationCheck> {
  const content = await readCitation(given, signal)
  const { openCitation } = await load(loadCite, signal)
  const answer = await during('check', signal, () =>
    // `readCitation` checked every field. The library does it again.
    openCitation(given as Citation | string, { file: file.input, name: file.name, signal }),
  )
  const placeFound = answer.regions.length > 0
  const width = content.page === undefined ? undefined : pageWidth?.(content.page)
  return {
    verdict: answer.same,
    reason: answer.reason,
    checks: answer.checks,
    placeFound,
    ...(content.value ? { cited: content.value } : {}),
    ...(answer.value ? { present: numberOf(answer.value) } : {}),
    content,
    ...(placeFound && width !== undefined
      ? { area: areaOf(content.place, width / content.size.width) }
      : {}),
    notes: answer.notes,
  }
}

/** The check, and the plane that the Lab must show to draw the cited place. */
export async function checkFile(
  given: unknown,
  file: CitedFile,
  signal: AbortSignal,
): Promise<CitationCheck> {
  const check = await checkCitation(given, file, signal)
  if (!check.placeFound) {
    // To the library a file without an image is another file. For a person nothing was checked.
    const { inspect } = await load(loadInspect, signal)
    const { message, status } = await during('check', signal, () =>
      inspect(file.input, { name: file.name, signal }),
    )
    const isClosed = status === 'malformed' || status === 'unsupported'
    return isClosed ? { ...check, problem: message ?? 'No reader knows this file.' } : check
  }
  if (check.content.page !== undefined) return check
  const plane = await citedPlane(given, file, signal)
  return plane === undefined ? check : { ...check, plane }
}

async function citedPlane(
  given: unknown,
  file: CitedFile,
  signal: AbortSignal,
): Promise<CitedPlane | undefined> {
  const { checkCitation: read } = await load(loadCite, signal)
  const { dataset: position = 0, axes: shown, at = {}, component = 0 } = read(given).picture
  const { inspect } = await load(loadInspect, signal)
  const found = await during('check', signal, () =>
    inspect(file.input, { name: file.name, dataset: position, signal }),
  )
  const dataset = found.datasets?.find(({ index }) => index === position)
  const [across, down] = shown ?? dataset?.plane ?? []
  if (!dataset || across === undefined || down === undefined) return undefined
  const positionOf = (id: string) => dataset.axes.findIndex((axis) => axis.id === id)
  const displayAxes = [positionOf(across), positionOf(down)] as const
  if (displayAxes.includes(-1)) return undefined
  return {
    dataset: position,
    displayAxes,
    fixedIndices: dataset.axes.flatMap(({ id }, axis) =>
      displayAxes.includes(axis) ? [] : [{ axis, index: at[id] ?? 0 }],
    ),
    component,
  }
}

function areaOf({ x, y, width, height }: Region, scale: number): PageArea {
  return { x: x * scale, y: y * scale, width: width * scale, height: height * scale }
}

async function citationOf(
  file: CitedFile,
  options: CiteOptions,
  signal: AbortSignal,
): Promise<Citation> {
  const { cite } = await load(loadCite, signal)
  const answer = await during('cite', signal, () =>
    cite(file.input, { ...options, name: file.name, signal }),
  )
  const [citation] = answer.citations
  if (!citation) throw new EvidenceError('CANNOT_CITE', answer.reason)
  return citation
}

/** Opens the new citation with the same file. It counts only when the place is found again. */
async function confirmed(
  citation: Citation,
  file: CitedFile,
  signal: AbortSignal,
  pageWidth?: PageWidth,
  shown?: number,
): Promise<CiteAnswer> {
  const asShown =
    shown === undefined || !citation.value
      ? citation
      : // The library compares the number on the screen with its own rule for rounding.
        { ...citation, value: { ...citation.value, value: shown } }
  const check = await checkCitation(asShown, file, signal, pageWidth)
  return check.verdict === 'no'
    ? { check }
    : { citation: citation as unknown as CitationJson, check }
}

/** `size` is the grid that `region` counts in. */
export async function citePage(
  file: CitedFile,
  page: number,
  region: Region,
  signal: AbortSignal,
  pageWidth: PageWidth,
): Promise<CiteAnswer> {
  const citation = await citationOf(file, { page, region }, signal)
  return confirmed(citation, file, signal, pageWidth)
}

export async function citePicture(
  file: CitedFile,
  dataset: number,
  region: Region | undefined,
  signal: AbortSignal,
): Promise<CiteAnswer> {
  const citation = await citationOf(file, { dataset, ...(region ? { region } : {}) }, signal)
  return confirmed(citation, file, signal)
}

/**
 * The same plane in the words of `cite`. The reader of the Lab and the library list the same datasets
 * and axes in the same order, but the library gives some axes another name.
 */
async function planeOf(
  file: CitedFile,
  place: DataPlace,
  signal: AbortSignal,
): Promise<{ readonly plane: CiteOptions; readonly scaled: boolean }> {
  const { inspect } = await load(loadInspect, signal)
  const found = await during('cite', signal, () =>
    inspect(file.input, { name: file.name, dataset: place.dataset, signal }),
  )
  const dataset = found.datasets?.find(({ index }) => index === place.dataset)
  if (!dataset)
    throw new EvidenceError('CANNOT_CITE', found.message ?? 'The library does not open this file.')
  const { axes } = dataset
  if (
    axes.length !== place.axes.length ||
    axes.some(({ length }, index) => length !== place.axes[index]?.length)
  )
    throw new EvidenceError('CANNOT_CITE', 'The library sees other axes in this dataset.')
  const nameOf = (id: string) => axes[place.axes.findIndex((axis) => axis.id === id)]?.id ?? id
  const [across, down] = [nameOf(place.displayAxes[0]), nameOf(place.displayAxes[1])]
  const usual = dataset.plane?.[0] === across && dataset.plane[1] === down
  // The library gives an ordinary picture as red, green and blue, also a gray one.
  const choose = place.components > 1 || dataset.components === undefined
  return {
    plane: {
      ...((found.datasetCount ?? 1) > 1 ? { dataset: place.dataset } : {}),
      ...(usual ? {} : { axes: [across, down] }),
      ...(place.fixedIndices.length
        ? {
            at: Object.fromEntries(
              place.fixedIndices.map(({ axisId, index }) => [nameOf(axisId), index]),
            ),
          }
        : {}),
      ...(choose ? { component: place.component } : {}),
    },
    scaled: dataset.components?.[place.component]?.conversion !== undefined,
  }
}

export async function citeData(
  file: CitedFile,
  place: DataPlace,
  signal: AbortSignal,
): Promise<CiteAnswer> {
  const { plane, scaled } = await planeOf(file, place, signal)
  const { x, y } = place.region
  const number: CiteOptions =
    place.measure === 'sample'
      ? { point: { x, y } }
      : { region: place.region, measure: place.measure }
  const read = async (options: CiteOptions) =>
    confirmed(await citationOf(file, options, signal), file, signal, undefined, place.shown)
  const answer = await read({ ...plane, ...number })
  if (answer.citation || !scaled) return answer
  // The file stores counts with a scale. A view can show the counts, and a citation can say so.
  const counts = await read({ ...plane, ...number, stored: true })
  return counts.citation ? counts : answer
}
