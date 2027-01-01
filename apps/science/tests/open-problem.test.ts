import { type OpenFailure, openFailureOf } from '@pji-workbench/contracts'
import { ImagingRpcError } from '@pji-workbench/imaging'
import { describe, expect, it } from 'vitest'
import { openName, openProblem } from '../src/app/open-problem.js'

/** An error of the imaging Worker with the details that `openFailureOf` reads. */
function failed(failure: OpenFailure): ImagingRpcError {
  const error = new ImagingRpcError({
    code: 'OPEN_FAILED',
    message: 'Library text',
    details: { openFailure: failure },
  } as unknown as ConstructorParameters<typeof ImagingRpcError>[0])
  expect(openFailureOf(error.detail)).toEqual(failure)
  return error
}

const files = [new File([], 'scan.hdr')]
const opened = { files, hasImage: false, name: 'scan.hdr' }

describe('the words for a file that did not open', () => {
  it('names the second file, with the most usual endings, and asks for it', () => {
    const names = ['scan', 'scan.raw', 'scan.img', 'scan.dat', 'scan.bsq']
    expect(openProblem(failed({ code: 'companion-missing', names }), opened)).toEqual({
      title: 'This file needs a second file',
      text: 'scan.hdr describes the image. The pixels are in a file such as scan.dat, scan.img or scan.raw.',
      action: { kind: 'add-file', files },
    })
    expect(openProblem(failed({ code: 'companion-missing-unnamed' }), opened)).toEqual({
      title: 'This file needs a second file',
      text: 'The pixels are in a second file. Choose both files together.',
      action: { kind: 'add-file', files },
    })
  })

  it('says that the image before is still open, and only when there is one', () => {
    const error = failed({ code: 'cut-off' })
    expect(openProblem(error, opened).text).toBe(
      'This file is incomplete. It ends before its data does.',
    )
    expect(openProblem(error, { ...opened, hasImage: true }).text).toBe(
      'This file is incomplete. It ends before its data does. The image before is still open.',
    )
  })

  it('leads from an unknown or unsupported kind to the list of formats', () => {
    const action = { kind: 'show-formats' }
    expect(openProblem(failed({ code: 'unknown-kind' }), opened)).toEqual({
      title: 'Could not open scan.hdr',
      text: 'The Lab does not know this kind of file.',
      action,
    })
    const x3p = { code: 'unsupported-kind', format: 'X3P surface exchange' } as const
    expect(
      openProblem(failed({ ...x3p, reason: 'X3P support is limited to surface records' }), opened),
    ).toMatchObject({ text: 'X3P file with a profile. The Lab reads only X3P surfaces.', action })
    expect(openProblem(failed({ ...x3p, reason: 'No points' }), opened)).toMatchObject({
      text: 'X3P surface exchange: No points.',
      action,
    })
  })

  it('offers no file dialog for an address on the web', () => {
    const problem = openProblem(new Error('Remote sources must use HTTPS'), {
      hasImage: false,
      name: 'image.mrc',
    })
    expect(problem).toEqual({
      title: 'Could not open image.mrc',
      text: 'Remote sources must use HTTPS.',
    })
  })

  it('calls a folder and an address by their own names', () => {
    const chosen = (name: string, webkitRelativePath: string): File =>
      Object.defineProperty(new File([], name), 'webkitRelativePath', { value: webkitRelativePath })
    const address = (): undefined => undefined
    expect(openName([chosen('0', 'cells.zarr/0/0')], address)).toBe('cells.zarr')
    expect(openName([chosen('scan.hdr', '')], address)).toBe('scan.hdr')
    expect(openName(undefined, { kind: 'remote', url: 'https://example.org/a/b.mrc?x=1' })).toBe(
      'b.mrc',
    )
    expect(openName(undefined, { kind: 'remote', url: 'https://example.org/' })).toBe(
      'https://example.org/',
    )
    expect(openName(undefined, address)).toBe('this address')
  })
})
