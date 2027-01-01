import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { openFailureOf } from '@pji-workbench/contracts'
import { encodeGsf } from 'purejsimage/scientific/readers/gsf'
import { describe, expect, it } from 'vitest'

import { ImagingWorkerHost } from '../src/index.js'
import { enviFiles, openRequest } from './open-files.js'

async function failureOf(...files: readonly File[]) {
  const host = new ImagingWorkerHost()
  const { response } = await host.handle(openRequest(files))
  if (response.ok) throw new Error('The file opened.')
  expect(host.diagnostics().aggregate).toMatchObject({
    openSources: 0,
    openDatasets: 0,
    pendingRequests: 0,
  })
  await host.dispose()
  return openFailureOf(response.error)
}

const gsf = new Uint8Array(
  encodeGsf({ width: 64, height: 64, values: Float32Array.from({ length: 4_096 }, (_, i) => i) }),
)
const cut = (bytes: Uint8Array<ArrayBuffer>, name: string) =>
  new File([bytes.slice(0, Math.floor(bytes.length * 0.6))], name)
const [header, data] = enviFiles({ width: 3, height: 2, bands: 5 })
const headerText = await header.text()

describe('reasons for a failed open', () => {
  it('names the files that a header needs', async () => {
    const failure = await failureOf(header)
    if (failure?.code !== 'companion-missing') throw new Error(`Got ${failure?.code}`)
    expect(failure.names.slice(0, 4)).toEqual(['scan', 'scan.raw', 'scan.img', 'scan.dat'])
    expect(new Set(failure.names).size).toBe(failure.names.length)
  })

  it('says that a second file is missing when the header cannot name it', async () => {
    expect(await failureOf(new File([headerText], 'scan.envi'))).toEqual({
      code: 'companion-missing-unnamed',
    })
  })

  it('does not ask for a second file that is there', async () => {
    expect(
      await failureOf(header, cut(new Uint8Array(await data.arrayBuffer()), data.name)),
    ).toEqual({ code: 'cut-off', format: 'ENVI' })
  })

  it('finds a file that ends before its data does', async () => {
    expect(await failureOf(cut(gsf, 'scan.gsf'))).toEqual({
      code: 'cut-off',
      format: 'Gwyddion Simple Field',
    })
  })

  it('does not know random bytes, whatever the name is', async () => {
    const random = Uint8Array.from({ length: 4_096 }, (_, i) => (i * 7_919 + (i >> 3) * 31) % 251)
    for (const name of ['scan.bin', 'scan', 'scan.gsf', 'scan.tif'])
      expect(await failureOf(new File([random], name)), name).toEqual({ code: 'unknown-kind' })
  })

  it('says that a file is too large when its header passes a limit of the library', async () => {
    const shape = `{'descr': '<f4', 'fortran_order': False, 'shape': (${Number.MAX_SAFE_INTEGER}, 9), }\n`
    const bytes = new Uint8Array(10 + shape.length)
    bytes.set([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 1, 0, shape.length, 0])
    bytes.set(new TextEncoder().encode(shape), 10)
    expect(await failureOf(new File([bytes], 'large.npy'))).toEqual({
      code: 'too-large',
      reason: expect.stringContaining('element count'),
    })
  })

  it('tells a damaged header from a file that it does not know', async () => {
    const damaged = new File([headerText.replace('bands = 5', 'bands = -5')], 'scan.hdr')
    expect(await failureOf(damaged, data)).toMatchObject({
      code: 'damaged',
      reason: expect.any(String),
    })
  })

  const corpus = process.env['PJI_CORPUS']
  const profile =
    corpus &&
    join(
      corpus,
      'assets/vendored/sha256/38/3800e665c5799c48bf5f8b76cf24f637a710220b435c2cd72f8f2fdb4d03ad09',
    )
  it.runIf(profile && existsSync(profile))('gives the reason of the library', async () => {
    const bytes = new Uint8Array(readFileSync(profile as string))
    expect(await failureOf(new File([bytes], 'mahr-ps10.x3p'))).toEqual({
      code: 'unsupported-kind',
      format: 'X3P surface exchange',
      reason: 'X3P support is limited to surface records',
    })
  })
})
