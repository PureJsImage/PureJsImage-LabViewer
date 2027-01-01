/**
 * Writes `src/reader-list.ts` from the list of the library. The page shows only these five fields,
 * and the whole list of the library is six times as large. Run it after an update of the library:
 *
 *   node packages/imaging/scripts/write-reader-list.ts && corepack pnpm format
 */
import { writeFileSync } from 'node:fs'
import { scientificBrowserReaderCatalog } from 'purejsimage/scientific/browser'

const readers = scientificBrowserReaderCatalog.map(
  ({ id, version, format, extensions, mediaTypes }) => ({
    id,
    version,
    format,
    extensions,
    mediaTypes,
  }),
)
writeFileSync(
  new URL('../src/reader-list.ts', import.meta.url),
  `// Written by scripts/write-reader-list.ts. A test compares it with the library.
import type { ReaderDescriptor } from '@pji-workbench/contracts'

export const READER_LIST: readonly ReaderDescriptor[] = ${JSON.stringify(readers)}
`,
)
