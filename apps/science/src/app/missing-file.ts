import { formatCount } from '@pji-workbench/contracts'
import { requiresLocalFolder } from '@pji-workbench/imaging'
import type { WorkspaceSourceReference } from '@pji-workbench/workspace'
import type { Problem } from './useMessages.js'

type SavedSource = Pick<WorkspaceSourceReference, 'label' | 'locator' | 'reader'>

/** The image of these projects is a folder with many files. */
function isFolder({ locator, reader }: SavedSource): boolean {
  return (
    locator.kind === 'ome-zarr-directory' ||
    (locator.kind === 'local' &&
      (requiresLocalFolder(reader.id) ||
        locator.name === '.zgroup' ||
        locator.companionNames.some((name) => name.includes('/'))))
  )
}

/** Undefined for a folder and for an address on the web. */
function sizeOf({ locator }: SavedSource): number | undefined {
  return locator.kind === 'local' || locator.kind === 'ome-zarr-zip' ? locator.size : undefined
}

function bytesText(bytes: number): string {
  return `${formatCount(bytes)} bytes`
}

/** What the center says when a project is open and its file is not. */
export function neededFile(source: SavedSource): {
  readonly title: string
  readonly text: string
  readonly button: string
} {
  const folder = isFolder(source)
  const size = folder ? undefined : sizeOf(source)
  return {
    title: `This project needs ${folder ? 'the folder ' : ''}${source.label}`,
    text: `${size === undefined ? '' : `The file has ${bytesText(size)}. `}Your regions and settings are saved in the project, and the image is not.`,
    button: folder ? 'Choose the folder' : 'Choose the file',
  }
}

/** Another size than the one in the project. Then it cannot be the same file. */
export function hasOtherSize(files: readonly File[], source: SavedSource): boolean {
  const size = isFolder(source) ? undefined : sizeOf(source)
  return size !== undefined && files[0]?.size !== size
}

/** The person chose another file than the one of the project. */
export function wrongFile(files: readonly File[], source: SavedSource): Problem {
  const same = 'The project did not change.'
  if (isFolder(source))
    return {
      title: 'This is not the folder of the project',
      text: `The project needs the folder ${source.label}. The files in the chosen folder have other names, sizes or content. ${same}`,
    }
  const title = 'This is not the file of the project'
  const size = sizeOf(source)
  const chosen = files[0]
  if (chosen === undefined || size === undefined) return { title, text: same }
  return {
    title,
    text: hasOtherSize(files, source)
      ? `The project needs ${source.label}, ${bytesText(size)}. You chose ${chosen.name}, ${bytesText(chosen.size)}. ${same}`
      : `You chose ${chosen.name}. It has the same size as ${source.label} of the project, but other content. ${same}`,
  }
}
