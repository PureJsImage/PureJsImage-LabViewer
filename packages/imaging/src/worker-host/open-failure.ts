import type { OpenFailure } from '@pji-workbench/contracts'
import {
  type ScientificOpenContext,
  type ScientificReader,
  ScientificReaderRegistry,
} from 'purejsimage/scientific'

import type { MissingCompanions } from './file-source.js'

// The reason stays with the error while other code adds guidance and cleans up.
const reasons = new WeakMap<object, OpenFailure>()

export function withOpenFailure(error: unknown, failure: OpenFailure | undefined): unknown {
  if (failure !== undefined && typeof error === 'object' && error !== null)
    reasons.set(error, failure)
  return error
}

export function knownOpenFailure(error: unknown): OpenFailure | undefined {
  return typeof error === 'object' && error !== null ? reasons.get(error) : undefined
}

interface LibraryError {
  readonly code: string
  readonly message: string
  readonly details?: Readonly<{ allowed?: number; required?: number; unit?: string }>
}

function libraryError(error: unknown): LibraryError | undefined {
  return error instanceof Error && 'code' in error && typeof error.code === 'string'
    ? (error as Error & LibraryError)
    : undefined
}

/**
 * Why the library could not open a file. It uses only error codes and what the reader asked for,
 * never the words of a message. `missing` must be as it was when the error was thrown.
 */
export async function openFailure(
  error: unknown,
  readers: readonly ScientificReader[],
  context: ScientificOpenContext,
  missing?: MissingCompanions,
): Promise<OpenFailure | undefined> {
  const failed = libraryError(error)
  if (!failed || context.signal?.aborted) return undefined
  const { code, message: reason, details } = failed
  if (code === 'LIMIT_EXCEEDED') {
    const { allowed, required, unit } = details ?? {}
    return {
      code: 'too-large',
      reason,
      ...(allowed === undefined ? {} : { allowed }),
      ...(required === undefined ? {} : { required }),
      ...(unit === undefined ? {} : { unit }),
    }
  }
  const invalid = code === 'INVALID_INPUT'
  const unsupported = code.startsWith('UNSUPPORTED_')
  if (!invalid && !unsupported && code !== 'TRUNCATED_INPUT') return undefined
  // The library has no code for this. A reader that stops right after it asked for a file and did
  // not get it needs that file.
  if ((invalid || unsupported) && missing && (missing.names.length > 0 || missing.unnamed))
    return missing.names.length > 0
      ? { code: 'companion-missing', names: [...missing.names] }
      : { code: 'companion-missing-unnamed' }
  const format = await detectedFormat(readers, context)
  if (unsupported)
    return format === undefined
      ? { code: 'unknown-kind' }
      : { code: 'unsupported-kind', format, reason }
  const known = format === undefined ? {} : { format }
  return invalid ? { code: 'damaged', ...known, reason } : { code: 'cut-off', ...known }
}

async function detectedFormat(
  readers: readonly ScientificReader[],
  { readerId: _, readerVersion: __, ...context }: ScientificOpenContext,
): Promise<string | undefined> {
  try {
    return (await new ScientificReaderRegistry(readers).detect(context)).reader.format
  } catch {
    // No reader matches, or the same damage stops the detection too.
    return undefined
  }
}
