import { formatBytes, formatCount, type OpenFailure, openFailureOf } from '@pji-workbench/contracts'
import { ImagingRpcError, ImagingWorkerStoppedError } from '@pji-workbench/imaging'
import { formatOpenSourceError } from '@pji-workbench/workbench-core'
import type { WorkspaceSourceReference } from '@pji-workbench/workspace'
import type { Problem, ProblemAction } from './useMessages.js'

/** What was open before a failed open. It stays. */
export type OpenBefore = 'image' | 'paper'

const stillOpen = (before: OpenBefore): string => `The ${before} before is still open.`

/** Reasons of the library that a person would not understand. */
const PLAIN_REASONS: ReadonlyMap<string, string> = new Map([
  [
    'X3P support is limited to surface records',
    'X3P file with a profile. The Lab reads only X3P surfaces.',
  ],
])

/** At most three names, and those with the most usual endings first. */
function likelyNames(names: readonly string[]): readonly string[] {
  const usual = ['.dat', '.img', '.raw']
  const rank = (name: string): number => {
    const index = usual.findIndex((ending) => name.toLowerCase().endsWith(ending))
    return index < 0 ? usual.length : index
  }
  return names.toSorted((a, b) => rank(a) - rank(b)).slice(0, 3)
}

function listed(names: readonly string[]): string {
  return names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`
}

function endingOf(name: string): string {
  return name.slice(name.lastIndexOf('.') + 1).toLowerCase()
}

/** Both numbers when the library gives them, and its own words otherwise. */
function numbersOf({
  allowed,
  reason,
  required,
  unit,
}: Extract<OpenFailure, { code: 'too-large' }>): string {
  if (allowed === undefined || required === undefined) return sentence(reason)
  const amount = (value: number): string =>
    unit === 'bytes'
      ? formatBytes(value)
      : `${formatCount(value)}${unit === undefined ? '' : ` ${unit}`}`
  return `It needs ${amount(required)}, and the limit is ${amount(allowed)}.`
}

function sentence(text: string): string {
  return /[.!?]$/u.test(text) ? text : `${text}.`
}

/** The Lab itself saves such files. They belong to an image that has to be open. */
const SAVED_COUNTS =
  'If it has saved X-ray counts, open the image first. Then choose the ZIP file in Analysis, under Linked EDS counts.'

const CUT_OFF = 'This file is incomplete. It ends before its data does.'
const damaged = (reason: string): string => `This file is damaged. ${sentence(reason)}`

/** What a person calls the thing that was opened: a file, a folder or the end of an address. */
export function openName(
  files: readonly File[] | undefined,
  locator: WorkspaceSourceReference['locator'] | ((...values: never[]) => unknown),
): string {
  const first = files?.[0]
  if (first !== undefined) return first.webkitRelativePath.split('/')[0] || first.name
  if (typeof locator === 'function') return 'this address'
  if (locator.kind === 'remote')
    return locator.url.split(/[?#]/u)[0]?.split('/').pop() || locator.url
  return locator.kind === 'bundled' ? locator.name : 'this file'
}

/** What the card says when a file did not open: the reason in plain words, and one action. */
export function openProblem(
  error: unknown,
  {
    files,
    hasImage,
    name,
  }: {
    /** The chosen files. None for an address on the web or an example. */
    readonly files?: readonly File[] | undefined
    /** An image is open. It stays. */
    readonly hasImage: boolean
    readonly name: string
  },
): Problem {
  const title = `Could not open ${name}`
  const again: ProblemAction | undefined =
    files === undefined ? undefined : { kind: 'choose-again' }
  const problem = (
    text: string,
    action: ProblemAction | undefined = again,
    heading = title,
  ): Problem => ({
    title: heading,
    text: hasImage ? `${text} ${stillOpen('image')}` : text,
    ...(action === undefined ? {} : { action }),
  })
  const failure = error instanceof ImagingRpcError ? openFailureOf(error.detail) : undefined
  const addFile: ProblemAction | undefined =
    files === undefined ? undefined : { kind: 'add-file', files }
  const needsSecond = 'This file needs a second file'
  if (files?.[0]?.size === 0) return problem('This file is empty.')
  if (error instanceof ImagingWorkerStoppedError)
    return problem('The part of the Lab that reads images stopped while it read this file.')
  switch (failure?.code) {
    case 'companion-missing': {
      const names = likelyNames(failure.names)
      const [missing = ''] = names
      if (missing.includes('/'))
        return problem(
          `${name} needs the other files of its folder, such as ${missing}. Choose its format in the list, and then the folder.`,
          { kind: 'show-formats' },
          needsSecond,
        )
      // Both files are images then, and the chosen one has pixels too.
      if (endingOf(missing) === endingOf(name))
        return problem(`Other parts of this image are in ${listed(names)}.`, addFile, needsSecond)
      const place = names.length < 2 ? `in ${listed(names)}` : `in a file such as ${listed(names)}`
      return problem(`${name} describes the image. The pixels are ${place}.`, addFile, needsSecond)
    }
    case 'companion-missing-unnamed':
      return problem(
        'The pixels are in a second file. Choose both files together.',
        addFile,
        needsSecond,
      )
    case 'unknown-kind':
      return problem(
        `The Lab does not know this kind of file.${endingOf(name) === 'zip' ? ` ${SAVED_COUNTS}` : ''}`,
        { kind: 'show-formats' },
      )
    case 'unsupported-kind':
      return problem(
        PLAIN_REASONS.get(failure.reason) ?? `${failure.format}: ${sentence(failure.reason)}`,
        { kind: 'show-formats' },
      )
    case 'cut-off':
      return problem(CUT_OFF)
    case 'damaged':
      return problem(damaged(failure.reason))
    case 'too-large':
      // The search for the format has a limit of its own. It says nothing about the image.
      if (failure.reason.startsWith('Scientific detection'))
        return problem(
          'The Lab could not find out what kind of file this is. Choose its format in the list.',
          { kind: 'show-formats' },
        )
      return problem(`This file needs more memory than the Lab allows. ${numbersOf(failure)}`)
    case undefined: {
      const text = sentence(formatOpenSourceError(error))
      // The name of the file does not tell the format. A person can.
      const unsure =
        files !== undefined &&
        /Scientific detection exceeds|reader detection is ambiguous|No registered scientific reader/iu.test(
          text,
        )
      return unsure
        ? problem(`${text} Choose its format in the list.`, { kind: 'show-formats' })
        : problem(text)
    }
  }
}

/** The same card for a PDF. Its reasons are whole sentences already. */
export function paperProblem(name: string, reason: string, before?: OpenBefore): Problem {
  return {
    title: `Could not open ${name}`,
    text: before === undefined ? reason : `${reason} ${stillOpen(before)}`,
    action: { kind: 'choose-again' },
  }
}

/** An image opened, and then its pixels could not be read. `drawn` parts of it are on the screen. */
export function tileProblem(
  error: unknown,
  drawn: number,
  what: 'image' | 'result' = 'image',
): string {
  const lead = `${drawn > 0 ? 'A part of the' : 'The'} ${what} cannot be drawn.`
  if (!(error instanceof Error) || error.message === '') return lead
  const detail = error instanceof ImagingRpcError ? error.detail : undefined
  if (detail !== undefined && openFailureOf(detail)?.code === 'cut-off') return `${lead} ${CUT_OFF}`
  return `${lead} ${detail?.code === 'MALFORMED_METADATA' ? damaged(error.message) : sentence(error.message)}`
}
