import { isRecord } from '@pji-workbench/contracts'
import { isPaper } from '../features/paper/usePaper.js'

/** A citation has a few thousand characters. A large JSON is something else and is not read here. */
const LARGEST_CITATION = 1_000_000
const HEAD_BYTES = 64

/** What a person chose or dropped. */
export type ChosenFiles =
  | Readonly<{ kind: 'inventory'; file: File }>
  | Readonly<{ kind: 'citation'; citation: File }>
  | Readonly<{ kind: 'paper'; paper: File; citation?: File }>
  | Readonly<{ kind: 'images'; files: readonly File[]; citation?: File }>

/** A JSON can also be a header, or a request of an EDAX job. Only the key of the format tells. */
async function isCitation(file: File): Promise<boolean> {
  if (file.size > LARGEST_CITATION) return false
  // Most files are no text at all, so the first bytes come before the rest.
  const head = await file.slice(0, HEAD_BYTES).text()
  if (
    !head
      .replace(/^\uFEFF/u, '')
      .trimStart()
      .startsWith('{')
  )
    return false
  try {
    const content: unknown = JSON.parse((await file.text()).replace(/^\uFEFF/u, ''))
    return isRecord(content) && 'citation' in content
  } catch {
    return false
  }
}

/**
 * One rule for every way to open files. The content decides and not the ending of the name: a
 * citation alone, a paper or data with its citation, an inventory, or images with their companions.
 */
export async function sortChosenFiles(files: readonly File[]): Promise<ChosenFiles> {
  const [first] = files
  if (files.length === 1 && first?.name === 'inventory.json')
    return { kind: 'inventory', file: first }
  const kinds = await Promise.all(
    files.map(async (file) => {
      if (await isPaper(file)) return 'paper'
      return (await isCitation(file)) ? 'citation' : 'image'
    }),
  ).catch(() => undefined)
  // A file that cannot be read now fails again when it is opened, and there it has a name.
  if (kinds === undefined) return { kind: 'images', files }
  const ofKind = (kind: (typeof kinds)[number]) => files.filter((_, at) => kinds[at] === kind)
  const [paper] = ofKind('paper')
  const [citation] = ofKind('citation')
  const images = ofKind('image')
  const saved = citation === undefined ? {} : { citation }
  if (paper !== undefined) return { kind: 'paper', paper, ...saved }
  if (citation !== undefined && images.length === 0) return { kind: 'citation', citation }
  return { kind: 'images', files: citation === undefined ? files : images, ...saved }
}
