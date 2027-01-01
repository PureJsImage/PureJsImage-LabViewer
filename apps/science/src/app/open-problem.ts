import { openFailureOf } from '@pji-workbench/contracts'
import { ImagingRpcError } from '@pji-workbench/imaging'
import { formatOpenSourceError } from '@pji-workbench/workbench-core'
import type { WorkspaceSourceReference } from '@pji-workbench/workspace'
import type { Problem, ProblemAction } from './useMessages.js'

const IMAGE_BEFORE = 'The image before is still open.'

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

function sentence(text: string): string {
  return /[.!?]$/u.test(text) ? text : `${text}.`
}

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
  return 'this file'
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
    text: hasImage ? `${text} ${IMAGE_BEFORE}` : text,
    ...(action === undefined ? {} : { action }),
  })
  const failure = error instanceof ImagingRpcError ? openFailureOf(error.detail) : undefined
  const addFile: ProblemAction | undefined =
    files === undefined ? undefined : { kind: 'add-file', files }
  const needsSecond = 'This file needs a second file'
  switch (failure?.code) {
    case 'companion-missing': {
      const names = likelyNames(failure.names)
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
      return problem('The Lab does not know this kind of file.', { kind: 'show-formats' })
    case 'unsupported-kind':
      return problem(
        PLAIN_REASONS.get(failure.reason) ?? `${failure.format}: ${sentence(failure.reason)}`,
        { kind: 'show-formats' },
      )
    case 'cut-off':
      return problem('This file is incomplete. It ends before its data does.')
    case 'damaged':
      return problem(`This file is damaged. ${sentence(failure.reason)}`)
    case 'too-large':
      return problem(`This file is too large. ${sentence(failure.reason)}`)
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
