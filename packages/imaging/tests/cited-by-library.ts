import { type CiteOptions, cite } from 'purejsimage/cite'

/** A citation of the library alone, as the author of a paper could send it. */
export async function citedByLibrary(file: Uint8Array, options: CiteOptions): Promise<string> {
  const { citations, reason } = await cite(file, options)
  if (citations[0] === undefined) throw new Error(reason)
  return JSON.stringify(citations[0])
}
