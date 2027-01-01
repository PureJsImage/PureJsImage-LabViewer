import type { WorkspaceSourceReference } from '@pji-workbench/workspace'
import { describe, expect, it } from 'vitest'
import { neededFile, wrongFile } from '../src/app/missing-file.js'

const thin = '\u2009'
const reader = (id: string): WorkspaceSourceReference['reader'] => ({ id, version: '0.34.0' })
const local = {
  label: 'gold.gsf',
  locator: {
    kind: 'local',
    name: 'gold.gsf',
    size: 2_359_492,
    lastModified: 0,
    companionNames: [],
  },
  reader: reader('purejsimage/gsf'),
} as const satisfies Parameters<typeof neededFile>[0]
const folder = {
  label: 'cells.zarr',
  locator: {
    kind: 'ome-zarr-directory',
    name: 'cells.zarr',
    selectedRootMetadataName: 'zarr.json',
    directoryFingerprint: 'abc',
  },
  reader: reader('purejsimage/ome-zarr'),
} as const satisfies Parameters<typeof neededFile>[0]

describe('a project that misses its file', () => {
  it('names the file and its size', () => {
    expect(neededFile(local)).toEqual({
      title: 'This project needs gold.gsf',
      text: `The file has 2${thin}359${thin}492 bytes. Your regions and settings are saved in the project, and the image is not.`,
      button: 'Choose the file',
    })
  })

  it('asks for a folder when the image lies in one', () => {
    expect(neededFile(folder)).toEqual({
      title: 'This project needs the folder cells.zarr',
      text: 'Your regions and settings are saved in the project, and the image is not.',
      button: 'Choose the folder',
    })
    expect(neededFile({ ...local, reader: reader('purejsimage/mirax') }).button).toBe(
      'Choose the folder',
    )
  })
})

describe('another file than the one of the project', () => {
  it('names both files, with their sizes', () => {
    expect(wrongFile([new File(['abcd'], 'grid.gsf')], local)).toEqual({
      title: 'This is not the file of the project',
      text: `The project needs gold.gsf, 2${thin}359${thin}492 bytes. You chose grid.gsf, 4 bytes. The project did not change.`,
    })
  })

  it('says it in words when both files have the same size', () => {
    const four = { ...local, locator: { ...local.locator, size: 4 } }
    expect(wrongFile([new File(['abcd'], 'gold.gsf')], four).text).toBe(
      'You chose gold.gsf. It has the same size as gold.gsf of the project, but other content. The project did not change.',
    )
  })

  it('has words for a folder', () => {
    expect(wrongFile([new File([], 'zarr.json')], folder)).toEqual({
      title: 'This is not the folder of the project',
      text: 'The project needs the folder cells.zarr. The files in the chosen folder have other names, sizes or content. The project did not change.',
    })
  })
})
