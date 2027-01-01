import { EvidenceError, type EvidenceErrorCode } from '@pji-workbench/contracts'

/** What the Worker did when the library refused. The same library code means different things. */
export type EvidenceStep = 'open' | 'page' | 'cite' | 'check'

const INVALID: Readonly<Record<EvidenceStep, EvidenceErrorCode>> = {
  open: 'PAPER_DAMAGED',
  page: 'PAPER_DAMAGED',
  cite: 'CANNOT_CITE',
  check: 'FILE_UNREADABLE',
}
const LIMIT: Readonly<Record<EvidenceStep, EvidenceErrorCode>> = {
  open: 'PAPER_TOO_LARGE',
  page: 'PAGE_TOO_COMPLEX',
  cite: 'CANNOT_CITE',
  check: 'FILE_UNREADABLE',
}
const UNSUPPORTED: Readonly<Record<EvidenceStep, EvidenceErrorCode>> = {
  open: 'UNSUPPORTED',
  page: 'UNSUPPORTED',
  cite: 'CANNOT_CITE',
  check: 'FILE_UNREADABLE',
}

const named = (error: unknown, ...names: readonly string[]) =>
  error instanceof Error && names.includes(error.name)

function libraryCode(error: unknown): string | undefined {
  return error instanceof Error && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined
}

export function evidenceError(error: unknown, step?: EvidenceStep): EvidenceError {
  if (error instanceof EvidenceError) return error
  const message = error instanceof Error && error.message ? error.message : 'The Worker failed.'
  if (named(error, 'AbortError')) return new EvidenceError('ABORTED', message)
  // The browser can no longer read the file, for example after it changed on the disk.
  if (named(error, 'NotReadableError', 'NotFoundError', 'SecurityError'))
    return new EvidenceError('FILE_UNREADABLE', message)
  const code = libraryCode(error)
  if (step === undefined || code === undefined) return new EvidenceError('INTERNAL_ERROR', message)
  // The library has no code of its own for this.
  if (/needs a password/u.test(message)) return new EvidenceError('PAPER_LOCKED', message)
  if (code === 'LIMIT_EXCEEDED') return new EvidenceError(LIMIT[step], message)
  if (code.startsWith('UNSUPPORTED') || code === 'NOT_AN_IMAGE')
    return new EvidenceError(UNSUPPORTED[step], message)
  return new EvidenceError(INVALID[step], message)
}

/** Runs one step of the library and names its errors after the step. */
export async function during<Result>(
  step: EvidenceStep,
  signal: AbortSignal,
  work: () => Promise<Result>,
): Promise<Result> {
  try {
    return await work()
  } catch (error) {
    signal.throwIfAborted()
    throw evidenceError(error, step)
  }
}

/** Loads code of the library. A person can cancel while a slow network still delivers it. */
export async function load<Module>(
  importer: () => Promise<Module>,
  signal: AbortSignal,
): Promise<Module> {
  signal.throwIfAborted()
  let stop: (() => void) | undefined
  const cancelled = new Promise<never>((_, reject) => {
    stop = () => reject(signal.reason)
    signal.addEventListener('abort', stop, { once: true })
  })
  try {
    return await Promise.race([importer(), cancelled])
  } catch (error) {
    signal.throwIfAborted()
    throw new EvidenceError(
      'INTERNAL_ERROR',
      `The code for papers and citations did not load. Reload the page. ${error instanceof Error ? error.message : ''}`.trim(),
    )
  } finally {
    if (stop) signal.removeEventListener('abort', stop)
  }
}
