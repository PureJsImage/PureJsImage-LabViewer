import { formatBytes, formatCount, type OpenFailure, openFailureOf } from '@pji-workbench/contracts'
import { ImagingRpcError } from '@pji-workbench/imaging'
import { describe, expect, it } from 'vitest'
import { openName, openProblem, paperProblem, tileProblem } from '../src/app/open-problem.js'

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

const files = [new File(['ENVI'], 'scan.hdr')]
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

  it('has other words when the missing file is no file of pixels', () => {
    const names = ['annotation/s1a-iw.xml']
    expect(
      openProblem(failed({ code: 'companion-missing', names }), {
        ...opened,
        name: 'manifest.safe',
      }),
    ).toEqual({
      title: 'This file needs a second file',
      text: 'manifest.safe needs the other files of its folder, such as annotation/s1a-iw.xml. Choose its format in the list, and then the folder.',
      action: { kind: 'show-formats' },
    })
    const part = { ...opened, name: 'a.ome.tif' }
    expect(
      openProblem(failed({ code: 'companion-missing', names: ['b.ome.tif'] }), part).text,
    ).toBe('Other parts of this image are in b.ome.tif.')
  })

  it('gives both numbers of a limit when they are known', () => {
    const large = { code: 'too-large', reason: 'The element count is too large' } as const
    const text = (failure: OpenFailure): string => openProblem(failed(failure), opened).text
    expect(text({ ...large, allowed: 536_870_912, required: 2_147_483_648, unit: 'bytes' })).toBe(
      `This file needs more memory than the Lab allows. It needs ${formatBytes(2_147_483_648)}, and the limit is ${formatBytes(536_870_912)}.`,
    )
    expect(text({ ...large, allowed: 9_000, required: 20_000, unit: 'pixels' })).toBe(
      `This file needs more memory than the Lab allows. It needs ${formatCount(20_000)} pixels, and the limit is ${formatCount(9_000)} pixels.`,
    )
    expect(text(large)).toBe(
      'This file needs more memory than the Lab allows. The element count is too large.',
    )
  })

  it('does not call a file large when only its format was not found', () => {
    const reason = 'Scientific detection exceeds maxTotalBytes 65536'
    expect(openProblem(failed({ code: 'too-large', reason }), opened)).toEqual({
      title: 'Could not open scan.hdr',
      text: 'The Lab could not find out what kind of file this is. Choose its format in the list.',
      action: { kind: 'show-formats' },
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

  it('says that a file without any bytes is empty', () => {
    expect(openProblem(failed({ code: 'unknown-kind' }), opened).text).toContain('does not know')
    const empty = { ...opened, files: [new File([], 'scan.tif')], name: 'scan.tif' }
    expect(openProblem(failed({ code: 'unknown-kind' }), empty)).toEqual({
      title: 'Could not open scan.tif',
      text: 'This file is empty.',
      action: { kind: 'choose-again' },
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
    const sha256 = 'a'.repeat(64)
    expect(
      openName(undefined, {
        kind: 'bundled',
        path: 'examples/corpus/gold.gsf',
        name: 'gold.gsf',
        size: 10,
        sha256,
        mediaType: 'application/octet-stream',
      }),
    ).toBe('gold.gsf')
  })
})

describe('the words for a paper that did not open', () => {
  it('has the same form as for an image, and says what is still open', () => {
    expect(paperProblem('broken.pdf', 'This PDF is damaged and cannot be opened.')).toEqual({
      title: 'Could not open broken.pdf',
      text: 'This PDF is damaged and cannot be opened.',
      action: { kind: 'choose-again' },
    })
    expect(paperProblem('broken.pdf', 'This PDF is damaged.', 'paper').text).toBe(
      'This PDF is damaged. The paper before is still open.',
    )
    expect(paperProblem('broken.pdf', 'This PDF is damaged.', 'image').text).toBe(
      'This PDF is damaged. The image before is still open.',
    )
  })
})

describe('the words for an image that opened and cannot be drawn', () => {
  it('says that the file is incomplete, and how much of the image is missing', () => {
    const error = failed({ code: 'cut-off' })
    expect(tileProblem(error, 0)).toBe(
      'The image cannot be drawn. This file is incomplete. It ends before its data does.',
    )
    expect(tileProblem(error, 3)).toBe(
      'A part of the image cannot be drawn. This file is incomplete. It ends before its data does.',
    )
  })

  it('blames the file only when its bytes are wrong', () => {
    const wrong = new ImagingRpcError({
      code: 'MALFORMED_METADATA',
      message: 'Unknown marker',
      retryable: false,
    })
    expect(tileProblem(wrong, 1)).toBe(
      'A part of the image cannot be drawn. This file is damaged. Unknown marker.',
    )
    expect(tileProblem(new Error('The server is away'), 1)).toBe(
      'A part of the image cannot be drawn. The server is away.',
    )
    expect(tileProblem('nothing', 0, 'result')).toBe('The result cannot be drawn.')
  })
})
