import type { PageArea, Region } from '@pji-workbench/contracts'

import { sha256Of } from './example-paper.js'

/** A panel of a figure whose original file is known, with the measured differences. */
export interface KnownPanel {
  readonly letter: string
  readonly page: number
  readonly area: PageArea
  readonly original: Readonly<{
    path: string
    name: string
    sizeBytes: number
    sha256: string
    /** What the paper shows of it, in pixels. */
    part: Region
  }>
  readonly differences: readonly string[]
  readonly credit: string
  readonly source: string
  readonly licenseUrl: string
}

const PAPER = {
  bytes: 2_427_455,
  sha256: '7ab411a4e3b628b5cffde58cdce40f8d4e73e89966f7ec5a42e3f18ba2542562',
}

/**
 * From the record of plos-0232992 in PureJsImage-corpus, which compared both files. The Lab repeats
 * these sentences and measures nothing of this itself.
 */
const PANEL_C: KnownPanel = {
  letter: 'C',
  page: 4,
  area: { x: 446.16, y: 285.45, width: 125.52, height: 172.54 },
  original: {
    path: 'examples/corpus/j_petal_3.tif',
    name: 'j_petal_3.tif',
    sizeBytes: 1_338_252,
    sha256: 'a4b3d8cc7edff0e629cd9f24075296cefb424584ab98cc5da63a0f67df4ed83b',
    part: { x: 277.6, y: 2.7, width: 695.4, height: 954.2 },
  },
  differences: [
    'The paper shows the outlined part, at 75\u00a0% of its size. The strip with the values of the instrument is cut off.',
    'The contrast is higher. The gray values in the paper are not those of the file.',
    'The letter and the scale bar are new. The new bar is 3.6\u00a0% too short for 10\u00a0µm.',
    'Inside the outline, the correlation of both pictures is 0.994.',
  ],
  credit:
    'Takehara S, Takaku Y, Hariyama T (2019). j.Lavandula angustifolia. figshare. https://doi.org/10.6084/m9.figshare.7477886.v2. CC BY 4.0. Unchanged file.',
  source: 'https://doi.org/10.6084/m9.figshare.7477886.v2',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
}

/** Only the exact file has known panels, whatever its name is. */
export async function knownPanels(
  paper: Pick<Blob, 'arrayBuffer' | 'size'>,
): Promise<readonly KnownPanel[]> {
  return paper.size === PAPER.bytes && (await sha256Of(paper)) === PAPER.sha256 ? [PANEL_C] : []
}

/** The panel that a person means: most of both areas lies in the other one. */
export function panelAt(
  panels: readonly KnownPanel[],
  place: { readonly page: number | undefined; readonly area: PageArea | undefined },
): KnownPanel | undefined {
  const { area, page } = place
  if (!area) return undefined
  return panels.find((panel) => {
    const other = panel.area
    const across = Math.min(area.x + area.width, other.x + other.width) - Math.max(area.x, other.x)
    const down = Math.min(area.y + area.height, other.y + other.height) - Math.max(area.y, other.y)
    if (panel.page !== page || across <= 0 || down <= 0) return false
    const both = across * down
    return both / (area.width * area.height + other.width * other.height - both) > 0.6
  })
}
