import { EvidenceError } from '@pji-workbench/contracts'
import { describe, expect, it } from 'vitest'

import { during, evidenceError, load } from '../src/evidence/errors.js'

const library = (code: string, message = 'words of the library') =>
  Object.assign(new Error(message), { code })
const signal = new AbortController().signal

describe('evidence errors', () => {
  it('names an error of the library after the step that failed', () => {
    const codes = (code: string) =>
      (['open', 'page', 'cite', 'check'] as const).map(
        (step) => evidenceError(library(code), step).code,
      )
    expect(codes('INVALID_INPUT')).toEqual([
      'PAPER_DAMAGED',
      'PAPER_DAMAGED',
      'CANNOT_CITE',
      'FILE_UNREADABLE',
    ])
    expect(codes('LIMIT_EXCEEDED')).toEqual([
      'PAPER_TOO_LARGE',
      'PAGE_TOO_COMPLEX',
      'CANNOT_CITE',
      'FILE_UNREADABLE',
    ])
    expect(codes('UNSUPPORTED_OPERATION')).toEqual([
      'UNSUPPORTED',
      'UNSUPPORTED',
      'CANNOT_CITE',
      'FILE_UNREADABLE',
    ])
    expect(evidenceError(library('INVALID_INPUT'), 'page').message).toBe('words of the library')
    // A mistake of this program is no fault of the file.
    expect(evidenceError(new TypeError('x is undefined'), 'page').code).toBe('INTERNAL_ERROR')
    expect(evidenceError(undefined).code).toBe('INTERNAL_ERROR')
  })

  it('tells a cancelled step from a failed one', async () => {
    const control = new AbortController()
    const step = during('page', control.signal, async () => {
      control.abort()
      throw library('INVALID_INPUT')
    })
    expect(evidenceError(await step.catch((error: unknown) => error)).code).toBe('ABORTED')
    const closed = new AbortController()
    closed.abort(new EvidenceError('STALE_ID', 'closed'))
    const late = during('page', closed.signal, () => Promise.reject(library('INVALID_INPUT')))
    await expect(late).rejects.toMatchObject({ code: 'STALE_ID' })
  })

  it('stops waiting for code, and names code that does not load', async () => {
    const control = new AbortController()
    const loading = load(() => new Promise(() => {}), control.signal)
    control.abort(new Error('away'))
    await expect(loading).rejects.toThrow('away')
    await expect(
      load(() => Promise.reject(new TypeError('Failed to fetch')), signal),
    ).rejects.toMatchObject({ code: 'CODE_UNAVAILABLE' })
    await expect(load(async () => 5, signal)).resolves.toBe(5)
  })
})
