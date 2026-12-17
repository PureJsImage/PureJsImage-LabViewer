import { describe, expect, it } from 'vitest'
import { prepareLocalFiles, savedReaderSelection } from '../src/local-files.js'

function member(path: string): File {
  const file = new File(['test'], path.split('/').at(-1) ?? '', { lastModified: 1 })
  Object.defineProperty(file, 'webkitRelativePath', { value: path })
  return file
}

describe('local scientific file sets', () => {
  it('opens a detached header before the data and respects the saved primary', () => {
    const data = new File([], 'a.raw')
    const header = new File([], 'a.rpl')
    expect(prepareLocalFiles([data, header])[0]).toBe(header)
    const mib = new File([], 'scan.mib')
    expect(prepareLocalFiles([new File([], 'scan.hdr'), mib])[0]).toBe(mib)
    expect(prepareLocalFiles([header, data], 'purejsimage/rpl', data.name)[0]).toBe(data)
  })
  it('keeps nested names under the selected root and restores an astronomy array path', () => {
    const files = prepareLocalFiles(
      [member('image/flux/zarr.json'), member('image/zarr.json'), member('image/flux/c/0/1')],
      'purejsimage/astro-zarr',
    )
    expect(files.map((f) => f.name)).toEqual(['zarr.json', 'flux/zarr.json', 'flux/c/0/1'])
    expect(files[0]?.lastModified).toBe(1)
    expect(savedReaderSelection('purejsimage/astro-zarr', 'flux')).toEqual({
      readerId: 'purejsimage/astro-zarr',
      arrayPath: 'flux',
    })
  })
  it('rejects missing or ambiguous roots, duplicate names, traversal and excess attachments', () => {
    const id = 'purejsimage/zarr'
    expect(() => prepareLocalFiles([member('a/child/zarr.json')], id)).toThrow(/metadata/)
    expect(() => prepareLocalFiles([member('a/.zgroup'), member('a/.zarray')], id)).toThrow(
      /metadata/,
    )
    expect(() => prepareLocalFiles([member('a/.zgroup'), member('a/.zgroup')], id)).toThrow(
      /distinct/,
    )
    expect(() => prepareLocalFiles([member('a/../.zgroup')], id)).toThrow()
    expect(() =>
      prepareLocalFiles(
        Array.from({ length: 257 }, () => member('a/zarr.json')),
        id,
      ),
    ).toThrow(/256/)
  })
})
