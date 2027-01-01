import type { CorpusFileV1, ExampleScenarioV1 } from '@pji-workbench/test-corpus'

import { licenseWords } from '../examples/example-model.js'
import type { PaperCredit } from './paper-view-types.js'

/** The one file of an example that is a paper. */
export function paperOf(scenario: ExampleScenarioV1) {
  const [file] = scenario.source.files
  return scenario.source.kind === 'bundled' && file?.mediaType === 'application/pdf'
    ? file
    : undefined
}

export const creditOf = ({ license, vendor }: ExampleScenarioV1): PaperCredit => ({
  short: [vendor, licenseWords(license.id)].filter(Boolean).join(' · '),
  full: license.attribution,
  licenseUrl: license.url,
  ...(license.citation ? { url: license.citation } : {}),
})

const hex = (bytes: ArrayBuffer): string =>
  Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, '0')).join('')

export const sha256Of = async (file: Pick<Blob, 'arrayBuffer'>): Promise<string> =>
  hex(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))

/** A file from this site. Other bytes than the reviewed ones are never shown. */
export async function loadExample(
  { path, sha256, sizeBytes }: Pick<CorpusFileV1, 'path' | 'sha256' | 'sizeBytes'>,
  signal: AbortSignal,
): Promise<{ readonly name: string; readonly blob: Blob }> {
  const response = await fetch(`/${path}`, { signal })
  if (!response.ok) throw new Error(`This site did not give the example (${response.status}).`)
  const blob = await response.blob()
  signal.throwIfAborted()
  const same = blob.size === sizeBytes && (await sha256Of(blob)) === sha256
  signal.throwIfAborted()
  if (!same) throw new Error('This example is not the reviewed file, so it was not opened.')
  return { name: path.slice(path.lastIndexOf('/') + 1), blob }
}
